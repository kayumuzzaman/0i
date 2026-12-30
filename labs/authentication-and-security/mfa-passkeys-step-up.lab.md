---
title: Verify a passkey, then ask for it at the right moment
minutes: 45
goal: Check a WebAuthn assertion the way the identity provider does, enforce step-up after authorization, write the challenge the app can act on, and close the enrollment back door.
---
A look-alike page relayed a Studio North user's password and one-time code, and held a valid session until an alert fired. Acme wants proof that the person exporting its data signed in recently, in a way no page in the middle can pass on.

The signatures are real P-256 signatures made in your browser. One simplification: a real authenticator returns ECDSA signatures in DER form, and here they are in the form `crypto.subtle` reads. Times are in seconds.

## code | assertion | Check the assertion
see: authenticate

Write `finish(txn, a, cred, now)`. It returns `true` only when all of this holds:

- a challenge is waiting for `txn`, it has not expired, and it is **used up by this call**, whatever the outcome;
- the client data has type `webauthn.get`, that challenge, and the origin `https://id.worksphere.example`;
- the first 32 bytes of `authenticatorData` are the SHA-256 of `id.worksphere.example`;
- the flags byte has UP (bit 0) and UV (bit 2) set, and BS (bit 4) is not set without BE (bit 3);
- the signature verifies with `cred.publicKey` over `authenticatorData` followed by the SHA-256 of `clientDataJSON`;
- the counter (4 bytes after the flags, big-endian) passes: if the stored counter is above 0 and the new one is not larger, refuse a device-bound credential and accept a synced one.

After a success, `cred.counter` holds the larger of the two counters.

```ts setup
interface Assertion { clientDataJSON: Uint8Array<ArrayBuffer>; authenticatorData: Uint8Array<ArrayBuffer>; signature: ArrayBuffer }
interface Credential { publicKey: CryptoKey; counter: number; deviceBound: boolean }
const ORIGIN = 'https://id.worksphere.example';
const RP_ID = 'id.worksphere.example';
const P256 = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
const utf8 = (t: string) => new TextEncoder().encode(t);
const sha256 = async (b: Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const challenges = new Map<string, { value: string; expiresAt: number }>();

// A pretend browser and authenticator. Every part can be bent by a test.
async function authenticate(key: CryptoKey, o: { challenge: string; origin?: string; type?: string; rpId?: string; flags?: number; counter?: number }): Promise<Assertion> {
  const clientDataJSON = utf8(JSON.stringify({ type: o.type ?? 'webauthn.get', challenge: o.challenge, origin: o.origin ?? ORIGIN }));
  const authenticatorData = new Uint8Array(37);
  authenticatorData.set(await sha256(utf8(o.rpId ?? RP_ID)));
  authenticatorData[32] = o.flags ?? 0b00011101; // UP, UV, BE, BS
  new DataView(authenticatorData.buffer).setUint32(33, o.counter ?? 0);
  const signed = new Uint8Array([...authenticatorData, ...(await sha256(clientDataJSON))]);
  return { clientDataJSON, authenticatorData, signature: await crypto.subtle.sign(P256, key, signed) };
}
```

```ts starter
async function finish(txn: string, a: Assertion, cred: Credential, now: number): Promise<boolean> {
  const signed = new Uint8Array([...a.authenticatorData, ...(await sha256(a.clientDataJSON))]);
  return crypto.subtle.verify(P256, cred.publicKey, a.signature, signed); // "the signature is good"
}
```

```ts tests
const NOW = 1_793_272_260;
const pair = () => crypto.subtle.generateKey(P256, false, ['sign', 'verify']);
const dana = pair();
type Options = Parameters<typeof authenticate>[1];
let n = 0;
async function attempt(bend: Partial<Options> = {}, cred: Partial<Credential> = {}, age = 0) {
  const txn = `t${++n}`;
  challenges.set(txn, { value: `challenge-${n}`, expiresAt: NOW + 300 - age });
  const a = await authenticate((await dana).privateKey, { challenge: `challenge-${n}`, ...bend });
  const stored: Credential = { publicKey: (await dana).publicKey, counter: 0, deviceBound: false, ...cred };
  return { txn, a, stored, ok: await finish(txn, a, stored, NOW) };
}

test('a genuine sign-in passes', async () => {
  assert.equal((await attempt()).ok, true);
});
test('a captured response works once', async () => {
  const first = await attempt();
  assert.equal(await finish(first.txn, first.a, first.stored, NOW), false, 'the same assertion was accepted twice');
});
test('two copies arriving together get one session', async () => {
  const txn = 'race';
  challenges.set(txn, { value: 'c-race', expiresAt: NOW + 300 });
  const a = await authenticate((await dana).privateKey, { challenge: 'c-race' });
  const cred = { publicKey: (await dana).publicKey, counter: 0, deviceBound: false };
  const both = await Promise.all([finish(txn, a, cred, NOW), finish(txn, a, cred, NOW)]);
  assert.deepEqual(both.sort(), [false, true], 'take the challenge out before the first await');
});
test('an old or different challenge is refused', async () => {
  assert.equal((await attempt({}, {}, 301)).ok, false, 'expired challenge');
  assert.equal((await attempt({ challenge: 'something-else' })).ok, false, 'wrong challenge');
});
test('a signature made for another site is refused', async () => {
  assert.equal((await attempt({ origin: 'https://worksphere-signin.example' })).ok, false, 'look-alike origin');
  assert.equal((await attempt({ origin: 'https://id.worksphere.example.evil.example' })).ok, false, 'an origin that only starts the same way');
  assert.equal((await attempt({ origin: 'https://old-demo.id.worksphere.example' })).ok, false, 'a forgotten subdomain may use the same RP ID, and it is still another origin');
  assert.equal((await attempt({ rpId: 'worksphere-signin.example' })).ok, false, 'another RP ID hash');
  assert.equal((await attempt({ type: 'webauthn.create' })).ok, false, 'a registration is not a sign-in');
});
test('the person must be present and verified', async () => {
  assert.equal((await attempt({ flags: 0b00011001 })).ok, false, 'UV is clear: whoever touched the key was not verified');
  assert.equal((await attempt({ flags: 0b00011100 })).ok, false, 'UP is clear');
  assert.equal((await attempt({ flags: 0b00010101 })).ok, false, 'BS without BE');
});
test('changing the flags after signing breaks the signature', async () => {
  const txn = 'tamper';
  challenges.set(txn, { value: 'c-tamper', expiresAt: NOW + 300 });
  const a = await authenticate((await dana).privateKey, { challenge: 'c-tamper', flags: 0b00000001 });
  a.authenticatorData[32] = 0b00000101;
  assert.equal(await finish(txn, a, { publicKey: (await dana).publicKey, counter: 0, deviceBound: false }, NOW), false);
});
test('only the registered key counts', async () => {
  assert.equal((await attempt({}, { publicKey: (await pair()).publicKey })).ok, false);
});
test('a counter that goes back means a copy, on a device-bound key', async () => {
  assert.equal((await attempt({ counter: 7 }, { counter: 7, deviceBound: true })).ok, false, 'the counter did not increase');
  const synced = await attempt({ counter: 3 }, { counter: 7, deviceBound: false });
  assert.deepEqual([synced.ok, synced.stored.counter], [true, 7], 'a synced passkey is not refused for this, and the larger value stays');
  assert.equal((await attempt({ counter: 0 }, { counter: 0, deviceBound: true })).ok, true, 'a key that never counts is fine');
  const good = await attempt({ counter: 8 }, { counter: 7, deviceBound: true });
  assert.deepEqual([good.ok, good.stored.counter], [true, 8], 'store the new counter');
});
test('a passkey that is not backed up is fine, and a backup without eligibility is not', async () => {
  assert.equal((await attempt({ flags: 0b00000101 })).ok, true, 'UP and UV only: a device-bound passkey');
  assert.equal((await attempt({ flags: 0b00010101 })).ok, false, 'BS without BE');
});
```

```ts solution
async function finish(txn: string, a: Assertion, cred: Credential, now: number): Promise<boolean> {
  const challenge = challenges.get(txn);
  challenges.delete(txn);
  if (!challenge || challenge.expiresAt < now) return false;

  const client = JSON.parse(new TextDecoder().decode(a.clientDataJSON));
  if (client.type !== 'webauthn.get' || client.challenge !== challenge.value || client.origin !== ORIGIN) return false;

  const rpHash = await sha256(utf8(RP_ID));
  if (!rpHash.every((byte, i) => a.authenticatorData[i] === byte)) return false;
  const flags = a.authenticatorData[32];
  if ((flags & 0x05) !== 0x05) return false;
  if (flags & 0x10 && !(flags & 0x08)) return false;

  const signed = new Uint8Array([...a.authenticatorData, ...(await sha256(a.clientDataJSON))]);
  if (!(await crypto.subtle.verify(P256, cred.publicKey, a.signature, signed))) return false;

  const counter = new DataView(a.authenticatorData.buffer, a.authenticatorData.byteOffset).getUint32(33);
  if (cred.counter > 0 && counter <= cred.counter && cred.deviceBound) return false;
  cred.counter = Math.max(cred.counter, counter);
  return true;
}
```

```ts wrong | Uses up the challenge only after a successful sign-in
async function finish(txn: string, a: Assertion, cred: Credential, now: number): Promise<boolean> {
  const challenge = challenges.get(txn);
  if (!challenge || challenge.expiresAt < now) return false;
  const client = JSON.parse(new TextDecoder().decode(a.clientDataJSON));
  if (client.type !== 'webauthn.get' || client.challenge !== challenge.value || client.origin !== ORIGIN) return false;
  const rpHash = await sha256(utf8(RP_ID));
  if (!rpHash.every((byte, i) => a.authenticatorData[i] === byte)) return false;
  const flags = a.authenticatorData[32];
  if ((flags & 0x05) !== 0x05 || (flags & 0x10 && !(flags & 0x08))) return false;
  const signed = new Uint8Array([...a.authenticatorData, ...(await sha256(a.clientDataJSON))]);
  if (!(await crypto.subtle.verify(P256, cred.publicKey, a.signature, signed))) return false;
  const counter = new DataView(a.authenticatorData.buffer).getUint32(33);
  if (cred.counter > 0 && counter <= cred.counter && cred.deviceBound) return false;
  cred.counter = Math.max(cred.counter, counter);
  challenges.delete(txn);
  return true;
}
```

```ts wrong | Accepts any origin that ends with the RP ID
async function finish(txn: string, a: Assertion, cred: Credential, now: number): Promise<boolean> {
  const challenge = challenges.get(txn);
  challenges.delete(txn);
  if (!challenge || challenge.expiresAt < now) return false;

  const client = JSON.parse(new TextDecoder().decode(a.clientDataJSON));
  if (client.type !== 'webauthn.get' || client.challenge !== challenge.value || !String(client.origin).endsWith(RP_ID)) return false;

  const rpHash = await sha256(utf8(RP_ID));
  if (!rpHash.every((byte, i) => a.authenticatorData[i] === byte)) return false;
  const flags = a.authenticatorData[32];
  if ((flags & 0x05) !== 0x05) return false;
  if (flags & 0x10 && !(flags & 0x08)) return false;

  const signed = new Uint8Array([...a.authenticatorData, ...(await sha256(a.clientDataJSON))]);
  if (!(await crypto.subtle.verify(P256, cred.publicKey, a.signature, signed))) return false;

  const counter = new DataView(a.authenticatorData.buffer, a.authenticatorData.byteOffset).getUint32(33);
  if (cred.counter > 0 && counter <= cred.counter && cred.deviceBound) return false;
  cred.counter = Math.max(cred.counter, counter);
  return true;
}
```

```ts wrong | Asks only that a person touched the key
async function finish(txn: string, a: Assertion, cred: Credential, now: number): Promise<boolean> {
  const challenge = challenges.get(txn);
  challenges.delete(txn);
  if (!challenge || challenge.expiresAt < now) return false;
  const client = JSON.parse(new TextDecoder().decode(a.clientDataJSON));
  if (client.type !== 'webauthn.get' || client.challenge !== challenge.value || client.origin !== ORIGIN) return false;
  const rpHash = await sha256(utf8(RP_ID));
  if (!rpHash.every((byte, i) => a.authenticatorData[i] === byte)) return false;
  const flags = a.authenticatorData[32];
  if (!(flags & 0x01) || (flags & 0x10 && !(flags & 0x08))) return false;
  const signed = new Uint8Array([...a.authenticatorData, ...(await sha256(a.clientDataJSON))]);
  if (!(await crypto.subtle.verify(P256, cred.publicKey, a.signature, signed))) return false;
  const counter = new DataView(a.authenticatorData.buffer).getUint32(33);
  if (cred.counter > 0 && counter <= cred.counter && cred.deviceBound) return false;
  cred.counter = Math.max(cred.counter, counter);
  return true;
}
```

hint: Read the challenge and delete it in the same two lines, before anything that can fail or wait.
hint: `flags & 0x05` keeps the UP and UV bits. `new DataView(buffer, byteOffset).getUint32(33)` reads the counter.
why: The relay page from Studio North can forward anything the user types. It cannot make the browser write the real origin into a signature made on the wrong one, and that one comparison is what a one-time code never had.

## code | step-up | Authorize first, then ask how recent
see: stepup-code

Write `exportWorkspace(principal, role, ws, now)`.

1. Only `owner` and `admin` may export. Anyone else gets `{ status: 403 }`, however they signed in.
2. The token's `acr` must be `phr` and its `amr` must include `mfa`. While `ws.allowsMfaTransition` is true, a user **without a passkey** may instead have `urn:worksphere:acr:mfa`.
3. `authTime` must be no more than 900 seconds before `now`.
4. When 2 or 3 fails, return `{ status: 401, acrValues, maxAge: 900 }`, where `acrValues` lists the accepted values separated by a space, `phr` first. Otherwise `{ status: 202 }`.

```ts setup
interface Principal { acr: string; amr: string[]; authTime: number; hasPasskey: boolean }
type Role = 'owner' | 'admin' | 'member' | 'guest';
type Result = { status: 202 } | { status: 403 } | { status: 401; acrValues: string; maxAge: number };
```

```ts starter
function exportWorkspace(principal: Principal, role: Role, ws: { allowsMfaTransition: boolean }, now: number): Result {
  if (!principal.amr.includes('mfa')) return { status: 403 };
  return { status: 202 };
}
```

```ts tests
const NOW = 1_793_272_260;
const MFA = 'urn:worksphere:acr:mfa';
const passkey: Principal = { acr: 'phr', amr: ['pop', 'mfa'], authTime: NOW - 60, hasPasskey: true };
const totp: Principal = { acr: MFA, amr: ['pwd', 'otp', 'mfa'], authTime: NOW - 60, hasPasskey: false };
const strict = { allowsMfaTransition: false };
const transition = { allowsMfaTransition: true };

test('a fresh passkey sign-in by an admin goes through', () => {
  assert.deepEqual(exportWorkspace(passkey, 'admin', strict, NOW), { status: 202 });
});
test('no sign-in, however strong, makes a member an admin', () => {
  assert.deepEqual(exportWorkspace(passkey, 'member', strict, NOW), { status: 403 });
  assert.deepEqual(exportWorkspace(totp, 'member', strict, NOW), { status: 403 }, 'do not ask someone to step up for what they can never do');
});
test('an old sign-in is challenged', () => {
  assert.equal(exportWorkspace({ ...passkey, authTime: NOW - 900 }, 'owner', strict, NOW).status, 202);
  assert.deepEqual(exportWorkspace({ ...passkey, authTime: NOW - 901 }, 'owner', strict, NOW), { status: 401, acrValues: 'phr', maxAge: 900 });
});
test('a password and a code can be relayed', () => {
  assert.deepEqual(exportWorkspace(totp, 'admin', strict, NOW), { status: 401, acrValues: 'phr', maxAge: 900 });
});
test('the transition helps only people with no passkey', () => {
  assert.equal(exportWorkspace(totp, 'admin', transition, NOW).status, 202);
  assert.deepEqual(exportWorkspace({ ...totp, hasPasskey: true }, 'admin', transition, NOW), { status: 401, acrValues: 'phr', maxAge: 900 }, 'someone with a passkey signed in the weaker way');
  assert.deepEqual(exportWorkspace({ ...totp, authTime: NOW - 4000 }, 'admin', transition, NOW), { status: 401, acrValues: `phr ${MFA}`, maxAge: 900 });
});
test('phr without user verification is not enough', () => {
  assert.equal(exportWorkspace({ ...passkey, amr: ['pop'] }, 'admin', strict, NOW).status, 401);
});
```

```ts solution
function exportWorkspace(principal: Principal, role: Role, ws: { allowsMfaTransition: boolean }, now: number): Result {
  if (role !== 'owner' && role !== 'admin') return { status: 403 };
  const accepted = ['phr'];
  if (ws.allowsMfaTransition && !principal.hasPasskey) accepted.push('urn:worksphere:acr:mfa');
  const strong = accepted.includes(principal.acr) && (principal.acr !== 'phr' || principal.amr.includes('mfa'));
  const fresh = now - principal.authTime <= 900;
  return strong && fresh ? { status: 202 } : { status: 401, acrValues: accepted.join(' '), maxAge: 900 };
}
```

```ts wrong | Asks for step-up before asking whether the user may export
function exportWorkspace(principal: Principal, role: Role, ws: { allowsMfaTransition: boolean }, now: number): Result {
  const accepted = ['phr'];
  if (ws.allowsMfaTransition && !principal.hasPasskey) accepted.push('urn:worksphere:acr:mfa');
  const strong = accepted.includes(principal.acr) && (principal.acr !== 'phr' || principal.amr.includes('mfa'));
  if (!strong || now - principal.authTime > 900) return { status: 401, acrValues: accepted.join(' '), maxAge: 900 };
  return role === 'owner' || role === 'admin' ? { status: 202 } : { status: 403 };
}
```

```ts wrong | Counts any second factor as strong enough
function exportWorkspace(principal: Principal, role: Role, ws: { allowsMfaTransition: boolean }, now: number): Result {
  if (role !== 'owner' && role !== 'admin') return { status: 403 };
  const ok = principal.amr.includes('mfa') && now - principal.authTime <= 900;
  return ok ? { status: 202 } : { status: 401, acrValues: 'phr', maxAge: 900 };
}
```

hint: Build the list of accepted `acr` values first. It depends on the workspace and on whether the user has a passkey.
hint: `authTime` comes from the authentication, so a token refreshed a minute ago does not help.
why: "We have MFA" was true on the day of the relay attack. The rule that Acme needs names a method that cannot be relayed, a time limit, and the service that checks both.

## text | challenge | Tell the app what to do
see: challenge

The mobile app's token is DPoP-bound, and Priya signed in with a password and a code this morning. She may export, but not with that. Write the response of `POST /v1/workspaces/w_acme/export`: the status line and the header from RFC 9470 that says what sign-in is needed. Acme accepts only `phr`, no older than 15 minutes.

```http starter
HTTP/1.1 403 Forbidden
Content-Type: application/json

{ "error": "mfa_required" }
```

```ts tests
const lines = answer.trim().split(/\r?\n/);
const header = lines.find((l) => /^www-authenticate:/i.test(l)) ?? '';
const value = header.slice(header.indexOf(':') + 1).trim();
// A value may stand in quotes or, when it has no spaces, without them.
const param = (name: string) => { const m = new RegExp(`(?:^|[\\s,])${name}=(?:"([^"]*)"|([^\\s,"]+))`).exec(value); return m?.[1] ?? m?.[2]; };
test('the status says the authentication is the problem', () => {
  assert.match(lines[0], /^HTTP\/(1\.1|2|3) 401\b/, '403 gives the client nothing to act on; RFC 9470 uses 401');
});
test('the challenge uses the scheme of the token', () => {
  assert.match(value, /^DPoP\s/, 'WWW-Authenticate should start with the DPoP scheme');
});
test('the error is the one the app knows', () => {
  assert.equal(param('error'), 'insufficient_user_authentication');
});
test('it names the class and the age that are needed', () => {
  assert.equal(param('acr_values'), 'phr');
  assert.equal(param('max_age'), '900', 'max_age is in seconds');
});
```

```http solution
HTTP/1.1 401 Unauthorized
WWW-Authenticate: DPoP error="insufficient_user_authentication", error_description="Recent phishing-resistant sign-in required", acr_values="phr", max_age="900", algs="ES256"
```

```http wrong | Gives the age in minutes
HTTP/1.1 401 Unauthorized
WWW-Authenticate: DPoP error="insufficient_user_authentication", acr_values="phr", max_age="15", algs="ES256"
```

```http wrong | Calls it an invalid token, so the app refreshes and tries again for ever
HTTP/1.1 401 Unauthorized
WWW-Authenticate: DPoP error="invalid_token", algs="ES256"
```

hint: The header is `WWW-Authenticate: DPoP name="value", name="value"`.
hint: You need `error`, `acr_values` and `max_age`. Fifteen minutes is 900 seconds.
why: With this header the app can start an authorization request with `acr_values=phr&max_age=900`, then retry. A bare 403 leaves Priya with an error and no way forward.

## code | returned | Check who came back
see: stepup-code

Dana's session asked for a step-up. The web app sent her to the identity provider with `max_age=900` and `acr_values=phr`, and an ID token comes back. Its signature, issuer, audience and nonce are already checked. Write `finishStepUp(session, claims, now, newId)`:

1. Return `null`, and change nothing, unless `claims.sub` is the person the session belongs to. Somebody else may have signed in at the identity provider on this computer.
2. Return `null` as well unless `acr` is `phr`, `amr` includes `mfa` and `auth_time` is at most 900 seconds before `now`. What you asked for is not what you got until you have checked it.
3. Otherwise return the session with the new `id`, `acr`, `amr` and `authTime`.

```ts setup
interface Session { id: string; sub: string; acr: string; amr: string[]; authTime: number }
interface Claims { sub: string; acr?: string; amr?: string[]; auth_time?: number }
```

```ts starter
function finishStepUp(session: Session, claims: Claims, now: number, newId: string): Session | null {
  return { ...session, id: newId, acr: 'phr', amr: ['pop', 'mfa'], authTime: now }; // "the provider sent her back, so it worked"
}
```

```ts tests
const NOW = 1_793_272_260;
const danas = (): Session => ({ id: 's1', sub: 'u_42', acr: 'urn:worksphere:acr:pwd', amr: ['pwd'], authTime: NOW - 40_000 });
const good: Claims = { sub: 'u_42', acr: 'phr', amr: ['pop', 'mfa'], auth_time: NOW - 20 };

test('Dana comes back with a fresh passkey sign-in', () => {
  assert.deepEqual(finishStepUp(danas(), good, NOW, 's2'), { id: 's2', sub: 'u_42', acr: 'phr', amr: ['pop', 'mfa'], authTime: NOW - 20 });
});
test('Priya\'s passkey does not step up Dana\'s session', () => {
  const session = danas();
  assert.equal(finishStepUp(session, { ...good, sub: 'u_7' }, NOW, 's2'), null, 'the browser at the provider was signed in as somebody else');
  assert.deepEqual(session, danas(), 'and the session stays as it was');
});
test('the provider may answer with less than you asked for', () => {
  assert.equal(finishStepUp(danas(), { ...good, acr: 'urn:worksphere:acr:pwd' }, NOW, 's2'), null, 'acr_values is a request');
  assert.equal(finishStepUp(danas(), { ...good, amr: ['pop'] }, NOW, 's2'), null, 'no user verification');
  assert.equal(finishStepUp(danas(), { ...good, auth_time: NOW - 901 }, NOW, 's2'), null, 'an old sign-in');
  assert.equal(finishStepUp(danas(), { ...good, auth_time: undefined }, NOW, 's2'), null, 'no auth_time says nothing about when');
});
```

```ts solution
function finishStepUp(session: Session, claims: Claims, now: number, newId: string): Session | null {
  if (claims.sub !== session.sub) return null;
  if (claims.acr !== 'phr' || !claims.amr?.includes('mfa')) return null;
  if (claims.auth_time === undefined || now - claims.auth_time > 900) return null;
  return { ...session, id: newId, acr: claims.acr, amr: claims.amr, authTime: claims.auth_time };
}
```

```ts wrong | Accepts whoever signed in at the provider
function finishStepUp(session: Session, claims: Claims, now: number, newId: string): Session | null {
  if (claims.acr !== 'phr' || !claims.amr?.includes('mfa')) return null;
  if (claims.auth_time === undefined || now - claims.auth_time > 900) return null;
  return { ...session, id: newId, acr: claims.acr, amr: claims.amr, authTime: claims.auth_time };
}
```

```ts wrong | Replaces the person in the session with the one who came back
function finishStepUp(session: Session, claims: Claims, now: number, newId: string): Session | null {
  if (claims.acr !== 'phr' || !claims.amr?.includes('mfa')) return null;
  if (claims.auth_time === undefined || now - claims.auth_time > 900) return null;
  return { ...session, id: newId, sub: claims.sub, acr: claims.acr, amr: claims.amr, authTime: claims.auth_time };
}
```

hint: Compare `sub` before anything else. A perfect sign-in by the wrong person is still the wrong person.
hint: `auth_time` can be missing. Treat that as "not recent".
why: The step-up answers "is this the same person, here, now?". Without the comparison it only answers "did somebody sign in?", and whoever sits at a shared computer can approve Dana's export with their own passkey.

## code | enroll | Close the enrollment back door
see: recovery

The relay page holds a session that is seconds old. If that session can add a passkey, the attacker now owns a phishing-resistant factor. Write `mayAddPasskey(session, passkeys, now)`: the session's `authTime` must be at most 300 seconds old; an account that already has a passkey needs a session with `acr` `phr`; and a session created through account recovery may never add one here.

```ts setup
interface Session { acr: string; authTime: number; viaRecovery: boolean }
```

```ts starter
function mayAddPasskey(session: Session, passkeys: number, now: number): boolean {
  return now - session.authTime <= 300;
}
```

```ts tests
const NOW = 1_793_272_260;
const s = (over: Partial<Session> = {}): Session => ({ acr: 'urn:worksphere:acr:mfa', authTime: NOW - 30, viaRecovery: false, ...over });
test('a first passkey after a recent sign-in', () => {
  assert.equal(mayAddPasskey(s(), 0, NOW), true);
  assert.equal(mayAddPasskey(s({ acr: 'urn:worksphere:acr:pwd' }), 0, NOW), true);
});
test('a stale session cannot add one', () => {
  assert.equal(mayAddPasskey(s({ authTime: NOW - 301 }), 0, NOW), false);
  assert.equal(mayAddPasskey(s({ acr: 'phr', authTime: NOW - 301 }), 1, NOW), false);
});
test('a relayed password and code cannot add a second passkey', () => {
  assert.equal(mayAddPasskey(s(), 1, NOW), false);
});
test('the owner of a passkey can add another', () => {
  assert.equal(mayAddPasskey(s({ acr: 'phr' }), 2, NOW), true);
});
test('a recovery session does not enroll', () => {
  assert.equal(mayAddPasskey(s({ viaRecovery: true }), 0, NOW), false);
});
```

```ts solution
function mayAddPasskey(session: Session, passkeys: number, now: number): boolean {
  if (session.viaRecovery || now - session.authTime > 300) return false;
  return passkeys === 0 || session.acr === 'phr';
}
```

```ts wrong | Checks freshness and nothing about strength
function mayAddPasskey(session: Session, passkeys: number, now: number): boolean {
  return !session.viaRecovery && now - session.authTime <= 300;
}
```

hint: Refuse the two cases that apply to every account first.
hint: After that, `passkeys === 0 || session.acr === 'phr'`.
why: A passkey is only as strong as the weakest way of adding one. An account with no passkey has nothing better to show, which is why enrollment is announced and encouraged early. Recovery needs its own slower path.
