---
title: Defend the callback against five different attackers
minutes: 45
goal: Match redirect URIs exactly, notice when the wrong server answers, repair the callback handler until every attack fails, and move the request out of the browser.
---
Nina has reviewed Maya's callback, and the calendar connector is on the roadmap. Each task here closes a hole that the others leave open. The attacks run against small stand-ins for the identity provider and the web app.

## code | redirect | Compare a redirect URI
see: redirect

You are the identity provider. Write `redirectAllowed(requested, registered)`, which says whether a code may be sent to `requested`. `registered` is the client's list.

The requested value must be identical to a registered one, character by character. There is one exception, for native apps: when a value is registered as `http://127.0.0.1/…` or `http://[::1]/…` without a port, the request may add any port. Everything else in it must still be identical.

```ts starter
function redirectAllowed(requested: string, registered: string[]): boolean {
  return registered.some((uri) => requested.startsWith(uri));
}
```

```ts tests
const web = ['https://app.worksphere.example/auth/callback'];
const native = ['https://app.worksphere.example/oauth/mobile-callback', 'http://127.0.0.1/callback', 'http://[::1]/callback'];
test('the registered address is accepted', () => {
  assert.equal(redirectAllowed('https://app.worksphere.example/auth/callback', web), true);
});
test('addresses that only resemble it are refused', () => {
  for (const uri of [
    'https://app.worksphere.example/auth/callback/../../go?to=https://evil.example', 'https://app.worksphere.example/auth/callbackx',
    'https://app.worksphere.example/go?to=https://evil.example', 'https://app.worksphere.example.evil.example/auth/callback',
    'https://app.worksphere.example/auth/callback?next=/', 'https://app.worksphere.example/auth/x/../callback', 'https://APP.worksphere.example/auth/callback',
  ]) assert.equal(redirectAllowed(uri, web), false, uri);
});
test('a native app may listen on any local port', () => {
  assert.equal(redirectAllowed('http://127.0.0.1:51004/callback', native), true);
  assert.equal(redirectAllowed('http://[::1]:61023/callback', native), true);
  assert.equal(redirectAllowed('http://127.0.0.1/callback', native), true);
});
test('the exception is about the port and nothing else', () => {
  for (const uri of ['http://127.0.0.1:51004/other', 'http://localhost:51004/callback', 'http://127.0.0.1:80@evil.example/callback', 'http://127.0.0.1.evil.example/callback', 'https://127.0.0.1:51004/callback']) {
    assert.equal(redirectAllowed(uri, native), false, uri);
  }
  assert.equal(redirectAllowed('http://127.0.0.1:51004/callback', web), false, 'this client never registered a loopback address');
  assert.equal(redirectAllowed('https://app.worksphere.example:8443/oauth/mobile-callback', native), false, 'a port on any other host is a difference');
});
```

```ts solution
function redirectAllowed(requested: string, registered: string[]): boolean {
  if (registered.includes(requested)) return true;
  const loopback = /^(http:\/\/(?:127\.0\.0\.1|\[::1\])):\d{1,5}(\/.*)$/.exec(requested);
  return loopback !== null && registered.includes(loopback[1] + loopback[2]);
}
```

```ts wrong | Lets the URL parser tidy up first, so different texts become equal
function redirectAllowed(requested: string, registered: string[]): boolean {
  const url = new URL(requested);
  if (url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname) && !url.username) url.port = '';
  return registered.includes(url.href);
}
```

```ts wrong | Compares scheme and host only
function redirectAllowed(requested: string, registered: string[]): boolean {
  const a = new URL(requested);
  return registered.some((uri) => { const b = new URL(uri); return a.protocol === b.protocol && a.hostname === b.hostname; });
}
```

hint: Start with `registered.includes(requested)`. That is the whole rule for everything except loopback.
hint: For loopback, take the port out of the requested text with a pattern that allows only digits there, and compare the rest again.
why: This one comparison decides where codes go. In the open-redirector chain Eve builds the request herself, so state, nonce and PKCE are all hers and all correct. Only the redirect URI is not something she can choose.

## code | mixup | Notice that the wrong server answered
see: mixup

WorkSphere connects calendars from several servers. When Dana clicks Connect, the app stores a transaction with the issuer she chose, whether that server sends `iss` in its answers (`sendsIss`, from its metadata), and the redirect URI it used. Every provider has a redirect URI of its own.

Write `fromExpectedServer(txn, answer)`. The code may be redeemed only if it returns `true`.

- An `iss` in the answer must be identical to the stored issuer.
- A missing `iss` is refused when the server sends one.
- When the server does not send one, fall back to the address: the answer must have arrived at the redirect URI of this transaction.

```ts setup
interface Txn { issuer: string; sendsIss: boolean; redirectUri: string }
interface Answer { arrivedAt: string; code?: string; error?: string; iss?: string }
const ORBIT = 'https://calendar.example';                // does not send iss today
const MALLORY = 'https://cal.mallory.example';           // Eve's server
const at = (name: string) => `https://app.worksphere.example/integrations/${name}/callback`;
```

```ts starter
function fromExpectedServer(txn: Txn, answer: Answer): boolean {
  return true; // state matched, so this is our login. Is that enough?
}
```

```ts tests
const orbit: Txn = { issuer: ORBIT, sendsIss: false, redirectUri: at('orbit') };
const mallory = (sendsIss: boolean): Txn => ({ issuer: MALLORY, sendsIss, redirectUri: at('mallory') });
test('Dana connects Orbit', () => {
  assert.equal(fromExpectedServer(orbit, { arrivedAt: at('orbit'), code: 'O' }), true);
});
test('Dana chose Mallory Cal, which forwarded her to Orbit', () => {
  const answer: Answer = { arrivedAt: at('orbit'), code: 'O' };
  assert.equal(fromExpectedServer(mallory(false), answer), false, 'the code came to Orbit\'s address; redeeming it now would hand Orbit\'s code to Eve');
  assert.equal(fromExpectedServer(mallory(true), answer), false, 'Mallory claims to send iss, and there is none');
});
test('the same attack once Orbit sends iss', () => {
  for (const sendsIss of [true, false]) {
    assert.equal(fromExpectedServer(mallory(sendsIss), { arrivedAt: at('mallory'), code: 'O', iss: ORBIT }), false, 'Orbit put its own name on this answer');
  }
});
test('Orbit starts to send iss before your metadata is refreshed', () => {
  assert.equal(fromExpectedServer(orbit, { arrivedAt: at('orbit'), code: 'O', iss: ORBIT }), true);
});
test('the issuer is compared as text, and errors are checked too', () => {
  const ws: Txn = { issuer: 'https://id.worksphere.example', sendsIss: true, redirectUri: at('ws') };
  assert.equal(fromExpectedServer(ws, { arrivedAt: at('ws'), code: 'C', iss: 'https://id.worksphere.example/' }), false, 'a slash more');
  assert.equal(fromExpectedServer(ws, { arrivedAt: at('ws'), code: 'C', iss: 'https://id.worksphere.example.evil.example' }), false);
  assert.equal(fromExpectedServer(ws, { arrivedAt: at('ws'), error: 'access_denied' }), false, 'an error without iss did not come from this server either');
});
```

```ts solution
function fromExpectedServer(txn: Txn, answer: Answer): boolean {
  if (answer.iss !== undefined) return answer.iss === txn.issuer;
  if (txn.sendsIss) return false;
  return answer.arrivedAt === txn.redirectUri;
}
```

```ts wrong | Compares iss only when it is there, so leaving it out is the attack
function fromExpectedServer(txn: Txn, answer: Answer): boolean {
  return answer.iss === undefined || answer.iss === txn.issuer;
}
```

```ts wrong | Demands iss from everyone, which breaks Orbit
function fromExpectedServer(txn: Txn, answer: Answer): boolean {
  return answer.iss === txn.issuer;
}
```

hint: Three cases: `iss` is there, `iss` is missing and should not be, `iss` is missing and never comes.
why: In a mix-up nothing is forged. Dana's browser carries her own state, and the client itself takes the code to the wrong address. The only useful question is who sent this, and it has to be asked before the exchange, because afterwards Eve has the code.

## code | handler | Repair the callback handler
see: handler

The starter is Maya's first draft. Rewrite `callback(req, site)`. Return `{ status: 303, location, user }` for a good login. Otherwise return `{ status: 400, reason }`, and push the same reason to `site.log`. Check in this order:

1. `no_transaction`: `site.take(req.cookie)` finds nothing. It deletes what it returns.
2. `state_mismatch`: the `state` in the URL is not the transaction's.
3. `issuer_mismatch`: `iss` is not the transaction's issuer. This server always sends it.
4. `authorization_error`: the answer carries an `error`, or no `code`.
5. `exchange_failed`: `site.exchange(code, verifier, redirectUri)` throws.
6. `nonce_mismatch`: the nonce in the ID token is missing or not the transaction's.

Only then call `site.store(tokens)`. The log never contains a code or a state.

```ts setup
interface Txn { state: string; nonce: string; verifier: string; issuer: string; redirectUri: string; returnTo: string }
interface Tokens { user: string; nonce?: string }
interface Req { cookie: string; url: string }
interface Res { status: number; location?: string; user?: string; reason?: string }
const ISSUER = 'https://id.worksphere.example';
const CALLBACK = 'https://app.worksphere.example/auth/callback';
class Site {
  txns = new Map<string, Txn>(); log: string[] = []; stored: Tokens[] = []; exchanges = 0;
  codes = new Map<string, { verifier: string; tokens: Tokens }>(); enforcesPkce = true;
  take(cookie: string): Txn | undefined { const t = this.txns.get(cookie); this.txns.delete(cookie); return t; }
  findByState(state: string): Txn | undefined { return [...this.txns.values()].find((t) => t.state === state); }
  async exchange(code: string, verifier: string, redirectUri: string): Promise<Tokens> {
    this.exchanges += 1;
    const row = this.codes.get(code); this.codes.delete(code);
    if (!row || redirectUri !== CALLBACK || (this.enforcesPkce && row.verifier !== verifier)) throw new Error('invalid_grant');
    return row.tokens;
  }
  store(tokens: Tokens) { this.stored.push(tokens); }
}
```

```ts starter
async function callback(req: Req, site: Site): Promise<Res> {
  site.log.push(`callback ${req.url}`);
  const q = new URL(req.url).searchParams;
  const txn = site.findByState(q.get('state') ?? '');
  const tokens = await site.exchange(q.get('code')!, txn?.verifier ?? '', q.get('redirect_uri') ?? CALLBACK);
  site.store(tokens);
  return { status: 303, location: q.get('returnTo') ?? txn?.returnTo ?? '/', user: tokens.user };
}
```

```ts tests
function world() {
  const site = new Site();
  const txn = (n: string, returnTo: string): Txn => ({ state: `EXAMPLE-state-${n}`, nonce: `nonce-${n}`, verifier: `verifier-${n}`, issuer: ISSUER, redirectUri: CALLBACK, returnTo });
  site.txns.set('dana', txn('D', '/projects/p_19')); site.txns.set('eve', txn('E', '/'));
  site.codes.set('EXAMPLE-code-D', { verifier: 'verifier-D', tokens: { user: 'u_42', nonce: 'nonce-D' } });
  site.codes.set('EXAMPLE-code-E', { verifier: 'verifier-E', tokens: { user: 'u_91', nonce: 'nonce-E' } });
  const url = (q: Record<string, string>) => `${CALLBACK}?${new URLSearchParams({ state: 'EXAMPLE-state-D', code: 'EXAMPLE-code-D', iss: ISSUER, ...q })}`;
  return { site, url, go: (cookie: string, q: Record<string, string> = {}) => callback({ cookie, url: url(q) }, site) };
}
test('Dana signs in once, and the same link does not work again', async () => {
  const { site, go } = world();
  assert.deepEqual(await go('dana', { returnTo: 'https://evil.example' }), { status: 303, location: '/projects/p_19', user: 'u_42' }, 'the way back comes from the transaction, not from the URL');
  assert.equal((await go('dana')).reason, 'no_transaction', 'a replay');
  assert.equal(site.stored.length, 1);
});
test('a forged callback in Dana\'s browser is refused before any code is sent', async () => {
  const { site, go } = world();
  const r = await go('dana', { state: 'EXAMPLE-state-E', code: 'EXAMPLE-code-E' });
  assert.deepEqual([r.status, r.reason], [400, 'state_mismatch'], 'Eve\'s state finds Eve\'s transaction, but this browser holds Dana\'s');
  assert.equal(site.exchanges, 0, 'calls to the token endpoint');
});
test('an answer from another server is refused before its content is read', async () => {
  const { site, url, go } = world();
  assert.equal((await go('dana', { iss: 'https://cal.mallory.example' })).reason, 'issuer_mismatch');
  assert.equal((await go('eve', { state: 'EXAMPLE-state-E', iss: 'https://cal.mallory.example', error: 'access_denied' })).reason, 'issuer_mismatch', 'also when it is an error');
  assert.equal(site.exchanges, 0, 'calls to the token endpoint');
  const silent = world();
  const bare = new URL(url({}));
  bare.searchParams.delete('iss');
  assert.equal((await callback({ cookie: 'dana', url: bare.href }, silent.site)).reason, 'issuer_mismatch', 'this server always sends iss, so an answer without it is not from this server');
});
test('Eve puts Dana\'s stolen code into her own login', async () => {
  const strict = world();
  assert.equal((await strict.go('eve', { state: 'EXAMPLE-state-E' })).reason, 'exchange_failed', 'PKCE stops it: the verifier comes from Eve\'s transaction');
  const lax = world();
  lax.site.enforcesPkce = false;
  assert.equal((await lax.go('eve', { state: 'EXAMPLE-state-E' })).reason, 'nonce_mismatch', 'when the server forgets PKCE, the nonce stops it');
  assert.equal(lax.site.stored.length, 0, 'tokens stored before the nonce was checked');
});
test('an ID token without a nonce is refused, and so is a cancelled login', async () => {
  const { site, go } = world();
  site.codes.set('EXAMPLE-code-D', { verifier: 'verifier-D', tokens: { user: 'u_42' } });
  assert.equal((await go('dana')).reason, 'nonce_mismatch');
  assert.equal((await go('eve', { state: 'EXAMPLE-state-E', error: 'access_denied' })).reason, 'authorization_error');
});
test('the log has the reasons and no secrets', async () => {
  const { site, go } = world();
  await go('dana', { state: 'EXAMPLE-state-E' });
  await go('eve', { state: 'EXAMPLE-state-E' });
  assert.ok(!/EXAMPLE-/.test(site.log.join('\n')), `the log contains a code or a state:\n${site.log.join('\n')}`);
  assert.deepEqual(site.log, ['state_mismatch', 'exchange_failed']);
});
```

```ts solution
async function callback(req: Req, site: Site): Promise<Res> {
  const fail = (reason: string): Res => { site.log.push(reason); return { status: 400, reason }; };
  const q = new URL(req.url).searchParams;
  const txn = site.take(req.cookie);
  if (!txn) return fail('no_transaction');
  if (q.get('state') !== txn.state) return fail('state_mismatch');
  if (q.get('iss') !== txn.issuer) return fail('issuer_mismatch');
  const code = q.get('code');
  if (q.has('error') || !code) return fail('authorization_error');
  let tokens: Tokens;
  try { tokens = await site.exchange(code, txn.verifier, txn.redirectUri); } catch { return fail('exchange_failed'); }
  if (tokens.nonce !== txn.nonce) return fail('nonce_mismatch');
  site.store(tokens);
  return { status: 303, location: txn.returnTo, user: tokens.user };
}
```

```ts wrong | Finds the transaction by the state in the URL, so Eve's state always matches itself
async function callback(req: Req, site: Site): Promise<Res> {
  const fail = (reason: string): Res => { site.log.push(reason); return { status: 400, reason }; };
  const q = new URL(req.url).searchParams;
  const txn = site.findByState(q.get('state') ?? '');
  if (!txn) return fail('no_transaction');
  site.txns.forEach((t, key) => { if (t === txn) site.txns.delete(key); });
  if (q.get('iss') !== txn.issuer) return fail('issuer_mismatch');
  if (q.has('error') || !q.get('code')) return fail('authorization_error');
  let tokens: Tokens;
  try { tokens = await site.exchange(q.get('code')!, txn.verifier, txn.redirectUri); } catch { return fail('exchange_failed'); }
  if (tokens.nonce !== txn.nonce) return fail('nonce_mismatch');
  site.store(tokens);
  return { status: 303, location: txn.returnTo, user: tokens.user };
}
```

```ts wrong | Checks iss only when it is there, so Mallory leaves it out
async function callback(req: Req, site: Site): Promise<Res> {
  const fail = (reason: string): Res => { site.log.push(reason); return { status: 400, reason }; };
  const q = new URL(req.url).searchParams;
  const txn = site.take(req.cookie);
  if (!txn) return fail('no_transaction');
  if (q.get('state') !== txn.state) return fail('state_mismatch');
  if (q.has('iss') && q.get('iss') !== txn.issuer) return fail('issuer_mismatch');
  const code = q.get('code');
  if (q.has('error') || !code) return fail('authorization_error');
  let tokens: Tokens;
  try { tokens = await site.exchange(code, txn.verifier, txn.redirectUri); } catch { return fail('exchange_failed'); }
  if (tokens.nonce !== txn.nonce) return fail('nonce_mismatch');
  site.store(tokens);
  return { status: 303, location: txn.returnTo, user: tokens.user };
}
```

```ts wrong | Compares the nonce only when there is one, and after storing the tokens
async function callback(req: Req, site: Site): Promise<Res> {
  const fail = (reason: string): Res => { site.log.push(reason); return { status: 400, reason }; };
  const q = new URL(req.url).searchParams;
  const txn = site.take(req.cookie);
  if (!txn) return fail('no_transaction');
  if (q.get('state') !== txn.state) return fail('state_mismatch');
  if (q.get('iss') !== txn.issuer) return fail('issuer_mismatch');
  if (q.has('error') || !q.get('code')) return fail('authorization_error');
  let tokens: Tokens;
  try { tokens = await site.exchange(q.get('code')!, txn.verifier, txn.redirectUri); } catch { return fail('exchange_failed'); }
  site.store(tokens);
  if (tokens.nonce && tokens.nonce !== txn.nonce) return fail('nonce_mismatch');
  return { status: 303, location: txn.returnTo, user: tokens.user };
}
```

```ts wrong | Reacts to the error before knowing who sent it
async function callback(req: Req, site: Site): Promise<Res> {
  const fail = (reason: string): Res => { site.log.push(reason); return { status: 400, reason }; };
  const q = new URL(req.url).searchParams;
  const txn = site.take(req.cookie);
  if (q.has('error')) return fail('authorization_error');
  if (!txn) return fail('no_transaction');
  if (q.get('state') !== txn.state) return fail('state_mismatch');
  if (q.get('iss') !== txn.issuer) return fail('issuer_mismatch');
  if (!q.get('code')) return fail('authorization_error');
  let tokens: Tokens;
  try { tokens = await site.exchange(q.get('code')!, txn.verifier, txn.redirectUri); } catch { return fail('exchange_failed'); }
  if (tokens.nonce !== txn.nonce) return fail('nonce_mismatch');
  site.store(tokens);
  return { status: 303, location: txn.returnTo, user: tokens.user };
}
```

hint: Everything in the URL was chosen by whoever made the browser open it. Everything in the transaction was chosen by you.
hint: A small helper `fail(reason)` that writes the log and returns the response keeps the six checks to one line each.
why: The checks before the exchange protect the code, and the check after it protects the login. Each reason has its own name in the log because the user sees only one message, and because a burst of `issuer_mismatch` and a burst of `state_mismatch` are two very different mornings.

## code | par | Take the request out of the browser
see: par

You are the identity provider again. Finish `PushedRequests`.

- `push(clientId, params, now)` runs after the client has authenticated as `clientId`. It stores the parameters and returns `{ request_uri, expires_in: 60 }`. Create the address with `reference()`. Throw when `params.client_id` names another client.
- `authorize(query, now)` receives what the browser sent. With a `request_uri`, return the pushed parameters and nothing else. Throw when the reference is unknown, already used, 60 seconds old or older, or was pushed by another client than `query.client_id`.
- Without a `request_uri`, return the query itself, unless the client is in `required`: then throw.

```ts setup
type Params = Record<string, string>;
const reference = () => `urn:ietf:params:oauth:request_uri:EXAMPLE-${[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
```

```ts starter
class PushedRequests {
  private pushed = new Map<string, Params>();
  constructor(private required: Set<string>) {}

  push(clientId: string, params: Params, now: number): { request_uri: string; expires_in: number } {
    const request_uri = reference();
    this.pushed.set(request_uri, params);
    return { request_uri, expires_in: 60 };
  }

  authorize(query: Params, now: number): Params {
    return { ...this.pushed.get(query.request_uri), ...query };
  }
}
```

```ts tests
const good: Params = { client_id: 'ws-web', response_type: 'code', redirect_uri: 'https://app.worksphere.example/auth/callback', scope: 'openid projects:read', state: 'S' };
const start = () => { const server = new PushedRequests(new Set(['ws-web'])); return { server, ...server.push('ws-web', good, 0) }; };
test('the browser carries two values, and the server knows the rest', () => {
  const { server, request_uri, expires_in } = start();
  assert.equal(expires_in, 60);
  assert.deepEqual(server.authorize({ client_id: 'ws-web', request_uri }, 5), good);
});
test('values added in the browser change nothing', () => {
  const { server, request_uri } = start();
  const seen = server.authorize({ client_id: 'ws-web', request_uri, scope: 'admin', redirect_uri: 'https://evil.example', prompt: 'none' }, 5);
  assert.deepEqual(seen, good, 'only what the client pushed counts');
});
test('a reference works once, for one client, for a minute', () => {
  const a = start();
  a.server.authorize({ client_id: 'ws-web', request_uri: a.request_uri }, 5);
  assert.throws(() => a.server.authorize({ client_id: 'ws-web', request_uri: a.request_uri }, 6), undefined, 'a second use was accepted');
  const b = start();
  assert.throws(() => b.server.authorize({ client_id: 'ws-web', request_uri: b.request_uri }, 60), undefined, 'accepted after 60 seconds');
  const c = start();
  assert.throws(() => c.server.authorize({ client_id: 'ws-mobile', request_uri: c.request_uri }, 5), undefined, 'accepted for another client');
  assert.throws(() => c.server.authorize({ client_id: 'ws-web', request_uri: 'urn:ietf:params:oauth:request_uri:guess' }, 5), undefined, 'accepted an unknown reference');
});
test('nobody can build a link for ws-web by hand', () => {
  const { server } = start();
  assert.throws(() => server.authorize(good, 5), undefined, 'ws-web must push its requests');
  const mobile = { ...good, client_id: 'ws-mobile' };
  assert.deepEqual(server.authorize(mobile, 5), mobile, 'ws-mobile still sends its request through the browser');
});
test('a client cannot push in the name of another', () => {
  const { server } = start();
  assert.throws(() => server.push('ws-at-mallory', good, 0));
});
```

```ts solution
class PushedRequests {
  private pushed = new Map<string, { params: Params; expiresAt: number }>();
  constructor(private required: Set<string>) {}

  push(clientId: string, params: Params, now: number): { request_uri: string; expires_in: number } {
    if (params.client_id !== clientId) throw new Error('invalid_request: client_id');
    const request_uri = reference();
    this.pushed.set(request_uri, { params: { ...params }, expiresAt: now + 60 });
    return { request_uri, expires_in: 60 };
  }

  authorize(query: Params, now: number): Params {
    if (!query.request_uri) {
      if (this.required.has(query.client_id)) throw new Error('invalid_request: this client must push its requests');
      return query;
    }
    const row = this.pushed.get(query.request_uri);
    if (!row || now >= row.expiresAt || row.params.client_id !== query.client_id) throw new Error('invalid_request_uri');
    this.pushed.delete(query.request_uri);
    return row.params;
  }
}
```

```ts wrong | Merges the URL over the pushed values, so the browser can still edit them
class PushedRequests {
  private pushed = new Map<string, { params: Params; expiresAt: number }>();
  constructor(private required: Set<string>) {}
  push(clientId: string, params: Params, now: number) {
    if (params.client_id !== clientId) throw new Error('client_id');
    const request_uri = reference();
    this.pushed.set(request_uri, { params, expiresAt: now + 60 });
    return { request_uri, expires_in: 60 };
  }
  authorize(query: Params, now: number): Params {
    const { request_uri, ...rest } = query;
    if (!request_uri) { if (this.required.has(query.client_id)) throw new Error('push'); return query; }
    const row = this.pushed.get(request_uri);
    if (!row || now >= row.expiresAt || row.params.client_id !== query.client_id) throw new Error('invalid_request_uri');
    this.pushed.delete(request_uri);
    return { ...row.params, ...rest };
  }
}
```

```ts wrong | Supports pushing but still accepts a hand-made link for ws-web
class PushedRequests {
  private pushed = new Map<string, { params: Params; expiresAt: number }>();
  constructor(private required: Set<string>) {}
  push(clientId: string, params: Params, now: number) {
    if (params.client_id !== clientId) throw new Error('client_id');
    const request_uri = reference();
    this.pushed.set(request_uri, { params, expiresAt: now + 60 });
    return { request_uri, expires_in: 60 };
  }
  authorize(query: Params, now: number): Params {
    if (!query.request_uri) return query;
    const row = this.pushed.get(query.request_uri);
    if (!row || now >= row.expiresAt || row.params.client_id !== query.client_id) throw new Error('invalid_request_uri');
    this.pushed.delete(query.request_uri);
    return row.params;
  }
}
```

hint: Store the time together with the parameters, and delete the row when it is used.
hint: When there is a `request_uri`, the only other value you need from the query is `client_id`.
why: Offering PAR protects nobody as long as the old way still works, just as with PKCE. With the requirement switched on, a crafted link in the name of `ws-web` cannot exist. The answer still comes back through the browser, so the handler you wrote above stays as important as before.
