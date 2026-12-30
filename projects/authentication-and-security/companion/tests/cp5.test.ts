// Checkpoint 5: sign-in through an OpenID Provider with authorization code + PKCE, against the local test IdP.
// Run: node --test tests/cp5.test.ts   (WS_IMPL=work to test your copy)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Browser, load, makeCtx, startApp } from './helpers.ts';
import type { TestIdp } from '../solution/oidc/test-idp.ts';

const C = await load<typeof import('../solution/oidc/client.ts')>('oidc/client.ts');
const J = await load<typeof import('../solution/oidc/jwt.ts')>('oidc/jwt.ts');
const IDP = await load<typeof import('../solution/oidc/test-idp.ts')>('oidc/test-idp.ts');
const W = await load<typeof import('../solution/workspaces.ts')>('workspaces.ts');
const S = await load<typeof import('../solution/sessions.ts')>('sessions.ts');
const K = await load<typeof import('../solution/csrf.ts')>('csrf.ts');

// ---------------------------------------------------------------- verifyIdToken on its own
const key = J.generateSigningKey('k1');
const other = J.generateSigningKey('k1');
const NOW = Date.UTC(2026, 11, 27, 9, 0, 0);
const t = Math.floor(NOW / 1000);
const good = { iss: 'https://acme-idp.example', sub: 'acme-7f3a91', aud: 'ws-at-acme', iat: t, exp: t + 300, auth_time: t - 5, nonce: 'n-123' };
const opts = { issuer: 'https://acme-idp.example', clientId: 'ws-at-acme', nonce: 'n-123', nowMs: NOW, getKey: async (kid: string) => (kid === 'k1' ? key.publicJwk : null) };
const signed = (claims: Record<string, unknown>, header: Record<string, unknown> = { alg: 'ES256', kid: 'k1' }, k = key.privateKey) =>
  J.signJwt(header as never, claims, k);
const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

test('a correct ID token passes', async () => {
  const claims = await C.verifyIdToken(signed(good), opts);
  assert.equal(claims.sub, 'acme-7f3a91');
});

test('signature checks: alg none, an HMAC, a stranger’s key and an unknown kid are all refused', async () => {
  await assert.rejects(C.verifyIdToken(`${enc({ alg: 'none' })}.${enc(good)}.`, opts), /alg/, 'alg none');
  await assert.rejects(C.verifyIdToken(`${enc({ alg: 'HS256', kid: 'k1' })}.${enc(good)}.${enc('x')}`, opts), /alg/, 'HS256');
  await assert.rejects(C.verifyIdToken(signed(good, undefined, other.privateKey), opts), /signature/, 'same kid, different key');
  await assert.rejects(C.verifyIdToken(signed(good, { alg: 'ES256', kid: 'nope' }), opts), /kid/, 'a kid the IdP never published');
  await assert.rejects(C.verifyIdToken(`${signed(good).slice(0, -4)}AAAA`, opts), /signature/, 'a changed signature');
});

test('claim checks: issuer, audience, azp, expiry, age and nonce', async () => {
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ['issuer with a trailing slash', { iss: 'https://acme-idp.example/' }, /iss/],
    ['audience of another client', { aud: 'ws-mobile' }, /aud/],
    ['an extra, untrusted audience', { aud: ['ws-at-acme', 'reports-tool'] }, /aud/],
    ['a foreign azp', { azp: 'reports-tool' }, /azp/],
    ['expired by 31 seconds', { exp: t - 31 }, /expired/],
    ['issued 11 minutes ago', { iat: t - 660 }, /iat/],
    ['issued in the future', { iat: t + 120 }, /iat/],
    ['another login’s nonce', { nonce: 'n-999' }, /nonce/],
    ['no nonce', { nonce: undefined }, /nonce/],
    ['no sub', { sub: undefined }, /sub/],
  ];
  for (const [name, change, pattern] of cases) {
    await assert.rejects(C.verifyIdToken(signed({ ...good, ...change }), opts), pattern, name);
  }
  assert.ok(await C.verifyIdToken(signed({ ...good, exp: t - 29 }), opts), '29 seconds late is inside the 30-second tolerance');
});

// ---------------------------------------------------------------- the whole flow over HTTP
let idp: TestIdp;
let env: Awaited<ReturnType<typeof makeCtx>>;
let app: Awaited<ReturnType<typeof startApp>>;

before(async () => {
  env = await makeCtx();
  app = await startApp(env.ctx);                                         // sets ctx.origin, which the IdP needs
  idp = await IDP.startTestIdp({
    clock: env.clock,
    clients: [{ clientId: 'ws-at-acme', clientSecret: 'EXAMPLE-not-a-secret', redirectUris: [`${env.ctx.origin}/auth/callback/conn_acme`] }],
    users: [
      { sub: 'acme-7f3a91', email: 'dana@acme.example', name: 'Dana' },
      { sub: 'acme-1b22c0', email: 'priya@acme.example', name: 'Priya', amr: ['pwd', 'otp'] },
      { sub: 'acme-eve', email: 'eve@mallory.example', name: 'Eve' },
    ],
  });
  env.ctx.db.prepare('UPDATE connections SET issuer = ? WHERE id = ?').run(idp.issuer, 'conn_acme');
  // Dana's Acme identity was linked to her existing account earlier (Chapter 21's explicit link).
  env.ctx.db.prepare("INSERT INTO users (id, email, email_verified, password_hash, created_at) VALUES ('u_42', 'dana@studio-north.example', 1, NULL, 0)").run();
  env.ctx.db.prepare("INSERT INTO identities (connection_id, subject, user_id) VALUES ('conn_acme', 'acme-7f3a91', 'u_42')").run();
  W.addMembership(env.ctx, 'u_42', 'w_studio', 'admin');
});
after(async () => { await idp.close(); await app.close(); env.cleanup(); });

/** Clicks "Sign in with Acme", picks a user at the IdP, and stops at the callback (not yet followed). */
async function toCallback(b: Browser, sub: string, returnTo = '/w/w_acme') {
  const start = await b.request(`${app.origin}/auth/start/conn_acme?returnTo=${encodeURIComponent(returnTo)}`);
  assert.equal(start.status, 302);
  const authorize = new URL(String(start.location));
  const form = Object.fromEntries(authorize.searchParams);
  const back = await b.request(`${idp.issuer}/authorize`, { form: { ...form, sub }, site: 'same-origin' });
  assert.equal(back.status, 302, back.body);
  return { authorize, callback: String(back.location) };
}

test('the authorization request carries state, nonce, an S256 challenge and the exact redirect URI', async () => {
  const b = new Browser();
  const { authorize } = await toCallback(b, 'acme-7f3a91');
  const p = authorize.searchParams;
  assert.equal(p.get('response_type'), 'code');
  assert.equal(p.get('code_challenge_method'), 'S256');
  assert.match(p.get('code_challenge') ?? '', /^[\w-]{43}$/);
  assert.equal(p.get('redirect_uri'), `${app.origin}/auth/callback/conn_acme`);
  for (const k of ['state', 'nonce']) assert.ok((p.get(k) ?? '').length >= 32, `${k} must be long and random`);
  assert.ok((p.get('scope') ?? '').split(' ').includes('openid'));
  const txn = b.cookie(new URL(app.origin).host, C.TXN_COOKIE);
  assert.ok(txn, 'a login transaction cookie is set before leaving');
  const stored = JSON.stringify(env.ctx.db.prepare('SELECT * FROM login_txns').all());
  assert.ok(!stored.includes(String(txn)), 'the transaction is stored under a hash of the cookie');
});

test('Dana signs in through Acme: her session opens Acme and not Studio North', async () => {
  const b = new Browser();
  const { callback } = await toCallback(b, 'acme-7f3a91');
  const done = await b.request(callback, { site: 'cross-site' });
  assert.equal(done.status, 303, done.body);
  assert.equal(new URL(String(done.location)).pathname, '/w/w_acme');
  const session = S.findSession(env.ctx, b.cookie(new URL(app.origin).host, S.COOKIE));
  assert.equal(session?.userId, 'u_42', 'linked on (connection, sub), not on email');
  assert.deepEqual(session?.via, ['conn_acme']);
  assert.equal((await b.request(`${app.origin}/w/w_acme`)).status, 200, 'JIT membership in Acme');
  const studio = await b.request(`${app.origin}/w/w_studio`);
  assert.equal(studio.status, 303, 'Studio North must ask for a WorkSphere sign-in');
  assert.equal(new URL(String(studio.location)).pathname, '/login');
  assert.equal(b.cookie(new URL(app.origin).host, C.TXN_COOKIE), undefined, 'the transaction cookie is cleared');

  const replay = await new Browser().request(callback, { site: 'cross-site' });
  assert.equal(replay.status, 400, 'the same callback URL in another browser');
  const again = await b.request(callback, { site: 'cross-site' });
  assert.equal(again.status, 400, 'the same callback twice in the same browser (transaction already used)');
});

test('first sign-in creates a member of Acme only; an address outside Acme’s domains is refused', async () => {
  const b = new Browser();
  const done = await b.request((await toCallback(b, 'acme-1b22c0')).callback, { site: 'cross-site' });
  assert.equal(done.status, 303);
  const priya = env.ctx.db.prepare("SELECT id FROM users WHERE email = 'priya@acme.example'").get() as { id: string };
  assert.deepEqual(W.workspacesOf(env.ctx, priya.id).map((w) => [w.id, w.role]), [['w_acme', 'member']]);
  const eve = new Browser();
  const refused = await eve.request((await toCallback(eve, 'acme-eve')).callback, { site: 'cross-site' });
  assert.equal(refused.status, 400, 'Acme’s IdP cannot vouch for mallory.example');
  assert.equal(eve.cookie(new URL(app.origin).host, S.COOKIE), undefined);
});

for (const [tamper, why] of [
  ['wrong-nonce', 'an ID token from another login'],
  ['wrong-aud', 'an ID token for another client'],
  ['extra-aud', 'an ID token with an extra audience'],
  ['wrong-iss', 'an issuer that differs by a trailing slash'],
  ['expired', 'an expired ID token'],
  ['wrong-key', 'a token signed by another key under the published kid'],
  ['alg-none', 'an unsigned token'],
  ['wrong-iss-param', 'a callback whose iss parameter names another provider (mix-up)'],
  ['no-iss-param', 'a callback without iss from a provider that says it always sends one'],
] as const) {
  test(`the callback refuses ${why}`, async () => {
    idp.tamper = tamper;
    try {
      const b = new Browser();
      const { callback } = await toCallback(b, 'acme-7f3a91');
      const r = await b.request(callback, { site: 'cross-site' });
      assert.equal(r.status, 400, r.body);
      assert.equal(b.cookie(new URL(app.origin).host, S.COOKIE), undefined, 'no session cookie');
    } finally { idp.tamper = 'none'; }
  });
}

test('a callback with another transaction’s state is refused', async () => {
  const b = new Browser();
  const mine = await b.request(`${app.origin}/auth/start/conn_acme`);
  assert.ok(mine.location);
  const attacker = new Browser();
  const { callback } = await toCallback(attacker, 'acme-7f3a91');       // Eve's code and state, sent to Dana's browser
  const r = await b.request(callback, { site: 'cross-site' });
  assert.equal(r.status, 400, 'a code injected from another browser’s login');
});

test('the token endpoint refuses a wrong verifier without using up the code, and refuses a second use', async () => {
  const b = new Browser();
  const { authorize, callback } = await toCallback(b, 'acme-7f3a91');
  const code = String(new URL(callback).searchParams.get('code'));
  const basic = `Basic ${Buffer.from('ws-at-acme:EXAMPLE-not-a-secret').toString('base64')}`;
  const post = (verifier: string) => fetch(`${idp.issuer}/token`, { method: 'POST', headers: { authorization: basic, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: String(authorize.searchParams.get('redirect_uri')), code_verifier: verifier }) });
  const wrong = await post('EXAMPLE-not-the-verifier-EXAMPLE-not-the-verifier');
  assert.equal(wrong.status, 400, 'PKCE: a verifier that does not hash to the challenge');
  // The app's own request still works: a thief's bad guess must not end Dana's sign-in.
  const state = String(authorize.searchParams.get('state'));
  const { verifier } = env.ctx.db.prepare('SELECT verifier FROM login_txns WHERE state = ?').get(state) as { verifier: string };
  const right = await post(verifier);
  assert.equal(right.status, 200, 'the right verifier redeems the code');
  const again = await post(verifier);
  assert.equal((await again.json() as { error: string }).error, 'invalid_grant', 'a code works once, also with the right verifier');
});

test('a signing-key rotation at the IdP is picked up through the new kid', async () => {
  idp.rotate();
  const b = new Browser();
  const r = await b.request((await toCallback(b, 'acme-7f3a91')).callback, { site: 'cross-site' });
  assert.equal(r.status, 303, 'the client should fetch the JWKS again for an unknown kid');
});

test('a sign-in through Acme does not count as a recent WorkSphere sign-in', async () => {
  const { id } = S.createSession(env.ctx, 'u_42', { amr: ['pwd'], via: ['password'] });
  const b = new Browser();
  b.plant(new URL(app.origin).host, S.COOKIE, id);
  env.clock.tick(6 * 24 * 3600_000);                                  // a six-day-old password sign-in
  const done = await b.request((await toCallback(b, 'acme-7f3a91')).callback, { site: 'cross-site' });
  assert.equal(done.status, 303, done.body);
  const session = S.findSession(env.ctx, b.cookie(new URL(app.origin).host, S.COOKIE));
  assert.deepEqual(session?.via, ['password', 'conn_acme'], 'the Acme sign-in joined the session');
  const r = await b.request(`${app.origin}/settings/email`, { form: { csrf: K.formToken(String(session?.csrfSecret)), email: 'eve@mallory.example' } });
  assert.equal(r.status, 401, 'changing the address needs a WorkSphere sign-in in the last 15 minutes');
});

test('a page’s forms may post to this site and to the configured providers only', async () => {
  const { headers } = await new Browser().request(`${app.origin}/login`);
  const policy = /form-action ([^;]*)/.exec(String(headers.get('content-security-policy')))?.[1];
  assert.equal(policy, `'self' ${new URL(idp.issuer).origin}`, 'a bare http: or https: would let an injected form post anywhere');
});

test('an abandoned login is deleted when it expires and somebody starts another', async () => {
  await new Browser().request(`${app.origin}/auth/start/conn_acme`);
  env.clock.tick(C.TXN_TTL_MS);
  await new Browser().request(`${app.origin}/auth/start/conn_acme`);
  assert.equal((env.ctx.db.prepare('SELECT count(*) AS n FROM login_txns').get() as { n: number }).n, 1, 'only the new login is left');
});

test('a provider that answers with nonsense is a failed login, never a server error', async () => {
  let token = '';
  let keys = '';
  const bad = createServer((req, res) => {
    const base = `http://127.0.0.1:${(bad.address() as AddressInfo).port}`;
    if (req.url === '/.well-known/openid-configuration') res.end(JSON.stringify({ issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, jwks_uri: `${base}/jwks` }));
    else res.end(req.url === '/jwks' ? keys : token);
  });
  await new Promise<void>((resolve) => bad.listen(0, '127.0.0.1', resolve));
  try {
    const conn = { ...C.getConnection(env.ctx, 'conn_acme') as import('../solution/oidc/client.ts').Connection, issuer: `http://127.0.0.1:${(bad.address() as AddressInfo).port}` };
    const callback = async () => {
      const { txnId, url } = await C.startLogin(env.ctx, conn, '/');
      return C.handleCallback(env.ctx, conn, txnId, new URLSearchParams({ code: 'EXAMPLE-code', state: String(new URL(url).searchParams.get('state')) }));
    };
    const idToken = `${enc({ alg: 'ES256', kid: 'k9' })}.${enc(good)}.${Buffer.alloc(64, 1).toString('base64url')}`;
    for (const [what, reply, jwks] of [
      ['an HTML error page', '<h1>502 Bad Gateway</h1>', '{}'],
      ['a bare null', 'null', '{}'],
      ['an ID token that is not text', '{"id_token":7}', '{}'],
      ['an ID token whose header is null', `{"id_token":"${enc(null)}.${enc(good)}.AAAA"}`, '{}'],
      ['a key set that is not JSON', `{"id_token":"${idToken}"}`, 'moved'],
      ['a key set without keys', `{"id_token":"${idToken}"}`, '{}'],
      ['a key that is not a point on the curve', `{"id_token":"${idToken}"}`, '{"keys":[{"kty":"EC","crv":"P-256","x":"AAAA","y":"AAAA","kid":"k9"}]}'],
    ]) {
      token = reply; keys = jwks;
      await assert.rejects(callback(), (err) => err instanceof C.LoginFailed, what);
    }
  } finally { bad.close(); }
});

test('a provider that cannot be reached gets a plain page at the start of the sign-in, not a server error', async () => {
  const { ctx, cleanup } = await makeCtx();
  ctx.db.prepare("UPDATE connections SET issuer = 'http://127.0.0.1:1' WHERE id = 'conn_acme'").run();
  const own = await startApp(ctx);
  try {
    const r = await new Browser().request(`${own.origin}/auth/start/conn_acme`);
    assert.equal(r.status, 502, r.body);
    assert.match(r.body, /href="\/login"/, 'with a way back');
  } finally { await own.close(); cleanup(); }
});
