// Checkpoint 6: the server side of WebAuthn, verified against recorded test vectors.
// The vectors in fixtures/webauthn-vectors.json were recorded from this project's software authenticator,
// not from a browser: a real ceremony needs a browser, an authenticator and a person.
// Run: node --test tests/cp6.test.ts   (WS_IMPL=work to test your copy)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Browser, hidden, load, makeCtx, startApp } from './helpers.ts';
import { create, get } from './soft-authenticator.ts';

const WA = await load<typeof import('../solution/webauthn/webauthn.ts')>('webauthn/webauthn.ts');
const S = await load<typeof import('../solution/sessions.ts')>('sessions.ts');
type Reg = import('../solution/webauthn/webauthn.ts').RegistrationResponseJSON;
type Auth = import('../solution/webauthn/webauthn.ts').AuthenticationResponseJSON;

const V = JSON.parse(readFileSync(new URL('../fixtures/webauthn-vectors.json', import.meta.url), 'utf8'));
const at = (challenge: string) => ({ challenge, origin: V.origin as string, rpId: V.rpId as string });
const reg = () => WA.verifyRegistrationResponse(V.registration.response as Reg, at(V.registration.challenge));

test('the recorded registration verifies and yields an ES256 public key', () => {
  const r = reg();
  assert.equal(r.credentialId, V.registration.response.rawId);
  assert.equal(r.publicKeyJwk.kty, 'EC');
  assert.equal(r.publicKeyJwk.crv, 'P-256');
  assert.equal(Buffer.from(r.publicKeyJwk.x, 'base64url').length, 32);
  assert.equal(r.backupEligible, true, 'BE is set: a synced passkey');
  assert.equal(r.backedUp, true);
});

test('registration is refused for the wrong challenge, origin, RP ID, type, or without user verification', () => {
  const T = V.tampered;
  assert.throws(() => WA.verifyRegistrationResponse(V.registration.response as Reg, at(V.authentication[0].challenge)), /challenge/, 'another challenge');
  assert.throws(() => WA.verifyRegistrationResponse(T.registrationLookalikeOrigin.response, at(T.registrationLookalikeOrigin.challenge)), /origin/, 'made on worksphere-signin.example');
  assert.throws(() => WA.verifyRegistrationResponse(T.registrationOtherRpId.response, at(T.registrationOtherRpId.challenge)), /rpIdHash/, 'scoped to another RP ID');
  assert.throws(() => WA.verifyRegistrationResponse(T.registrationNoUserVerification.response, at(T.registrationNoUserVerification.challenge)), /verified/, 'UV clear');
  assert.throws(() => WA.verifyRegistrationResponse(T.registrationGetType.response, at(T.registrationGetType.challenge)), /type/, 'an assertion passed off as a registration');
});

test('the recorded assertions verify with the stored public key', () => {
  const r = reg();
  for (const a of V.authentication) {
    const v = WA.verifyAuthenticationResponse(a.response as Auth, at(a.challenge), { id: r.credentialId, publicKeyJwk: r.publicKeyJwk, counter: 0, backupEligible: true });
    assert.equal(v.possibleClone, false, 'a synced passkey that always reports 0 is not a clone');
    assert.equal(v.userHandle, a.response.response.userHandle);
  }
});

test('assertions are refused for a reused challenge, a look-alike origin, a missing UV flag or a changed byte', () => {
  const r = reg();
  const cred = { id: r.credentialId, publicKeyJwk: r.publicKeyJwk, counter: 0, backupEligible: true };
  const [first, second] = V.authentication;
  assert.throws(() => WA.verifyAuthenticationResponse(second.response, at(first.challenge), cred), /challenge/, 'a response to another challenge');
  const T = V.tampered;
  assert.throws(() => WA.verifyAuthenticationResponse(T.authenticationLookalikeOrigin.response, at(T.authenticationLookalikeOrigin.challenge), cred), /origin/);
  assert.throws(() => WA.verifyAuthenticationResponse(T.authenticationNoUserVerification.response, at(T.authenticationNoUserVerification.challenge), cred), /verified/);
  const ad = Buffer.from(first.response.response.authenticatorData, 'base64url');
  ad[36] ^= 1;                                                           // the counter's last byte
  const changed = { ...first.response, response: { ...first.response.response, authenticatorData: ad.toString('base64url') } };
  assert.throws(() => WA.verifyAuthenticationResponse(changed, at(first.challenge), cred), /signature/, 'authenticator data changed after signing');
  const otherKey = { ...cred, publicKeyJwk: WA.verifyRegistrationResponse(V.deviceBound.registration.response, at(V.deviceBound.registration.challenge)).publicKeyJwk };
  assert.throws(() => WA.verifyAuthenticationResponse(first.response, at(first.challenge), { ...otherKey, id: cred.id }), /signature/, 'checked against another credential’s key');
});

test('the signature counter: 5, then 6, then a replayed 5 is flagged as a possible clone', () => {
  const d = V.deviceBound;
  const r = WA.verifyRegistrationResponse(d.registration.response, at(d.registration.challenge));
  assert.equal(r.backupEligible, false, 'BE clear: device-bound');
  assert.equal(r.counter, 4);
  let counter = r.counter;
  const results = d.authentication.map((a: { challenge: string; response: Auth }) => {
    const v = WA.verifyAuthenticationResponse(a.response, at(a.challenge), { id: r.credentialId, publicKeyJwk: r.publicKeyJwk, counter, backupEligible: false });
    counter = v.newCounter;
    return v.possibleClone;
  });
  assert.deepEqual(results, [false, false, true]);
  assert.equal(counter, 6, 'the stored counter never goes backwards');
});

test('the vector’s signature also verifies with WebCrypto, an independent implementation', async () => {
  const r = reg();
  const a = V.authentication[0].response.response;
  const ad = Buffer.from(a.authenticatorData, 'base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(a.clientDataJSON, 'base64url')));
  const der = Buffer.from(a.signature, 'base64url');                    // WebAuthn ES256 signatures are DER; WebCrypto wants r||s
  const rLen = der[3]; const rB = der.subarray(4, 4 + rLen); const sB = der.subarray(6 + rLen);
  const fix = (b: Buffer) => Buffer.concat([Buffer.alloc(32), b.subarray(b.length > 32 ? b.length - 32 : 0)]).subarray(-32);
  const key = await crypto.subtle.importKey('jwk', { ...r.publicKeyJwk, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.concat([fix(rB), fix(sB)]), Buffer.concat([ad, hash])));
});

test('ceremonies with the database: recent sign-in, single-use challenges, and a cloned device-bound key refused', async () => {
  const { ctx, clock, cleanup } = await makeCtx();
  ctx.origin = 'https://id.worksphere.example';
  ctx.db.prepare("INSERT INTO users (id, email, email_verified, created_at) VALUES ('u_42', 'dana@studio-north.example', 1, 0)").run();
  const { session } = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['password'] });
  clock.tick(6 * 60_000);
  assert.throws(() => WA.registrationOptions(ctx, session), /sign in again/, 'adding a passkey needs a sign-in in the last 5 minutes');
  const { session: fresh } = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['password'] });
  const o = WA.registrationOptions(ctx, fresh);
  assert.equal(o.authenticatorSelection.userVerification, 'required');
  const made = create({ origin: ctx.origin, rpId: ctx.rpId, challenge: o.challenge, userHandle: o.user.id, flags: 0x45, counter: 1 });
  WA.finishRegistration(ctx, fresh, made.response as never);
  assert.throws(() => WA.finishRegistration(ctx, fresh, made.response as never), /no pending/, 'the challenge works once');

  const signIn = (counter: number) => {
    const { txnId, options } = WA.authenticationOptions(ctx);
    return WA.finishAuthentication(ctx, txnId, get(made.credential, { origin: ctx.origin, rpId: ctx.rpId, challenge: options.challenge, counter }) as never);
  };
  assert.equal(signIn(2).userId, 'u_42');
  assert.throws(() => signIn(2), /failed/, 'a device-bound key whose counter did not grow');
  const { txnId, options } = WA.authenticationOptions(ctx);
  const response = get(made.credential, { origin: ctx.origin, rpId: ctx.rpId, challenge: options.challenge, counter: 3 });
  WA.finishAuthentication(ctx, txnId, response as never);
  assert.throws(() => WA.finishAuthentication(ctx, txnId, response as never), /failed/, 'a replayed assertion: the challenge is gone');
  cleanup();
});

test('only a WorkSphere sign-in, with a confirmed address, may add or remove a passkey', async () => {
  const { ctx, clock, cleanup } = await makeCtx();
  ctx.origin = 'https://id.worksphere.example';
  ctx.db.prepare("INSERT INTO users (id, email, email_verified, created_at) VALUES ('u_42', 'dana@studio-north.example', 1, 0)").run();
  // Acme's own identity provider vouched for this session. A passkey would outlive Acme's say in it.
  const { session: acme } = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['conn_acme'] });
  assert.throws(() => WA.registrationOptions(ctx, acme), /WorkSphere/, 'a session through Acme only');
  // Whoever signed up with an address they never confirmed must not leave a key behind for its owner.
  ctx.db.prepare("INSERT INTO users (id, email, created_at) VALUES ('u_7', 'omar@globex.example', 0)").run();
  const { session: unconfirmed } = S.createSession(ctx, 'u_7', { amr: ['pwd'], via: ['password'] });
  assert.throws(() => WA.registrationOptions(ctx, unconfirmed), /confirm/, 'the address is not confirmed');

  const { session: own } = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['password'] });
  const o = WA.registrationOptions(ctx, own);
  const made = create({ origin: ctx.origin, rpId: ctx.rpId, challenge: o.challenge, userHandle: o.user.id, flags: 0x45, counter: 1 });
  const { credentialId } = WA.finishRegistration(ctx, own, made.response as never);
  assert.deepEqual(WA.listPasskeys(ctx, 'u_42').map((p) => p.id), [credentialId]);
  assert.deepEqual(WA.listPasskeys(ctx, 'u_7'), []);

  assert.throws(() => WA.removePasskey(ctx, acme, credentialId), /WorkSphere/);
  assert.equal(WA.removePasskey(ctx, unconfirmed, credentialId), false, 'another user’s passkey');
  // A sign-in through Acme joins the session, but it is no recent sign-in to WorkSphere itself.
  const old = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['password'] }).session;
  clock.tick(3 * 60_000);
  const joined = S.rotateSession(ctx, old, { addVia: 'conn_acme', authTime: clock.now() }).session;
  clock.tick(3 * 60_000);
  assert.throws(() => WA.removePasskey(ctx, joined, credentialId), /sign in again/, 'the password is six minutes old');
  assert.equal(S.rotateSession(ctx, joined, { addVia: 'password', authTime: clock.now() }).session.localAuthTime, clock.now());
  assert.throws(() => WA.removePasskey(ctx, own, credentialId), /sign in again/);
  const { session: fresh } = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['password'] });
  assert.equal(WA.removePasskey(ctx, fresh, credentialId), true);
  const { txnId, options } = WA.authenticationOptions(ctx);
  const answer = get(made.credential, { origin: ctx.origin, rpId: ctx.rpId, challenge: options.challenge, counter: 2 });
  assert.throws(() => WA.finishAuthentication(ctx, txnId, answer as never), /failed/, 'a removed passkey no longer signs in');
  cleanup();
});

test('over HTTP: the passkey page lists the passkeys and removes one', async () => {
  const { ctx, cleanup } = await makeCtx();
  const app = await startApp(ctx);
  ctx.rpId = '127.0.0.1';
  try {
    const b = new Browser();
    const account = { email: 'dana@studio-north.example', password: 'EXAMPLE tidal lantern orchard' };
    await b.request(`${app.origin}/signup`, { form: account });
    await b.request(`${app.origin}/login`, { form: account });
    const before = await b.request(`${app.origin}/passkeys`);
    assert.match(before.body, /Confirm your email address/, 'the page says why there is no button');
    ctx.db.prepare('UPDATE users SET email_verified = 1').run();

    const { userId } = ctx.db.prepare('SELECT id AS userId FROM users WHERE email = ?').get(account.email) as { userId: string };
    ctx.db.prepare(`INSERT INTO webauthn_credentials (id, user_id, public_key_jwk, counter, backup_eligible, backed_up, created_at)
                    VALUES ('EXAMPLE-credential', ?, '{}', 0, 1, 1, 0)`).run(userId);
    const page = await b.request(`${app.origin}/passkeys`);
    assert.match(page.body, /id="add"/);
    const form = { csrf: hidden(page.body, 'csrf'), id: hidden(page.body, 'id') };
    assert.equal((await b.request(`${app.origin}/passkeys/remove`, { form: { id: form.id } })).status, 403, 'no form token');
    assert.equal((await b.request(`${app.origin}/passkeys/remove`, { form })).status, 303);
    assert.doesNotMatch((await b.request(`${app.origin}/passkeys`)).body, /passkeys\/remove/);
  } finally { await app.close(); cleanup(); }
});

test('a sign-in without a user handle is refused: nobody was named before the ceremony', async () => {
  const { ctx, cleanup } = await makeCtx();
  ctx.origin = 'https://id.worksphere.example';
  ctx.db.prepare("INSERT INTO users (id, email, email_verified, created_at) VALUES ('u_42', 'dana@studio-north.example', 1, 0)").run();
  const { session } = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['password'] });
  const o = WA.registrationOptions(ctx, session);
  const made = create({ origin: ctx.origin, rpId: ctx.rpId, challenge: o.challenge, userHandle: o.user.id, flags: 0x45, counter: 1 });
  WA.finishRegistration(ctx, session, made.response as never);
  const signIn = (counter: number, change: object) => {
    const { txnId, options } = WA.authenticationOptions(ctx);
    const r = get(made.credential, { origin: ctx.origin, rpId: ctx.rpId, challenge: options.challenge, counter }) as { response: object };
    return WA.finishAuthentication(ctx, txnId, { ...r, response: { ...r.response, ...change } } as never);
  };
  for (const [i, userHandle] of [undefined, null, '', 'EXAMPLE-someone-else'].entries()) {
    assert.throws(() => signIn(2 + i, { userHandle }), WA.WebAuthnError, `user handle ${String(userHandle)}`);
  }
  assert.equal(signIn(9, {}).userId, 'u_42');
  cleanup();
});

test('an abandoned challenge is deleted when it expires and somebody asks for another', async () => {
  const { ctx, clock, cleanup } = await makeCtx();
  WA.authenticationOptions(ctx);
  clock.tick(WA.CHALLENGE_TTL_MS);
  WA.authenticationOptions(ctx);
  assert.equal((ctx.db.prepare('SELECT count(*) AS n FROM webauthn_challenges').get() as { n: number }).n, 1, 'only the new challenge is left');
  cleanup();
});

test('malformed responses are refused, never a server error', async () => {
  const r = V.registration.response as Reg;
  const b64 = (b: Uint8Array | string) => Buffer.from(b).toString('base64url');
  const attestation = Buffer.from(r.response.attestationObject, 'base64url');
  const offCurve = Buffer.from(attestation);
  offCurve[offCurve.length - 1] ^= 1;                                // the last byte of the public key's y
  for (const [what, change] of [
    ['CBOR that stops in the middle', { attestationObject: b64(attestation.subarray(0, 40)) }],
    ['CBOR with a type WebAuthn never uses', { attestationObject: b64(Uint8Array.of(0xc0, 0x00)) }],
    ['CBOR nested ten thousand deep', { attestationObject: b64(Buffer.alloc(10_000, 0x81)) }],
    ['a public key that is not on the curve', { attestationObject: b64(offCurve) }],
    ['clientDataJSON that is null', { clientDataJSON: b64('null') }],
  ] as const) {
    assert.throws(() => WA.verifyRegistrationResponse({ ...r, response: { ...r.response, ...change } }, at(V.registration.challenge)), WA.WebAuthnError, what);
  }
  const { ctx, cleanup } = await makeCtx();
  const app = await startApp(ctx);
  try {
    const headers = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' };
    for (const body of ['{', 'null', '[]', '"text"', '{"id":7,"response":null}']) {
      const res = await fetch(`${app.origin}/passkeys/login`, { method: 'POST', headers, body });
      assert.equal(res.status, 400, `a body of ${body}`);
    }
    // Only the passkey pages send JSON with objects in it. Everywhere else a field is text.
    for (const path of ['/login', '/signup', '/forgot']) {
      const res = await fetch(`${app.origin}${path}`, { method: 'POST', headers, body: '{"email":7,"password":8}' });
      assert.equal(res.status, 400, `numbers sent to ${path}`);
    }
  } finally { await app.close(); cleanup(); }
});
