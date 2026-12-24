---
title: Answer Nina's question in code
minutes: 35
goal: Build the session check that ends access on the next request, bound the delay of the signed-token design, and write down when each of the two is the right choice.
---
Nina asks one question about every login design: "Support disables an account at 14:02. At what time does that person stop reading customer data?" The answer depends on where the logged-in state lives and on whether each request looks at it.

You will build option A from ADR-001, then give option B the lookup it was meant to avoid, and see what that lookup costs. The last task turns the "when this decision would differ" part of the ADR into a function.

## code | session | End access on the next request
see: adr-decision

Write the two functions behind option A.

`principalOf(db, sid)` returns the user's id, or `null`. It returns an id only when the session exists, the session is not revoked, and the account is `active`.

`disableAccount(db, userId)` is what the support console calls at 14:02. It sets the account to `disabled` and revokes every session of that user, and nobody else's.

```ts setup
interface Session { userId: string; revoked: boolean }
interface User { status: 'active' | 'disabled' }
interface Db { sessions: Map<string, Session>; users: Map<string, User> }
```

```ts starter
function principalOf(db: Db, sid: string): string | null {
  return db.sessions.get(sid)?.userId ?? null;
}

function disableAccount(db: Db, userId: string): void {
  // The account status, and then the sessions.
}
```

```ts tests
const world = (): Db => ({
  users: new Map([['u_42', { status: 'active' as const }], ['u_7', { status: 'active' as const }]]),
  sessions: new Map([
    ['S2', { userId: 'u_42', revoked: false }],
    ['S3', { userId: 'u_42', revoked: false }],
    ['S9', { userId: 'u_7', revoked: false }],
  ]),
});
test('a live session of an active account names its user', () => {
  const db = world();
  assert.equal(principalOf(db, 'S2'), 'u_42');
  assert.equal(principalOf(db, 'never-issued'), null);
});
test('at 14:03 the thief with either of Dana\'s sessions is refused', () => {
  const db = world();
  disableAccount(db, 'u_42');
  assert.equal(principalOf(db, 'S2'), null, 'the stolen laptop');
  assert.equal(principalOf(db, 'S3'), null, 'her other device');
  assert.equal(principalOf(db, 'S9'), 'u_7', 'Priya was not disabled');
});
test('the account status counts even if nobody revoked the session', () => {
  const db = world();
  db.users.get('u_42')!.status = 'disabled'; // a script changed only this column
  assert.equal(principalOf(db, 'S2'), null, 'a live session of a disabled account');
});
test('enabling the account again does not bring the stolen session back', () => {
  const db = world();
  disableAccount(db, 'u_42');
  db.users.get('u_42')!.status = 'active'; // Dana calls support, and gets her account back
  assert.equal(principalOf(db, 'S2'), null, 'the thief still holds S2');
});
test('disabling sets the account status too', () => {
  const db = world();
  disableAccount(db, 'u_42');
  assert.equal(db.users.get('u_42')!.status, 'disabled', 'or she could simply sign in again');
  assert.equal(db.users.get('u_7')!.status, 'active');
});
```

```ts solution
function principalOf(db: Db, sid: string): string | null {
  const session = db.sessions.get(sid);
  if (!session || session.revoked) return null;
  return db.users.get(session.userId)?.status === 'active' ? session.userId : null;
}

function disableAccount(db: Db, userId: string): void {
  const user = db.users.get(userId);
  if (user) user.status = 'disabled';
  for (const session of db.sessions.values()) if (session.userId === userId) session.revoked = true;
}
```

```ts wrong | Changes the account status only, so the stolen session wakes up again later
function principalOf(db: Db, sid: string): string | null {
  const session = db.sessions.get(sid);
  if (!session || session.revoked) return null;
  return db.users.get(session.userId)?.status === 'active' ? session.userId : null;
}
function disableAccount(db: Db, userId: string): void {
  db.users.get(userId)!.status = 'disabled';
}
```

```ts wrong | Trusts the session row and never looks at the account
function principalOf(db: Db, sid: string): string | null {
  const session = db.sessions.get(sid);
  return session && !session.revoked ? session.userId : null;
}
function disableAccount(db: Db, userId: string): void {
  db.users.get(userId)!.status = 'disabled';
  for (const session of db.sessions.values()) if (session.userId === userId) session.revoked = true;
}
```

hint: `principalOf` has three ways to say no: no row, a revoked row, an account that is not active.
hint: Dana may be logged in on several devices, so loop over `db.sessions.values()`.
why: Two facts are checked because they fail separately. The status stops a disabled account whatever happened to its sessions, and the revoked rows keep an old session dead after the account is enabled again. Both are rows the server can change, which is why the answer to Nina is "on the next request".

## code | cache | Give the signed token a lookup again
see: fair

Now option B. The signature says "user 42 until 21:00" and no server state is read, so a disabled account keeps working. The usual repair is to read the account status, and to remember the answer for a short time so that not every request pays for it.

Write the class `StatusCache`. `isActive(userId, now)` returns whether the account is active. It calls `read(userId)` when it has no answer for that user, or when its answer was read `maxAgeMs` ago or longer. Otherwise it reuses the answer it has. `now` is in milliseconds.

```ts setup
type Status = 'active' | 'disabled';
const SECOND = 1000;
```

```ts starter
class StatusCache {
  constructor(private read: (userId: string) => Status, private maxAgeMs: number) {}

  isActive(userId: string, now: number): boolean {
    return true; // option B as it was first drawn: nobody asks
  }
}
```

```ts tests
function setUp(maxAgeMs: number) {
  const users: Record<string, Status> = { u_42: 'active', u_7: 'active' };
  let reads = 0;
  const cache = new StatusCache((id) => { reads += 1; return users[id]; }, maxAgeMs);
  return { users, cache, reads: () => reads };
}
test('ten requests within the window cost one read', () => {
  const w = setUp(10 * SECOND);
  for (let i = 0; i < 10; i += 1) assert.equal(w.cache.isActive('u_42', i * 900), true);
  assert.equal(w.reads(), 1, 'reads of the users table');
});
test('an answer that is exactly maxAge old is read again', () => {
  const w = setUp(10 * SECOND);
  w.cache.isActive('u_42', 0);
  w.cache.isActive('u_42', 10 * SECOND);
  assert.equal(w.reads(), 2, 'reads of the users table');
});
test('a thief who clicks every second is out within maxAge', () => {
  const w = setUp(10 * SECOND);
  let end = -1;
  for (let t = 0; t <= 300 && end < 0; t += 1) {
    if (t === 125) w.users.u_42 = 'disabled';
    if (!w.cache.isActive('u_42', t * SECOND)) end = t;
  }
  assert.ok(end >= 0, 'the disabled account was still let in 175 seconds later');
  assert.ok(end - 125 <= 10, `access ended ${end - 125} seconds after support acted, and the limit is 10`);
});
test('one user\'s answer is never used for another', () => {
  const w = setUp(10 * SECOND);
  w.users.u_42 = 'disabled';
  assert.equal(w.cache.isActive('u_7', 0), true);
  assert.equal(w.cache.isActive('u_42', 1), false);
  assert.equal(w.cache.isActive('u_7', 2), true);
});
```

```ts solution
class StatusCache {
  private known = new Map<string, { status: Status; readAt: number }>();
  constructor(private read: (userId: string) => Status, private maxAgeMs: number) {}

  isActive(userId: string, now: number): boolean {
    let entry = this.known.get(userId);
    if (!entry || now - entry.readAt >= this.maxAgeMs) {
      entry = { status: this.read(userId), readAt: now };
      this.known.set(userId, entry);
    }
    return entry.status === 'active';
  }
}
```

```ts wrong | Restarts the clock on every hit, so a busy thief is never checked again
class StatusCache {
  private known = new Map<string, { status: Status; readAt: number }>();
  constructor(private read: (userId: string) => Status, private maxAgeMs: number) {}
  isActive(userId: string, now: number): boolean {
    let entry = this.known.get(userId);
    if (!entry || now - entry.readAt >= this.maxAgeMs) entry = { status: this.read(userId), readAt: now };
    entry.readAt = now;
    this.known.set(userId, entry);
    return entry.status === 'active';
  }
}
```

```ts wrong | Keeps the first answer until the server restarts
class StatusCache {
  private known = new Map<string, Status>();
  constructor(private read: (userId: string) => Status, private maxAgeMs: number) {}
  isActive(userId: string, now: number): boolean {
    if (!this.known.has(userId)) this.known.set(userId, this.read(userId));
    return this.known.get(userId) === 'active';
  }
}
```

hint: Keep a `Map` from user id to the status and the time it was read.
hint: The age counts from the read, not from the last time somebody used the answer.
why: The delay is now a number you chose instead of the token's lifetime. But look at what you built: server state, read for the sake of one bit, and a cache that every server keeps for itself. That is most of a sessions table, plus signing keys.

## number | cache-cost | Work out what the cache saved
see: adr-after

WorkSphere has two app servers. 3,000 people are active, each person sends one request every 5 seconds, and each person's requests go to the two servers in turn. Every server has its own `StatusCache`, and an answer that has reached its maximum age is read again.

field: Status reads per second if every request reads || 600 || 1% || reads/s
field: Status reads per second with a maximum age of 10 seconds || 600 || 1% || reads/s
field: Status reads per second with a maximum age of 60 seconds || 100 || 1% || reads/s
field: Longest time a disabled person can still get in, at 60 seconds || 60 || 1% || seconds

hint: One server sees a given person once every 10 seconds, because the other server takes every second request.
hint: With the cache, count reads per person per server: one for each period of the maximum age.
why: At 10 seconds the cache does nothing at all: every answer has just expired when the same server needs it again. It starts to pay at an age that misses Nina's target of "within seconds, not hours" by a wide margin. An indexed read costs well under a millisecond, so 600 of them a second is the cheaper side of this trade.

## code | decide | Turn the ADR into a function
see: adr-after

The ADR says when the decision would differ. Write `choose(needs)`, which returns a `Design`, or `null` when no design meets the needs.

- Prefer the session whenever it meets the needs, because it has the fewest moving parts.
- Otherwise return a token with a lifetime that meets both limits.
- If the limits contradict each other, return `null`: the team has to change a requirement, not the code.

`measure` is given. A token with lifetime `ttlSeconds` is renewed when it expires, and each renewal reads the account status. Each person sends one request every 10 seconds.

```ts setup
interface Needs { maxDelaySeconds: number; maxAddedMs: number; dbMs: number }
type Design = { kind: 'session' } | { kind: 'token'; ttlSeconds: number };
const SIGNATURE_MS = 0.1;
const SECONDS_BETWEEN_REQUESTS = 10;
// delaySeconds: how long a disabled account can keep working, at worst.
// addedMs: average time the login check adds to a request.
function measure(design: Design, needs: Needs): { delaySeconds: number; addedMs: number } {
  if (design.kind === 'session') return { delaySeconds: 0, addedMs: needs.dbMs };
  const shareRenewed = Math.min(1, SECONDS_BETWEEN_REQUESTS / design.ttlSeconds);
  return { delaySeconds: design.ttlSeconds, addedMs: SIGNATURE_MS + shareRenewed * needs.dbMs };
}
```

```ts starter
function choose(needs: Needs): Design | null {
  // "JWTs scale better": twelve hours, no questions asked.
  return { kind: 'token', ttlSeconds: 12 * 3600 };
}
```

```ts tests
function mustMeet(needs: Needs, name: string): Design {
  const design = choose(needs);
  assert.ok(design, `${name}: a design exists that meets these needs, and you returned null`);
  const got = measure(design!, needs);
  assert.ok(got.delaySeconds <= needs.maxDelaySeconds, `${name}: a disabled account works for ${got.delaySeconds} s, and the limit is ${needs.maxDelaySeconds} s`);
  assert.ok(got.addedMs <= needs.maxAddedMs, `${name}: the check adds ${got.addedMs.toFixed(2)} ms, and the limit is ${needs.maxAddedMs} ms`);
  return design!;
}
test('launch: one region, disable within seconds', () => {
  const design = mustMeet({ maxDelaySeconds: 5, maxAddedMs: 5, dbMs: 0.5 }, 'launch');
  assert.equal(design.kind, 'session', 'the design with the fewest moving parts');
});
test('the session is preferred even when a slow disable would be accepted', () => {
  const design = mustMeet({ maxDelaySeconds: 3600, maxAddedMs: 5, dbMs: 0.5 }, 'relaxed launch');
  assert.equal(design.kind, 'session', 'a token also fits here, and it buys nothing');
});
test('many regions, the database 80 ms away, five minutes of delay accepted', () => {
  assert.equal(mustMeet({ maxDelaySeconds: 300, maxAddedMs: 5, dbMs: 80 }, 'many regions').kind, 'token');
});
test('the lifetime follows the needs', () => {
  mustMeet({ maxDelaySeconds: 120, maxAddedMs: 5, dbMs: 40 }, 'two minutes');
  mustMeet({ maxDelaySeconds: 900, maxAddedMs: 1, dbMs: 80 }, 'fifteen minutes');
});
test('a far database and a five-second limit contradict each other', () => {
  assert.equal(choose({ maxDelaySeconds: 5, maxAddedMs: 5, dbMs: 80 }), null, 'no design does both');
});
```

```ts solution
function choose(needs: Needs): Design | null {
  const candidates: Design[] = [{ kind: 'session' }, { kind: 'token', ttlSeconds: needs.maxDelaySeconds }];
  for (const design of candidates) {
    const got = measure(design, needs);
    if (got.delaySeconds <= needs.maxDelaySeconds && got.addedMs <= needs.maxAddedMs) return design;
  }
  return null;
}
```

```ts wrong | Uses five-minute tokens for everything, because that is the usual advice
function choose(needs: Needs): Design | null {
  if (needs.dbMs <= needs.maxAddedMs) return { kind: 'session' };
  return { kind: 'token', ttlSeconds: 300 };
}
```

```ts wrong | Shortens the token to the limit and never checks what the renewals cost
function choose(needs: Needs): Design | null {
  if (needs.dbMs <= needs.maxAddedMs) return { kind: 'session' };
  return { kind: 'token', ttlSeconds: needs.maxDelaySeconds };
}
```

hint: Try the session first. If `measure` says it fits, you are done.
hint: The longest lifetime you may use is `maxDelaySeconds`, and the longest is also the cheapest, because fewer requests pay for a renewal.
hint: If that token is still too slow, no shorter one will help.
why: A token that lives as long as the time between two requests is renewed on every request, so it costs a database read plus a signature. Short lifetimes bring the lookup back in the same way a status check does. Tokens win where the reader is far from the data and somebody has agreed, in writing, to the delay.
