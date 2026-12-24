---
title: Give each token its one job
minutes: 45
goal: Count what a thief's phone could do, find the longest access token lifetime that keeps a promise, write a client that sends each token to one place only, and keep a refresh from passing as a login.
---
Omar's phone was stolen at 13:50 with the app open. At 14:02 an admin pressed Disable user, which ended his web session and nothing else. At 16:41 Nina found out and revoked the grant by hand.

You will work through that afternoon in numbers first. Then you write the parts that a good answer needs: a lifetime that fits the promise, an app that handles an expired token well, and a check that a refresh cannot satisfy.

## number | afternoon | Count what the phone did
see: why

The phone got an access token at 13:50 and refreshed on time, once per token lifetime, until the refresh token was revoked at 16:41. Leave the API's clock tolerance out of it.

field: Successful refreshes after the admin pressed the button at 14:02, with 15-minute tokens || 11 || 0 || refreshes
field: The same, if access tokens had lived 5 minutes and nothing else had changed || 32 || 0 || refreshes
field: Minutes that the last access token outlived the revocation at 16:41, with 15-minute tokens || 9 || 0 || minutes
field: The same, with 5-minute tokens || 4 || 0 || minutes

hint: With 15-minute tokens the refreshes happen at 14:05, 14:20, 14:35 and so on. Find the last one before 16:41.
hint: The last token lives one full lifetime from the moment it was issued, whatever happens to the grant.
why: The shorter lifetime made the last five minutes better and the two hours before them no better at all: the phone just asked more often. A lifetime limits one token. Only revocation at the identity provider stops the next one.

## code | lifetime | Find the longest lifetime that keeps the promise
see: lifetimes

A shorter lifetime costs refreshes and outage slack, so you want the **longest** one that a promise allows. Write `lifetime(p)`. It returns whole minutes, or `null` when no lifetime can do it.

- `p.endsWithin`: after a disablement every token must be dead within this many seconds. The worst case is a token issued one moment before, and the API accepts a token for `p.tolerance` seconds after it expires.
- `p.devices` and `p.maxRefreshes`: each active device refreshes once per lifetime, and the identity provider can serve at most this many refreshes a second.
- `p.outage`: the app must survive an identity provider outage that begins right after a refresh and lasts this many minutes. Here, count the lifetime alone and not the tolerance.

```ts setup
interface Promise_ { endsWithin: number; tolerance: number; devices: number; maxRefreshes: number; outage: number }
```

```ts starter
function lifetime(p: Promise_): number | null {
  return Math.floor(p.endsWithin / 60);
}
```

```ts tests
const worksphere: Promise_ = { endsWithin: 330, tolerance: 30, devices: 40_000, maxRefreshes: 200, outage: 5 };
test('WorkSphere: everything ends within 5 minutes 30 seconds', () => {
  assert.equal(lifetime(worksphere), 5, 'the longest lifetime that fits, in minutes');
});
test('a promise of exactly 5 minutes leaves no room for a 5-minute token', () => {
  assert.equal(lifetime({ ...worksphere, endsWithin: 300, outage: 1 }), 4, 'a token that lives 5 minutes is accepted for 5 minutes 30 seconds');
});
test('one minute for exports cannot be promised by a lifetime', () => {
  assert.equal(lifetime({ ...worksphere, endsWithin: 60, outage: 0 }), null, 'a 1-minute token is accepted for 90 seconds, and 0 minutes is not a lifetime');
});
test('the load counts too', () => {
  assert.equal(lifetime({ ...worksphere, devices: 80_000 }), null, '80,000 devices with 5-minute tokens are 267 refreshes a second, and a longer lifetime breaks the promise');
  assert.equal(lifetime({ ...worksphere, devices: 60_000 }), 5, '60,000 devices are exactly 200 refreshes a second, which is allowed');
});
test('a generous promise gives a long lifetime, not the shortest that works', () => {
  assert.equal(lifetime({ ...worksphere, endsWithin: 930, outage: 10 }), 15, 'fewer refreshes at no cost');
});
test('an outage longer than the promise is a contradiction', () => {
  assert.equal(lifetime({ ...worksphere, outage: 15 }), null);
});
```

```ts solution
function lifetime(p: Promise_): number | null {
  const longest = Math.floor((p.endsWithin - p.tolerance) / 60);
  if (longest < 1 || longest < p.outage) return null;
  if (p.devices / (longest * 60) > p.maxRefreshes) return null;
  return longest;
}
```

```ts wrong | Forgets that the API accepts a token a little after it expires
function lifetime(p: Promise_): number | null {
  const longest = Math.floor(p.endsWithin / 60);
  if (longest < 1 || longest < p.outage || p.devices / (longest * 60) > p.maxRefreshes) return null;
  return longest;
}
```

```ts wrong | Returns the shortest lifetime that the identity provider can serve
function lifetime(p: Promise_): number | null {
  const longest = Math.floor((p.endsWithin - p.tolerance) / 60);
  for (let m = Math.max(1, p.outage); m <= longest; m += 1) if (p.devices / (m * 60) <= p.maxRefreshes) return m;
  return null;
}
```

hint: The promise sets the upper limit. The load and the outage both get worse as the lifetime gets shorter, so if the upper limit fails them, nothing below it will pass.
hint: Refreshes a second are devices divided by the lifetime in seconds.
why: The third test is the reason that the next chapter exists. One minute for exports is out of reach for any lifetime here, so those few endpoints need a check of their own, and the other endpoints do not have to pay for it.

## code | client | Write the app that sends each token to one place
see: three

The app holds three tokens. Write `App.get(path)`, which calls `world.api(path, headers)` with an `authorization` header and handles what comes back.

- On `401`, refresh once: `await world.token({ grant_type: 'refresh_token', refresh_token, client_id: 'ws-mobile' })`. Keep the new `access_token`, repeat the request, and return the second answer whatever it is. Any other status is returned as it is.
- When the refresh answers with `error: 'invalid_grant'`, set `this.tokens` to `null` and return `{ status: 401, action: 'sign-in' }`. Do the same when there are no tokens at all.
- When `world.token` throws, the identity provider cannot be reached. Keep the tokens and return `{ status: 503, action: 'try-later' }`.
- Requests that run into the expired token at the same moment share one refresh.

```ts setup
interface Tokens { access: string; id: string; refresh: string }
interface Reply { status: number; body?: string; action?: 'sign-in' | 'try-later' }
class World {
  valid = 'at-1'; // the access token that the API accepts at the moment
  grant: 'live' | 'revoked' = 'live';
  idpDown = false;
  apiSaw: string[] = [];
  refreshes = 0;
  calls = 0;
  async api(path: string, headers: Record<string, string>): Promise<Reply> {
    this.calls += 1;
    this.apiSaw.push(JSON.stringify([path, headers]));
    await null;
    if (headers.authorization !== `Bearer ${this.valid}`) return { status: 401 };
    return path === '/v1/projects/p_12' ? { status: 403 } : { status: 200, body: `data of ${path}` };
  }
  async token(form: Record<string, string>): Promise<{ access_token?: string; error?: string }> {
    this.refreshes += 1;
    await null;
    if (this.idpDown) throw new Error('connect timeout');
    if (form.grant_type !== 'refresh_token' || form.client_id !== 'ws-mobile') return { error: 'invalid_request' };
    if (form.refresh_token !== 'rt-1' || this.grant === 'revoked') return { error: 'invalid_grant' };
    this.valid = `at-${this.refreshes + 1}`;
    return { access_token: this.valid };
  }
}
const fresh = (): Tokens => ({ access: 'at-1', id: 'id-token-of-omar', refresh: 'rt-1' });
```

```ts starter
class App {
  constructor(private world: World, public tokens: Tokens | null) {}

  async get(path: string): Promise<Reply> {
    const t = this.tokens!;
    // "The API needs to know who the user is, and the refresh token saves a round trip."
    return this.world.api(path, { authorization: `Bearer ${t.id}`, 'x-refresh-token': t.refresh });
  }
}
```

```ts tests
const start = () => { const world = new World(); return { world, app: new App(world, fresh()) }; };
test('an ordinary call uses the access token and nothing else', async () => {
  const { world, app } = start();
  assert.deepEqual(await app.get('/v1/projects'), { status: 200, body: 'data of /v1/projects' });
  assert.equal(world.refreshes, 0, 'refreshes while the token is still good');
});
test('an expired access token is repaired without the user noticing', async () => {
  const { world, app } = start();
  world.valid = 'expired';
  assert.equal((await app.get('/v1/projects')).status, 200, 'refresh first; sending people to the login page on every 401 signs them out every few minutes');
  assert.equal((await app.get('/v1/projects')).status, 200);
  assert.equal(world.refreshes, 1, 'the second call must use the new access token');
});
test('the API never sees the ID token or the refresh token', async () => {
  const { world, app } = start();
  world.valid = 'expired';
  await app.get('/v1/projects');
  for (const secret of ['id-token-of-omar', 'rt-1']) assert.ok(!world.apiSaw.some((s) => s.includes(secret)), `the API received ${secret}`);
});
test('a revoked grant means signing in again, and the dead tokens are gone', async () => {
  const { world, app } = start();
  world.valid = 'expired'; world.grant = 'revoked';
  assert.deepEqual(await app.get('/v1/projects'), { status: 401, action: 'sign-in' });
  assert.equal(app.tokens, null, 'tokens that are left in the app');
  assert.deepEqual(await app.get('/v1/projects'), { status: 401, action: 'sign-in' }, 'the next call, without tokens');
});
test('an identity provider that is down is not a reason to sign out', async () => {
  const { world, app } = start();
  world.valid = 'expired'; world.idpDown = true;
  assert.deepEqual(await app.get('/v1/projects'), { status: 503, action: 'try-later' });
  world.idpDown = false;
  assert.equal((await app.get('/v1/projects')).status, 200, 'five minutes later the same tokens still work');
});
test('403 is an answer, not a token problem', async () => {
  const { world, app } = start();
  assert.equal((await app.get('/v1/projects/p_12')).status, 403);
  assert.equal(world.refreshes, 0, 'a new token carries the same person with the same rights');
});
test('one refresh per call: a token that the API keeps refusing does not cause a loop', async () => {
  const { world, app } = start();
  world.token = async () => { world.refreshes += 1; if (world.refreshes > 5) throw new Error('still refreshing'); return { access_token: 'at-for-another-audience' }; };
  world.valid = 'expired';
  assert.equal((await app.get('/v1/projects')).status, 401, 'the second answer');
  assert.equal(world.refreshes, 1);
});
test('five screens load at once and share one refresh', async () => {
  const { world, app } = start();
  world.valid = 'expired';
  const replies = await Promise.all(['/a', '/b', '/c', '/d', '/e'].map((p) => app.get(p)));
  assert.deepEqual(replies.map((r) => r.status), [200, 200, 200, 200, 200]);
  assert.equal(world.refreshes, 1, 'refreshes for five requests');
});
```

```ts solution
class App {
  private running: Promise<void> | null = null;

  constructor(private world: World, public tokens: Tokens | null) {}

  private async refresh(): Promise<void> {
    if (!this.tokens) return;
    const form = { grant_type: 'refresh_token', refresh_token: this.tokens.refresh, client_id: 'ws-mobile' };
    const reply = await this.world.token(form);
    this.tokens = reply.access_token ? { ...this.tokens, access: reply.access_token } : null;
  }

  async get(path: string): Promise<Reply> {
    const send = (t: Tokens) => this.world.api(path, { authorization: `Bearer ${t.access}` });
    if (!this.tokens) return { status: 401, action: 'sign-in' };
    const first = await send(this.tokens);
    if (first.status !== 401) return first;
    this.running ??= this.refresh().finally(() => { this.running = null; });
    try { await this.running; } catch { return { status: 503, action: 'try-later' }; }
    return this.tokens ? send(this.tokens) : { status: 401, action: 'sign-in' };
  }
}
```

```ts wrong | Every request refreshes for itself
class App {
  constructor(private world: World, public tokens: Tokens | null) {}
  async get(path: string): Promise<Reply> {
    if (!this.tokens) return { status: 401, action: 'sign-in' };
    const first = await this.world.api(path, { authorization: `Bearer ${this.tokens.access}` });
    if (first.status !== 401) return first;
    let reply;
    try { reply = await this.world.token({ grant_type: 'refresh_token', refresh_token: this.tokens.refresh, client_id: 'ws-mobile' }); } catch { return { status: 503, action: 'try-later' }; }
    if (!reply.access_token) { this.tokens = null; return { status: 401, action: 'sign-in' }; }
    this.tokens = { ...this.tokens, access: reply.access_token };
    return this.world.api(path, { authorization: `Bearer ${this.tokens.access}` });
  }
}
```

```ts wrong | Signs the user out whenever the refresh does not work
class App {
  private running: Promise<void> | null = null;
  constructor(private world: World, public tokens: Tokens | null) {}
  async get(path: string): Promise<Reply> {
    if (!this.tokens) return { status: 401, action: 'sign-in' };
    const first = await this.world.api(path, { authorization: `Bearer ${this.tokens.access}` });
    if (first.status !== 401) return first;
    const t = this.tokens;
    this.running ??= this.world.token({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: 'ws-mobile' })
      .then((r) => { this.tokens = r.access_token ? { ...t, access: r.access_token } : null; }, () => { this.tokens = null; }).finally(() => { this.running = null; });
    await this.running;
    if (!this.tokens) return { status: 401, action: 'sign-in' };
    return this.world.api(path, { authorization: `Bearer ${this.tokens.access}` });
  }
}
```

hint: Start with the first three tests: send `tokens.access`, and on `401` refresh and send once more.
hint: To share a refresh, keep its promise in a field. `this.running ??= this.refresh()` starts one only when none is running.
hint: `invalid_grant` is an answer from the identity provider. A thrown error means that there was no answer.
why: The two failures look alike to the user, and mixing them up is a common bug. Treating an outage as `invalid_grant` signs out every phone at once, and when the identity provider comes back, 40,000 people open its login page together.

## code | recent | Keep a refresh from passing as a login
see: refresh-vs-reauth

Acme requires that a workspace export happens within 15 minutes of the user **authenticating**. Write both sides. Times are in seconds.

`refresh(grant, now, scope?)` runs at the identity provider and returns the claims of a new access token: `sub`, `scope`, `iat`, `exp` (300 seconds later) and `auth_time`. Without `scope` the token gets the grant's scope. A requested scope may only narrow it: when it names anything that the grant does not have, throw an error with the message `invalid_scope`.

`mayExport(claims, now)` runs at the API and returns `'ok'`, `'reauthenticate'`, or `'forbidden'` when the token lacks the scope `projects:read`. Exactly 15 minutes is still fine. A token that does not say when the user authenticated is not good enough.

```ts setup
interface Grant { sub: string; scope: string; authTime: number; createdAt: number; lastRefresh: number }
interface Claims { sub: string; scope: string; iat: number; exp: number; auth_time?: number }
const MINUTE = 60;
```

```ts starter
function refresh(grant: Grant, now: number, scope?: string): Claims {
  return { sub: grant.sub, scope: scope ?? grant.scope, iat: now, exp: now + 5 * MINUTE, auth_time: now };
}

function mayExport(claims: Claims, now: number): 'ok' | 'reauthenticate' | 'forbidden' {
  return now - claims.iat <= 15 * MINUTE ? 'ok' : 'reauthenticate';
}
```

```ts tests
const T0 = 1_792_486_320; // Omar signs in
const grant = (): Grant => ({ sub: 'u_88', scope: 'projects:read projects:write', authTime: T0, createdAt: T0, lastRefresh: T0 });
test('ten minutes after signing in, a refreshed token may export', () => {
  assert.equal(mayExport(refresh(grant(), T0 + 9 * MINUTE), T0 + 10 * MINUTE), 'ok');
});
test('hours later the token is seconds old, and that does not help', () => {
  const claims = refresh(grant(), T0 + 4 * 60 * MINUTE);
  assert.equal(claims.iat, T0 + 4 * 60 * MINUTE, 'the token itself is new');
  assert.equal(claims.auth_time, T0, 'nobody typed a password since: auth_time is the time of the original authentication');
  assert.equal(mayExport(claims, claims.iat + 30), 'reauthenticate');
});
test('connecting the app is not authenticating', () => {
  const later = { ...grant(), createdAt: T0 + 40 * MINUTE, lastRefresh: T0 + 40 * MINUTE }; // the app used a browser session from 40 minutes ago
  const claims = refresh(later, T0 + 41 * MINUTE);
  assert.equal(claims.auth_time, T0, 'the grant is a minute old, and the password was typed 41 minutes ago');
  assert.equal(mayExport(claims, T0 + 41 * MINUTE), 'reauthenticate');
});
test('the limit is 15 minutes, counted from the authentication', () => {
  assert.equal(mayExport(refresh(grant(), T0 + 14 * MINUTE), T0 + 15 * MINUTE), 'ok');
  assert.equal(mayExport(refresh(grant(), T0 + 14 * MINUTE), T0 + 15 * MINUTE + 1), 'reauthenticate');
});
test('a token without auth_time cannot show that it is recent', () => {
  const { auth_time, ...claims } = refresh(grant(), T0);
  assert.equal(mayExport(claims, T0 + 1), 'reauthenticate');
});
test('a refresh can narrow the scope and never widen it', () => {
  assert.equal(refresh(grant(), T0, 'projects:read').scope, 'projects:read');
  assert.throws(() => refresh(grant(), T0, 'projects:read members:admin'), /invalid_scope/);
  assert.throws(() => refresh(grant(), T0, 'projects'), /invalid_scope/, 'scopes are whole words, not prefixes');
});
test('a recent login does not replace the scope', () => {
  assert.equal(mayExport(refresh(grant(), T0, 'projects:write'), T0 + 1), 'forbidden');
});
```

```ts solution
function refresh(grant: Grant, now: number, scope?: string): Claims {
  const granted = grant.scope.split(' ');
  const wanted = scope?.split(' ') ?? granted;
  if (!wanted.every((s) => granted.includes(s))) throw new Error('invalid_scope');
  return { sub: grant.sub, scope: wanted.join(' '), iat: now, exp: now + 5 * MINUTE, auth_time: grant.authTime };
}

function mayExport(claims: Claims, now: number): 'ok' | 'reauthenticate' | 'forbidden' {
  if (!claims.scope.split(' ').includes('projects:read')) return 'forbidden';
  if (claims.auth_time === undefined || now - claims.auth_time > 15 * MINUTE) return 'reauthenticate';
  return 'ok';
}
```

```ts wrong | Uses the age of the token as the age of the login
function refresh(grant: Grant, now: number, scope?: string): Claims {
  const granted = grant.scope.split(' ');
  const wanted = scope?.split(' ') ?? granted;
  if (!wanted.every((s) => granted.includes(s))) throw new Error('invalid_scope');
  return { sub: grant.sub, scope: wanted.join(' '), iat: now, exp: now + 5 * MINUTE, auth_time: grant.authTime };
}
function mayExport(claims: Claims, now: number): 'ok' | 'reauthenticate' | 'forbidden' {
  if (!claims.scope.split(' ').includes('projects:read')) return 'forbidden';
  return now - claims.iat <= 15 * MINUTE ? 'ok' : 'reauthenticate';
}
```

```ts wrong | Takes the time the grant was created for the time of the login
function refresh(grant: Grant, now: number, scope?: string): Claims {
  const granted = grant.scope.split(' ');
  const wanted = scope?.split(' ') ?? granted;
  if (!wanted.every((s) => granted.includes(s))) throw new Error('invalid_scope');
  return { sub: grant.sub, scope: wanted.join(' '), iat: now, exp: now + 5 * MINUTE, auth_time: grant.createdAt };
}
function mayExport(claims: Claims, now: number): 'ok' | 'reauthenticate' | 'forbidden' {
  if (!claims.scope.split(' ').includes('projects:read')) return 'forbidden';
  if (claims.auth_time === undefined || now - claims.auth_time > 15 * MINUTE) return 'reauthenticate';
  return 'ok';
}
```

```ts wrong | Lets a missing auth_time through, because NaN is not greater than anything
function refresh(grant: Grant, now: number, scope?: string): Claims {
  const granted = grant.scope.split(' ');
  const wanted = scope?.split(' ') ?? granted;
  if (!wanted.every((s) => granted.includes(s))) throw new Error('invalid_scope');
  return { sub: grant.sub, scope: wanted.join(' '), iat: now, exp: now + 5 * MINUTE, auth_time: grant.authTime };
}
function mayExport(claims: Claims, now: number): 'ok' | 'reauthenticate' | 'forbidden' {
  if (!claims.scope.split(' ').includes('projects:read')) return 'forbidden';
  return now - claims.auth_time! > 15 * MINUTE ? 'reauthenticate' : 'ok';
}
```

hint: The grant remembers when Omar authenticated. The refresh only copies it.
hint: `undefined` in a subtraction gives `NaN`, and every comparison with `NaN` is false. Decide what a missing value means before you compare.
why: On the afternoon of the theft the phone held tokens that were never more than 15 minutes old, all of them from a login that Omar had made that morning. With this check the thief could have read the task lists, and would have been asked for Omar's password before exporting anything.
