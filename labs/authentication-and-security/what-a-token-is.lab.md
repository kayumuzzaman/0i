---
title: Decide where each request learns the truth
minutes: 40
goal: Price the two token formats, build the endpoint that says whether a token is still alive, and spend a small budget of lookups on the requests that need them.
---
Dana's token was issued at 14:00 and lives for 15 minutes. Support disables Dana's account at 14:02. In this lab you decide, request by request, whether the API finds out at once, within a minute, or at 14:15. To keep the arithmetic in whole minutes, this lab counts no clock tolerance; with WorkSphere's 30 seconds, 14:15 becomes 14:15:30.

## number | price | Price both formats
see: cost

An API like WorkSphere's grows. It now serves 3,000 requests a second. Its JWTs have a header of 48 bytes, 900 bytes of JSON claims and an RS256 signature that takes 342 characters. The alternative is an opaque token of 43 characters, introspected with a cache that answers 96% of the requests.

For the last field: the API caches an "active" answer for Dana's opaque token for 5 minutes at 14:11, the token expires at 14:15, and support disables Dana at 14:12.

field: Length of the JWT || 1608 || 1% || characters
field: Extra credential bytes with JWTs, compared with opaque tokens || 4.695 || 3% || MB a second
field: Introspection calls with opaque tokens || 120 || 2% || calls a second
field: How long Dana keeps access after 14:12 || 3 || 1% || minutes

hint: Base64URL writes 4 characters for every 3 bytes. The JWT has three parts and two dots.
hint: The cached answer would last until 14:16, but an answer must not be cached beyond the token's own expiry.
why: The JWT costs about 37 times more bytes per request, and the opaque token costs 120 calls a second to a service that must never be down. Neither number is a reason by itself. Together with the delay you can accept, they are the decision.

## code | introspect | Write the endpoint that knows
see: validation

Write the introspection endpoint of the identity provider, `introspect(req, idp, now)`. It returns `{ status, body }`.

- A caller that `isResourceServer` does not recognize gets `401`, whatever else it sent.
- The token is read from the form body. Without one there, the answer is `400`.
- Rows are stored under `sha256hex(token)`. A token is active when it has a row, the row is not revoked, `now` is before `exp`, and its user is `active` in `idp.users`.
- For an active token, the body has `active: true` with the row's `sub`, `client_id`, `scope` and `exp`. For every other token it is exactly `{ active: false }`, with status `200`.

```ts setup
interface Row { sub: string; client_id: string; scope: string; exp: number; revoked: boolean }
interface Req { authorization?: string; query: Record<string, string>; form: Record<string, string> }
interface Res { status: number; body?: Record<string, unknown> }
interface Idp { tokens: Map<string, Row>; users: Map<string, 'active' | 'disabled'> }
async function sha256hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const isResourceServer = (authorization?: string) => authorization === `Basic ${btoa('ws-api:EXAMPLE-not-a-secret')}`;
```

```ts starter
async function introspect(req: Req, idp: Idp, now: number): Promise<Res> {
  const token = req.form.token ?? req.query.token;
  const row = idp.tokens.get(await sha256hex(token));
  if (!row) return { status: 404, body: { error: 'no such token' } };
  return { status: 200, body: { active: true, ...row } };
}
```

```ts tests
const T0 = 1792570500; // the token's issue time, in seconds
const authorization = `Basic ${btoa('ws-api:EXAMPLE-not-a-secret')}`;
async function idp(): Promise<Idp> {
  const row = { sub: 'u_42', client_id: 'ws-mobile', scope: 'projects:read projects:write', exp: T0 + 900, revoked: false };
  return {
    tokens: new Map([
      [await sha256hex('EXAMPLE-op_live'), row],
      [await sha256hex('EXAMPLE-op_revoked'), { ...row, revoked: true }],
    ]),
    users: new Map([['u_42', 'active']]),
  };
}
const ask = (token: string, more: Partial<Req> = {}): Req => ({ authorization, query: {}, form: { token }, ...more });
test('a live token comes with everything the API needs', async () => {
  const { status, body } = await introspect(ask('EXAMPLE-op_live'), await idp(), T0 + 60);
  assert.equal(status, 200);
  assert.equal(body?.active, true);
  assert.deepEqual([body?.sub, body?.client_id, body?.scope], ['u_42', 'ws-mobile', 'projects:read projects:write']);
  assert.equal(body?.exp, T0 + 900, 'exp: without it the API could cache the answer for too long');
});
test('disabling the account ends the token on the very next question', async () => {
  const db = await idp();
  db.users.set('u_42', 'disabled'); // 14:02
  assert.deepEqual(await introspect(ask('EXAMPLE-op_live'), db, T0 + 121), { status: 200, body: { active: false } });
});
test('unknown, revoked and expired tokens get one and the same answer', async () => {
  const dead = { status: 200, body: { active: false } };
  assert.deepEqual(await introspect(ask('EXAMPLE-op_guess'), await idp(), T0), dead, 'an unknown token');
  assert.deepEqual(await introspect(ask('EXAMPLE-op_revoked'), await idp(), T0), dead, 'a revoked token');
  assert.deepEqual(await introspect(ask('EXAMPLE-op_live'), await idp(), T0 + 900), dead, 'at the second it expires');
});
test('a stranger learns nothing, not even about a live token', async () => {
  for (const auth of [undefined, 'Basic eHg6eHg=']) {
    const res = await introspect(ask('EXAMPLE-op_live', { authorization: auth }), await idp(), T0);
    assert.equal(res.status, 401);
    assert.ok(!JSON.stringify(res).includes('active'), 'the answer to a stranger says something about the token');
  }
  assert.equal((await introspect({ query: {}, form: {} }, await idp(), T0)).status, 401, 'check the caller before the request');
});
test('a token in the URL is not read', async () => {
  const res = await introspect({ authorization, query: { token: 'EXAMPLE-op_live' }, form: {} }, await idp(), T0);
  assert.equal(res.status, 400, 'URLs end up in access logs');
});
```

```ts solution
async function introspect(req: Req, idp: Idp, now: number): Promise<Res> {
  if (!isResourceServer(req.authorization)) return { status: 401 };
  const { token } = req.form;
  if (!token) return { status: 400, body: { error: 'invalid_request' } };
  const row = idp.tokens.get(await sha256hex(token));
  if (!row || row.revoked || now >= row.exp || idp.users.get(row.sub) !== 'active') {
    return { status: 200, body: { active: false } };
  }
  return { status: 200, body: { active: true, sub: row.sub, client_id: row.client_id, scope: row.scope, exp: row.exp } };
}
```

```ts wrong | Explains why a token is inactive, which tells a thief what they hold
async function introspect(req: Req, idp: Idp, now: number): Promise<Res> {
  if (!isResourceServer(req.authorization)) return { status: 401 };
  const { token } = req.form;
  if (!token) return { status: 400 };
  const row = idp.tokens.get(await sha256hex(token));
  if (!row) return { status: 200, body: { active: false, reason: 'unknown' } };
  if (row.revoked || now >= row.exp || idp.users.get(row.sub) !== 'active') return { status: 200, body: { active: false, reason: 'ended', sub: row.sub } };
  return { status: 200, body: { active: true, ...row } };
}
```

```ts wrong | Checks the token row and forgets the account behind it
async function introspect(req: Req, idp: Idp, now: number): Promise<Res> {
  if (!isResourceServer(req.authorization)) return { status: 401 };
  const { token } = req.form;
  if (!token) return { status: 400 };
  const row = idp.tokens.get(await sha256hex(token));
  if (!row || row.revoked || now >= row.exp) return { status: 200, body: { active: false } };
  return { status: 200, body: { active: true, ...row } };
}
```

hint: Four things can end a token. Put them in one condition with one answer.
hint: The order of the first two checks matters: identify the caller, then look at the request.
why: This is the pointer half of the chapter's picture. The row and the account are read at the moment of the question, so a change made at 14:02 is visible at 14:02. An endpoint with that power is worth attacking, which is why it answers only to known callers and never explains itself.

## code | billing | Ask only when it matters
see: decision

In Stage 10, an enterprise customer demands that a disabled administrator cannot change payment details even one minute later. Reading invoices may be up to 15 minutes behind. The tokens stay JWTs.

Write `handle(route, token, now, idp)`, which returns a status code.

- Every request: `checkLocally(token, now)` returns the claims, or `null` for a token that is forged or expired. Answer `401` for `null`.
- A route with `fresh: true` also asks `idp.introspect(token)`. Answer `401` when the token is not active, and `503` when the call throws because the identity provider is down.
- Otherwise answer `200`.

```ts setup
interface Route { name: string; fresh: boolean }
interface Claims { sub: string; exp: number }
const at = (clock: string) => { const [h, m] = clock.split(':').map(Number); return h * 60 + m; };
class Idp {
  calls = 0; down = false; private disabled = new Set<string>();
  issue(sub: string, now: number): string { return JSON.stringify({ sub, exp: now + 15, sig: 'genuine' }); }
  disable(sub: string) { this.disabled.add(sub); }
  async introspect(token: string): Promise<{ active: boolean }> {
    this.calls += 1;
    if (this.down) throw new Error('connect ETIMEDOUT');
    return { active: !this.disabled.has(JSON.parse(token).sub) };
  }
}
// Signature, issuer, audience and expiry, with a cached public key. No network.
function checkLocally(token: string, now: number): Claims | null {
  const { sub, exp, sig } = JSON.parse(token);
  return sig === 'genuine' && now < exp ? { sub, exp } : null;
}
```

```ts starter
async function handle(route: Route, token: string, now: number, idp: Idp): Promise<number> {
  return checkLocally(token, now) ? 200 : 401;
}
```

```ts tests
const invoices: Route = { name: 'GET /v1/invoices', fresh: false };
const payment: Route = { name: 'PUT /v1/payment-method', fresh: true };
test('Priya is disabled at 14:02 and cannot touch the payment details at 14:02', async () => {
  const idp = new Idp();
  const token = idp.issue('u_7', at('14:00'));
  assert.equal(await handle(payment, token, at('14:01'), idp), 200, 'before');
  idp.disable('u_7');
  assert.equal(await handle(payment, token, at('14:02'), idp), 401, 'after');
});
test('invoices stay readable until 14:15, and nobody is asked', async () => {
  const idp = new Idp();
  const token = idp.issue('u_7', at('14:00'));
  idp.disable('u_7');
  assert.equal(await handle(invoices, token, at('14:14'), idp), 200);
  assert.equal(await handle(invoices, token, at('14:15'), idp), 401);
  assert.equal(idp.calls, 0, 'calls to the identity provider for a route that may be behind');
});
test('when the identity provider is down, reads work and payment changes stop', async () => {
  const idp = new Idp();
  const token = idp.issue('u_7', at('14:00'));
  idp.down = true;
  assert.equal(await handle(invoices, token, at('14:01'), idp), 200);
  assert.equal(await handle(payment, token, at('14:01'), idp), 503, 'you do not know whether Priya is still active, so do not guess');
});
test('forged and expired tokens never reach the identity provider', async () => {
  const idp = new Idp();
  const forged = JSON.stringify({ sub: 'u_7', exp: at('14:15'), sig: 'made up' });
  assert.equal(await handle(payment, forged, at('14:01'), idp), 401);
  assert.equal(await handle(payment, idp.issue('u_7', at('13:00')), at('14:01'), idp), 401);
  assert.equal(idp.calls, 0, 'a stranger can send garbage all day; the local check should absorb it');
});
```

```ts solution
async function handle(route: Route, token: string, now: number, idp: Idp): Promise<number> {
  if (!checkLocally(token, now)) return 401;
  if (!route.fresh) return 200;
  try {
    return (await idp.introspect(token)).active ? 200 : 401;
  } catch {
    return 503;
  }
}
```

```ts wrong | Falls back to the local answer when the identity provider is down
async function handle(route: Route, token: string, now: number, idp: Idp): Promise<number> {
  if (!checkLocally(token, now)) return 401;
  if (!route.fresh) return 200;
  const { active } = await idp.introspect(token).catch(() => ({ active: true }));
  return active ? 200 : 401;
}
```

```ts wrong | Introspects every request, so an outage stops the invoices too
async function handle(route: Route, token: string, now: number, idp: Idp): Promise<number> {
  if (!checkLocally(token, now)) return 401;
  try {
    return (await idp.introspect(token)).active ? 200 : 401;
  } catch {
    return 503;
  }
}
```

hint: Do the cheap check first. It needs no network and removes everything that is forged or old.
hint: Three outcomes of the question matter: active, not active, and no answer.
why: One token format, two validation modes. A thief who can cause an outage must not gain anything by it, so the route that needs the truth stops when it cannot get it. The 503 also tells an honest client to try again, which a 401 would not.

## code | plan | Spend the lookup budget
see: local-vs-introspection

Now for a whole API. Each endpoint has `rps`, the number of different `tokens` that call it, and `maxStale`, the longest delay in seconds that its owner accepts between a revocation and the refusal. The simulator `measure` gives the worst delay and the calls a second for a choice: `{ mode: 'local' }`, or `{ mode: 'introspect', cacheSeconds }`, where 0 means no cache.

Write `plan(endpoints, lifetime)`. It returns one choice for each endpoint name, so that every `maxStale` is met with as few calls as possible. `lifetime` is the access token's, in seconds.

```ts setup
interface Endpoint { name: string; rps: number; tokens: number; maxStale: number }
type Choice = { mode: 'local' } | { mode: 'introspect'; cacheSeconds: number };
function measure(e: Endpoint, choice: Choice, lifetime: number): { stale: number; calls: number } {
  if (choice.mode === 'local') return { stale: lifetime, calls: 0 };
  const cache = Math.min(choice.cacheSeconds, lifetime); // never beyond exp
  // Each token misses once per cache lifetime. Without a cache, every request is a call.
  return { stale: cache, calls: cache > 0 ? Math.min(e.rps, e.tokens / cache) : e.rps };
}
```

```ts starter
function plan(endpoints: Endpoint[], lifetime: number): Record<string, Choice> {
  // One rule for everything: ask the issuer, and remember the answer for a minute.
  return Object.fromEntries(endpoints.map((e) => [e.name, { mode: 'introspect', cacheSeconds: 60 }]));
}
```

```ts tests
const api: Endpoint[] = [
  { name: 'read projects', rps: 1900, tokens: 12000, maxStale: 900 },
  { name: 'download file', rps: 95, tokens: 3000, maxStale: 60 },
  { name: 'change payment details', rps: 5, tokens: 40, maxStale: 0 },
];
function run(endpoints: Endpoint[], lifetime: number) {
  const chosen = plan(endpoints, lifetime);
  let calls = 0;
  for (const e of endpoints) {
    const m = measure(e, chosen[e.name], lifetime);
    assert.ok(m.stale <= e.maxStale, `${e.name}: revoked access can last ${m.stale} s, and ${e.maxStale} s is the limit`);
    calls += m.calls;
  }
  return calls;
}
test('every endpoint refuses a revoked token in time', () => { run(api, 900); });
test('WorkSphere needs 55 calls a second, not 200', () => {
  const calls = run(api, 900);
  assert.ok(calls <= 55, `${calls.toFixed(1)} calls a second; which endpoint asks more often than it has to?`);
});
test('with 5-minute tokens, more endpoints need no lookup at all', () => {
  const calls = run(api.map((e) => ({ ...e, maxStale: Math.max(e.maxStale, 300) })), 300);
  assert.equal(calls, 0, 'a delay of 300 s is allowed, and local validation gives exactly that');
});
test('a longer token lifetime moves an endpoint back to introspection', () => {
  const calls = run(api, 3600);
  assert.close(calls, 12000 / 900 + 55, 0.01, 'calls a second with tokens that live for an hour');
});
```

```ts solution
function plan(endpoints: Endpoint[], lifetime: number): Record<string, Choice> {
  const choose = (e: Endpoint): Choice =>
    e.maxStale >= lifetime ? { mode: 'local' } : { mode: 'introspect', cacheSeconds: e.maxStale };
  return Object.fromEntries(endpoints.map((e) => [e.name, choose(e)]));
}
```

```ts wrong | Validates everything locally and calls it stateless
function plan(endpoints: Endpoint[], lifetime: number): Record<string, Choice> {
  return Object.fromEntries(endpoints.map((e) => [e.name, { mode: 'local' }]));
}
```

```ts wrong | Never caches, so the file downloads cost a call each
function plan(endpoints: Endpoint[], lifetime: number): Record<string, Choice> {
  return Object.fromEntries(endpoints.map((e) => [e.name, e.maxStale >= lifetime ? { mode: 'local' } : { mode: 'introspect', cacheSeconds: 0 }]));
}
```

hint: Local validation has a fixed delay, the token's lifetime. When is that delay good enough?
hint: When it is not, the longest cache you may use is also the cheapest one.
why: The whole choice comes down to two numbers per endpoint: the delay you have and the delay you can accept. Shortening the token lifetime buys freshness everywhere at once, and introspection buys it in one place. Real systems use both.
