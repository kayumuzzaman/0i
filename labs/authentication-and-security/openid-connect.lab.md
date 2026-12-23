---
title: Turn a signed statement into a login
minutes: 40
goal: Check a provider's metadata, judge an ID token claim by claim, and finish the callback that turns it into WorkSphere's own session without ever trusting an email address.
---
The password now lives at `id.worksphere.example`. Your side of the login is the relying party `ws-web`: it gets a signed statement about Dana and must decide what to believe, what to copy and what to throw away.

The signature check is done for you in this lab. You wrote one in the JWT lab. Here you need what comes after it.

## sort | source | Know which answer comes from where
see: userinfo

After the callback the web app has had contact with four things. Put each question under the one that may answer it.

item: Who signed in to `ws-web` a moment ago? || ID token || It is addressed to `ws-web`, describes one authentication and carries the nonce of this login.
item: Did Dana use a second factor for this login? || ID token || The `amr` claim lists the methods. The app copies it into the session.
item: May `ws-web` read Dana's projects at the API? || Access token || It is addressed to the API, which checks it. The app only carries it.
item: Is Dana still signed in to the web app this afternoon? || Web session || The ID token expired after five minutes, and that ended nothing. The session record has its own timeouts.
item: Has an admin ended Dana's web login? || Web session || Revocation is a change to a row on the server, and every request reads that row.
item: Which display name goes into the profile cache? || UserInfo || Profile data may come from here, once its `sub` matches the ID token's.

hint: Ask to whom each thing is addressed, and how long it is meant to be used.
why: Most mix-ups in this area are a right answer taken from the wrong place. UserInfo knows Dana's name and still cannot tell you that Dana is at this browser.

## code | discover | Read the metadata without believing it
see: discovery

Write `discover(issuer, getJson)`. `issuer` comes from your configuration. `getJson(url)` downloads a JSON document.

- The document is at the issuer followed by `/.well-known/openid-configuration`. An issuer may contain a path, such as `https://login.globex.example/staff`. One slash at the end of the issuer is removed before you add the rest.
- Throw unless the document's `issuer` is identical to the configured one, character by character.
- Throw unless `id_token_signing_alg_values_supported` contains `ES256`, the algorithm your client is registered with.
- Otherwise return the document.

```ts setup
interface Metadata { issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string; id_token_signing_alg_values_supported: string[] }
```

```ts starter
async function discover(issuer: string, getJson: (url: string) => Promise<Metadata>): Promise<Metadata> {
  const url = new URL('/.well-known/openid-configuration', issuer);
  return getJson(url.href);
}
```

```ts tests
const doc = (issuer: string, algs = ['RS256', 'ES256']): Metadata => ({
  issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/.well-known/jwks.json`, id_token_signing_alg_values_supported: algs,
});
const web = (pages: Record<string, Metadata>) => async (url: string) => {
  if (!pages[url]) throw new Error(`404 for ${url}`);
  return pages[url];
};
const WS = 'https://id.worksphere.example';
const at = (base: string) => `${base}/.well-known/openid-configuration`;
test('WorkSphere\'s own document is accepted', async () => {
  assert.equal((await discover(WS, web({ [at(WS)]: doc(WS) }))).token_endpoint, `${WS}/token`);
});
test('an issuer with a path keeps its path', async () => {
  const globex = 'https://login.globex.example/staff';
  assert.equal((await discover(globex, web({ [at(globex)]: doc(globex) }))).issuer, globex);
});
test('a document that names another issuer is refused', async () => {
  await assert.rejects(() => discover(WS, web({ [at(WS)]: doc('https://id.mallory.example') })), undefined, 'the document may confirm your issuer, never replace it');
});
test('a slash is a difference', async () => {
  await assert.rejects(() => discover(WS, web({ [at(WS)]: doc(`${WS}/`) })), undefined, 'configured without a slash, answered with one');
  assert.equal((await discover(`${WS}/`, web({ [at(WS)]: doc(`${WS}/`) }))).issuer, `${WS}/`, 'configured with a slash, answered with one');
});
test('a provider that cannot sign with ES256 is refused now, not at the first login', async () => {
  await assert.rejects(() => discover(WS, web({ [at(WS)]: doc(WS, ['RS256']) })));
});
```

```ts solution
async function discover(issuer: string, getJson: (url: string) => Promise<Metadata>): Promise<Metadata> {
  const doc = await getJson(`${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`);
  if (doc.issuer !== issuer) throw new Error(`the document is about ${doc.issuer}, not ${issuer}`);
  if (!doc.id_token_signing_alg_values_supported.includes('ES256')) throw new Error('the provider does not sign ID tokens with ES256');
  return doc;
}
```

```ts wrong | Normalizes both issuers before comparing, so two different names look equal
async function discover(issuer: string, getJson: (url: string) => Promise<Metadata>): Promise<Metadata> {
  const clean = (s: string) => s.toLowerCase().replace(/\/$/, '');
  const doc = await getJson(`${clean(issuer)}/.well-known/openid-configuration`);
  if (clean(doc.issuer) !== clean(issuer)) throw new Error('issuer');
  if (!doc.id_token_signing_alg_values_supported.includes('ES256')) throw new Error('alg');
  return doc;
}
```

```ts wrong | Builds the address from the host only and loses the path of the issuer
async function discover(issuer: string, getJson: (url: string) => Promise<Metadata>): Promise<Metadata> {
  const doc = await getJson(new URL('/.well-known/openid-configuration', issuer).href);
  if (doc.issuer !== issuer || !doc.id_token_signing_alg_values_supported.includes('ES256')) throw new Error('metadata');
  return doc;
}
```

hint: `new URL('/x', base)` replaces the whole path of `base`. Join the strings instead.
hint: The slash at the end is removed for the address only. The comparison uses the configured value as it is.
why: Everything else in the login hangs on this document: where the browser goes, where the code goes, whose keys count. The `iss` of every ID token is compared with the same configured string, so a slash that you forgive here comes back as a failed login or, worse, as a second name for the same provider.

## code | judge | Judge an ID token
see: validation

Write `judge(claims, expected, now)` for a token whose signature is already good. Return the name of the check that fails, so that the log can say why, or `'ok'`. Times are in seconds, and `SKEW` (30) is allowed on each of them.

| Result | The token is refused when |
|---|---|
| `'iss'` | it is not exactly `expected.issuer` |
| `'aud'` | `expected.clientId` is not its one and only audience |
| `'azp'` | it is present and is not `expected.clientId` |
| `'exp'` | it has passed |
| `'iat'` | the token was issued more than `MAX_TOKEN_AGE` (600) ago, or in the future |
| `'nonce'` | it is not `expected.nonce` |
| `'auth_time'` | `expected.maxAge` was sent, and the claim is missing or longer ago than that |

```ts setup
interface IdClaims { iss: string; sub: string; aud: string | string[]; azp?: string; exp: number; iat: number; nonce?: string; auth_time?: number }
interface Expected { issuer: string; clientId: string; nonce: string; maxAge?: number }
type Verdict = 'ok' | 'iss' | 'aud' | 'azp' | 'exp' | 'iat' | 'nonce' | 'auth_time';
const SKEW = 30;
const MAX_TOKEN_AGE = 600;
```

```ts starter
function judge(claims: IdClaims, expected: Expected, now: number): Verdict {
  if (claims.iss !== expected.issuer) return 'iss';
  if (now >= claims.exp) return 'exp';
  return 'ok';
}
```

```ts tests
const NOW = 1792486810;
const expected: Expected = { issuer: 'https://id.worksphere.example', clientId: 'ws-web', nonce: 'EXAMPLE-n-1' };
const good: IdClaims = { iss: expected.issuer, sub: 'u_42', aud: 'ws-web', iat: NOW - 10, exp: NOW + 290, nonce: 'EXAMPLE-n-1', auth_time: NOW - 30 };
const say = (change: Partial<IdClaims>, more: Partial<Expected> = {}) => judge({ ...good, ...change }, { ...expected, ...more }, NOW);
test('Dana\'s token is fine, with aud as a string or as a list of one', () => {
  assert.equal(say({}), 'ok');
  assert.equal(say({ aud: ['ws-web'] }), 'ok');
});
test('it must come from the provider and be meant for this client alone', () => {
  assert.equal(say({ iss: 'https://id.worksphere.example/' }), 'iss');
  assert.equal(say({ aud: 'ws-mobile' }), 'aud', 'a token for the mobile app');
  assert.equal(say({ aud: ['ws-web', 'reports-tool'] }), 'aud', 'a second audience could replay the token here');
  assert.equal(say({ aud: 'ws-web-test' }), 'aud');
  assert.equal(say({ azp: 'ws-mobile' }), 'azp');
  assert.equal(say({ azp: 'ws-web' }), 'ok', 'azp naming this client');
});
test('the nonce must be the one of this login', () => {
  assert.equal(say({ nonce: 'EXAMPLE-n-0' }), 'nonce');
  assert.equal(say({ nonce: undefined }), 'nonce', 'a nonce was sent, so one must come back');
});
test('times are checked with 30 seconds of tolerance', () => {
  assert.equal(say({ exp: NOW - 29 }), 'ok');
  assert.equal(say({ exp: NOW - 31 }), 'exp');
  assert.equal(say({ iat: NOW - 660, exp: NOW + 60 }), 'iat', 'issued 11 minutes ago, older than any pending login');
  assert.equal(say({ iat: NOW + 90 }), 'iat', 'issued 90 seconds from now');
  assert.equal(say({ iat: NOW + 20 }), 'ok', 'the provider\'s clock is 20 seconds ahead');
});
test('auth_time counts only when the app asked for a recent login', () => {
  assert.equal(say({ auth_time: NOW - 86400 }), 'ok', 'the provider reused its own session, and nobody asked for more');
  assert.equal(say({ auth_time: NOW - 86400 }, { maxAge: 900 }), 'auth_time');
  assert.equal(say({ auth_time: undefined }, { maxAge: 900 }), 'auth_time', 'required once max_age was sent');
  assert.equal(say({ auth_time: NOW - 600 }, { maxAge: 900 }), 'ok');
  assert.equal(say({ auth_time: NOW - 60 }, { maxAge: 0 }), 'auth_time', 'max_age=0 asks for a login right now');
});
```

```ts solution
function judge(claims: IdClaims, expected: Expected, now: number): Verdict {
  const { iss, azp, exp, iat, nonce, auth_time } = claims;
  const aud = [claims.aud].flat();
  if (iss !== expected.issuer) return 'iss';
  if (aud.length !== 1 || aud[0] !== expected.clientId) return 'aud';
  if (azp !== undefined && azp !== expected.clientId) return 'azp';
  if (!(now < exp + SKEW)) return 'exp';
  if (!(now - iat <= MAX_TOKEN_AGE + SKEW) || iat > now + SKEW) return 'iat';
  if (nonce !== expected.nonce) return 'nonce';
  if (expected.maxAge !== undefined && !(auth_time !== undefined && now - auth_time <= expected.maxAge + SKEW)) return 'auth_time';
  return 'ok';
}
```

```ts wrong | Accepts any list that contains this client
function judge(claims: IdClaims, expected: Expected, now: number): Verdict {
  const { iss, aud, azp, exp, iat, nonce, auth_time } = claims;
  if (iss !== expected.issuer) return 'iss';
  if (![aud].flat().includes(expected.clientId)) return 'aud';
  if (azp !== undefined && azp !== expected.clientId) return 'azp';
  if (!(now < exp + SKEW)) return 'exp';
  if (now - iat > MAX_TOKEN_AGE + SKEW || iat > now + SKEW) return 'iat';
  if (nonce !== expected.nonce) return 'nonce';
  if (expected.maxAge !== undefined && !(now - (auth_time ?? 0) <= expected.maxAge + SKEW)) return 'auth_time';
  return 'ok';
}
```

```ts wrong | Treats max_age=0 as if it had not been sent, and a missing nonce as fine
function judge(claims: IdClaims, expected: Expected, now: number): Verdict {
  const { iss, azp, exp, iat, nonce, auth_time } = claims;
  const aud = [claims.aud].flat();
  if (iss !== expected.issuer) return 'iss';
  if (aud.length !== 1 || aud[0] !== expected.clientId) return 'aud';
  if (azp !== undefined && azp !== expected.clientId) return 'azp';
  if (now >= exp + SKEW) return 'exp';
  if (now - iat > MAX_TOKEN_AGE + SKEW || iat > now + SKEW) return 'iat';
  if (nonce && nonce !== expected.nonce) return 'nonce';
  if (expected.maxAge && now - (auth_time ?? 0) > expected.maxAge + SKEW) return 'auth_time';
  return 'ok';
}
```

hint: `[claims.aud].flat()` gives a list in both cases.
hint: `if (expected.maxAge)` is false for 0. Compare with `undefined`.
why: Three of these checks differ from the ones an API makes: the audience is the client itself, the nonce ties the token to one login, and `auth_time` says when Dana last proved anything at all. A token can be ten seconds old and describe a login from yesterday.

## code | callback | Finish the callback
see: web-login

Maya's draft of the callback works in every demo. Repair it.

`app.takeTxn(id)` returns the pending login and deletes it. `op.redeem(code)` returns the claims of an ID token that passed all checks for that nonce, and throws otherwise. `app.createSession(userId, authTime, amr)` returns a new session identifier; `authTime` is in milliseconds.

A login succeeds when the transaction exists, the `state` matches it, the ID token is good, and an `active` user row has the same `iss` and `sub`. Then answer `303` to the transaction's `returnTo`, set the cookie `__Host-ws_sid`, and clear `__Host-ws_txn` with an empty value. Everything else is `400` with no session, and a transaction is used up by the first attempt, good or bad.

```ts setup
const ISSUER = 'https://id.worksphere.example';
interface Txn { state: string; nonce: string; returnTo: string }
interface User { id: string; iss: string; sub: string; email: string; status: 'active' | 'disabled' }
interface IdClaims { iss: string; sub: string; email?: string; auth_time: number; amr?: string[] }
interface Req { txnCookie: string; state: string; code: string }
interface Res { status: number; location?: string; cookies: Record<string, string> }
class App {
  txns = new Map<string, Txn>(); users: User[] = [];
  sessions = new Map<string, { userId: string; authTime: number; amr: string[] }>();
  takeTxn(id: string): Txn | undefined { const txn = this.txns.get(id); this.txns.delete(id); return txn; }
  createSession(userId: string, authTime: number, amr: string[]): string {
    const id = `EXAMPLE-sid-${this.sessions.size + 1}`;
    this.sessions.set(id, { userId, authTime, amr });
    return id;
  }
}
interface Op { redeem(code: string, nonce: string): Promise<IdClaims> }
```

```ts starter
async function callback(req: Req, app: App, op: Op): Promise<Res> {
  const txn = app.txns.get(req.txnCookie);
  const claims = await op.redeem(req.code, txn!.nonce);
  const user = app.users.find((u) => u.email === claims.email);
  const sid = app.createSession(user!.id, Date.now(), ['pwd']);
  return { status: 303, location: txn!.returnTo, cookies: { '__Host-ws_sid': sid } };
}
```

```ts tests
const dana: IdClaims = { iss: ISSUER, sub: 'u_42', email: 'dana@studio-north.example', auth_time: 1792486780, amr: ['pwd', 'otp'] };
function world(claims: IdClaims = dana) {
  const app = new App();
  app.users = [
    { id: 'u_42', iss: ISSUER, sub: 'u_42', email: 'dana@studio-north.example', status: 'active' },
    { id: 'u_91', iss: ISSUER, sub: 'u_91', email: 'eve@mallory.example', status: 'active' },
    { id: 'u_60', iss: ISSUER, sub: '1001', email: 'member@studio-north.example', status: 'active' },
    { id: 'u_88', iss: 'https://login.globex.example', sub: '1001', email: 'omar@globex.example', status: 'active' },
  ];
  app.txns.set('T1', { state: 's-1', nonce: 'n-1', returnTo: '/projects/p_19' });
  const op: Op = { async redeem(code, nonce) { if (code !== 'good' || nonce !== 'n-1') throw new Error('id_token: nonce'); return claims; } };
  return { app, op, req: { txnCookie: 'T1', state: 's-1', code: 'good' } };
}
const failed = (res: Res, app: App, why: string) => {
  assert.equal(res.status, 400, why);
  assert.equal(app.sessions.size, 0, `${why}: sessions created`);
  assert.ok(!res.cookies['__Host-ws_sid'], `${why}: a session cookie was set`);
};
test('Dana is signed in, and the session remembers how and when', async () => {
  const { app, op, req } = world();
  const res = await callback(req, app, op);
  assert.equal(res.status, 303);
  assert.equal(res.location, '/projects/p_19');
  const session = app.sessions.get(res.cookies['__Host-ws_sid']);
  assert.deepEqual(session, { userId: 'u_42', authTime: 1792486780000, amr: ['pwd', 'otp'] }, 'copied from the ID token, with auth_time in milliseconds');
  assert.equal(res.cookies['__Host-ws_txn'], '', 'the transaction cookie is cleared');
});
test('Eve writes Dana\'s address into her profile and is still Eve', async () => {
  const { app, op, req } = world({ ...dana, sub: 'u_91' });
  await callback(req, app, op);
  assert.deepEqual([...app.sessions.values()].map((s) => s.userId), ['u_91'], 'who was signed in');
});
test('the same sub at another provider is another person', async () => {
  const { app, op, req } = world({ ...dana, iss: 'https://login.globex.example', sub: '1001', email: undefined });
  await callback(req, app, op);
  assert.deepEqual([...app.sessions.values()].map((s) => s.userId), ['u_88'], 'who was signed in');
});
test('unknown and disabled accounts get no session', async () => {
  const a = world({ ...dana, sub: 'u_999' });
  failed(await callback(a.req, a.app, a.op), a.app, 'no row with this iss and sub');
  const b = world();
  b.app.users[0].status = 'disabled';
  failed(await callback(b.req, b.app, b.op), b.app, 'a disabled account');
});
test('a wrong state, a bad token or no transaction ends in 400', async () => {
  const a = world();
  failed(await callback({ ...a.req, state: 's-2' }, a.app, a.op), a.app, 'the state of another login');
  failed(await callback(a.req, a.app, a.op), a.app, 'a second attempt after a wrong state');
  const b = world();
  failed(await callback({ ...b.req, code: 'stolen' }, b.app, b.op), b.app, 'a code that gives a bad ID token');
  failed(await callback({ ...b.req, txnCookie: 'T9' }, b.app, b.op), b.app, 'no pending login in this browser');
});
```

```ts solution
async function callback(req: Req, app: App, op: Op): Promise<Res> {
  const fail: Res = { status: 400, cookies: { '__Host-ws_txn': '' } };
  const txn = app.takeTxn(req.txnCookie);
  if (!txn || req.state !== txn.state) return fail;
  let claims: IdClaims;
  try { claims = await op.redeem(req.code, txn.nonce); } catch { return fail; }
  const user = app.users.find((u) => u.iss === claims.iss && u.sub === claims.sub);
  if (!user || user.status !== 'active') return fail;
  const sid = app.createSession(user.id, claims.auth_time * 1000, claims.amr ?? []);
  return { status: 303, location: txn.returnTo, cookies: { '__Host-ws_sid': sid, '__Host-ws_txn': '' } };
}
```

```ts wrong | Looks the user up by sub alone
async function callback(req: Req, app: App, op: Op): Promise<Res> {
  const fail: Res = { status: 400, cookies: { '__Host-ws_txn': '' } };
  const txn = app.takeTxn(req.txnCookie);
  if (!txn || req.state !== txn.state) return fail;
  try {
    const claims = await op.redeem(req.code, txn.nonce);
    const user = app.users.find((u) => u.sub === claims.sub);
    if (!user || user.status !== 'active') return fail;
    const sid = app.createSession(user.id, claims.auth_time * 1000, claims.amr ?? []);
    return { status: 303, location: txn.returnTo, cookies: { '__Host-ws_sid': sid, '__Host-ws_txn': '' } };
  } catch { return fail; }
}
```

```ts wrong | Leaves the transaction in place when the state is wrong, so it can be tried again
async function callback(req: Req, app: App, op: Op): Promise<Res> {
  const fail: Res = { status: 400, cookies: { '__Host-ws_txn': '' } };
  if (app.txns.get(req.txnCookie)?.state !== req.state) return fail;
  const txn = app.takeTxn(req.txnCookie)!;
  try {
    const claims = await op.redeem(req.code, txn.nonce);
    const user = app.users.find((u) => u.iss === claims.iss && u.sub === claims.sub);
    if (!user || user.status !== 'active') return fail;
    const sid = app.createSession(user.id, claims.auth_time * 1000, claims.amr ?? []);
    return { status: 303, location: txn.returnTo, cookies: { '__Host-ws_sid': sid, '__Host-ws_txn': '' } };
  } catch { return fail; }
}
```

hint: Take the transaction first. After that line it is gone, whatever happens next.
hint: `auth_time` and `amr` are facts about the login. The provider knows them, and `Date.now()` does not.
why: An ID token is used once, here, and then dropped. What stays is a row that WorkSphere can revoke, keyed to `iss` and `sub`. Looking people up by email would have made every provider you ever connect able to sign in as Dana.
