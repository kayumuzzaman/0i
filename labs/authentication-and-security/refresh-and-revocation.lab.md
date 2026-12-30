---
title: Make a stolen refresh token betray itself
minutes: 55
goal: Build rotation with reuse detection, make it survive two requests at once and a lost response, put a revocation list in front of the risky routes, and pick settings that keep a promise you can write down.
---
Until now the identity provider handed back the same refresh token for 30 days. You will replace that with a family of tokens in which every token works once. Then you deal with the part that breaks real deployments, which is a good client on a bad network, and with the access tokens that no rotation can reach.

Times are in seconds. The access token that comes with every refresh is left out where it does not matter.

## code | rotate | Rotate, and notice the second user
see: reuse

Write `refresh(db, token, now)`. It returns the new refresh token, or `null` for `invalid_grant`. Follow this order:

1. An unknown token gives `null`.
2. A revoked family, or a user in `db.disabled`, gives `null`.
3. A family that was created more than 90 days ago, or a token that was issued more than 30 days ago, gives `null`.
4. A token that was used before is evidence of theft: revoke its family, add `reuse <family>` to `db.audit`, and return `null`.
5. Otherwise mark the token as used at `now`, call `db.issue(family, now)` for its successor, and return that one.

```ts setup
const DAY = 86_400;
interface Rec { token: string; family: string; issuedAt: number; usedAt: number | null }
interface Family { sub: string; createdAt: number; revoked: boolean }
class Db {
  tokens = new Map<string, Rec>(); // a real store keeps a hash of the token, never the token
  families = new Map<string, Family>();
  disabled = new Set<string>();
  audit: string[] = [];
  issue(family: string, now: number): string {
    const token = `${family}-rt${this.tokens.size + 1}`;
    this.tokens.set(token, { token, family, issuedAt: now, usedAt: null });
    return token;
  }
  login(family: string, sub: string, now: number): string {
    this.families.set(family, { sub, createdAt: now, revoked: false });
    return this.issue(family, now);
  }
}
```

```ts starter
function refresh(db: Db, token: string, now: number): string | null {
  const rec = db.tokens.get(token);
  if (!rec || now - rec.issuedAt > 30 * DAY) return null;
  return token; // Stage 3: the same token, again and again
}
```

```ts tests
test('each refresh gives a new token, and the chain goes on', () => {
  const db = new Db();
  const rt1 = db.login('F', 'u_88', 0);
  const rt2 = refresh(db, rt1, 300);
  assert.ok(rt2 && rt2 !== rt1, 'the answer must be a new token');
  const rt3 = refresh(db, rt2!, 600);
  assert.ok(rt3 && rt3 !== rt2);
  assert.deepEqual(db.audit, [], 'nothing suspicious happened');
});
test('Eve replays a copy after the app has refreshed', () => {
  const db = new Db();
  const rt1 = db.login('F', 'u_88', 0);
  const rt2 = refresh(db, rt1, 300)!;
  assert.equal(refresh(db, rt1, 600), null, 'the copy of a used token');
  assert.deepEqual(db.audit, ['reuse F']);
  assert.equal(refresh(db, rt2, 610), null, 'the app is signed out too: nobody can tell which of the two is the thief');
});
test('Eve goes first, and the app exposes her', () => {
  const db = new Db();
  const rt1 = db.login('F', 'u_88', 0);
  const eves = refresh(db, rt1, 200)!;
  assert.equal(refresh(db, rt1, 300), null, 'now the app is the second user');
  assert.equal(refresh(db, eves, 500), null, 'Eve\'s newer token must be dead as well');
});
test('other devices of the same person stay signed in', () => {
  const db = new Db();
  const phone = db.login('F', 'u_88', 0);
  const tablet = db.login('G', 'u_88', 0);
  refresh(db, phone, 300);
  refresh(db, phone, 600);
  assert.ok(refresh(db, tablet, 700), 'family G was never reused');
});
test('disabling a person stops every refresh', () => {
  const db = new Db();
  const rt1 = db.login('F', 'u_88', 0);
  db.disabled.add('u_88');
  assert.equal(refresh(db, rt1, 300), null, 'the line that was missing in the Omar incident');
});
test('30 days without use, or 90 days in total', () => {
  const db = new Db();
  assert.ok(refresh(db, db.login('A', 'u_42', 0), 30 * DAY), 'exactly 30 days');
  assert.equal(refresh(db, db.login('B', 'u_42', 0), 30 * DAY + 1), null, 'idle for too long');
  let rt: string | null = db.login('C', 'u_42', 0);
  for (let d = 20; d <= 80; d += 20) rt = refresh(db, rt!, d * DAY);
  assert.ok(rt, 'used every 20 days, it is alive on day 80');
  assert.equal(refresh(db, rt!, 91 * DAY), null, 'the absolute limit counts from the login, whatever happened since');
});
```

```ts solution
function refresh(db: Db, token: string, now: number): string | null {
  const rec = db.tokens.get(token);
  if (!rec) return null;
  const family = db.families.get(rec.family)!;
  if (family.revoked || db.disabled.has(family.sub)) return null;
  if (now - family.createdAt > 90 * DAY || now - rec.issuedAt > 30 * DAY) return null;
  if (rec.usedAt !== null) {
    family.revoked = true;
    db.audit.push(`reuse ${rec.family}`);
    return null;
  }
  rec.usedAt = now;
  return db.issue(rec.family, now);
}
```

```ts wrong | Refuses the used token and leaves the rest of the family alive
function refresh(db: Db, token: string, now: number): string | null {
  const rec = db.tokens.get(token);
  if (!rec) return null;
  const family = db.families.get(rec.family)!;
  if (family.revoked || db.disabled.has(family.sub)) return null;
  if (now - family.createdAt > 90 * DAY || now - rec.issuedAt > 30 * DAY) return null;
  if (rec.usedAt !== null) { db.audit.push(`reuse ${rec.family}`); return null; }
  rec.usedAt = now;
  return db.issue(rec.family, now);
}
```

```ts wrong | Restarts the 90 days with every refresh
function refresh(db: Db, token: string, now: number): string | null {
  const rec = db.tokens.get(token);
  if (!rec) return null;
  const family = db.families.get(rec.family)!;
  if (family.revoked || db.disabled.has(family.sub)) return null;
  if (now - family.createdAt > 90 * DAY || now - rec.issuedAt > 30 * DAY) return null;
  if (rec.usedAt !== null) { family.revoked = true; db.audit.push(`reuse ${rec.family}`); return null; }
  rec.usedAt = now;
  family.createdAt = now;
  return db.issue(rec.family, now);
}
```

hint: Look the record up, then its family. Four of the five rules end in `return null`, and only one of those also changes something.
hint: `usedAt` is `null` until the token is exchanged. A login at time 0 is allowed, so compare with `null` and do not test for a true value.
why: Look at the third test again. Eve won the race, held the newest token, and lost it the moment the real app came back. But play the stolen phone through this code and nothing happens at all: one device, one copy, a healthy family. That case needs the line about `db.disabled`.

## code | grace | Forgive the network, not the thief
see: rotation

The strict version went live and support is unhappy: people are signed out on trains, and whenever two parts of the app refresh at once. Repair it. The store is now asynchronous, as a real one is.

- For 20 seconds after a token was exchanged, presenting it again returns **the same successor** it already produced, **once**. At exactly 20 seconds that still works. A third presentation, or any presentation later than that, is a reuse, as before.
- The window starts at the first exchange. Using it does not extend it.
- Two requests that arrive together must not create two successors. `db.tx(work)` runs one piece of work at a time and returns its result, like a transaction with a row lock.

```ts setup
interface Rec { token: string; family: string; usedAt: number | null; child: string | null }
class Db {
  tokens = new Map<string, Rec>();
  revoked = new Set<string>(); // family ids
  private issued = 0;
  private queue: Promise<unknown> = Promise.resolve();
  // Reading and writing take a moment, and other requests run in between.
  async find(token: string): Promise<Rec | null> { await null; const r = this.tokens.get(token); return r ? { ...r } : null; }
  async save(rec: Rec): Promise<void> { await null; this.tokens.set(rec.token, { ...rec }); }
  async issue(family: string): Promise<string> {
    const token = `${family}-rt${(this.issued += 1)}`;
    await this.save({ token, family, usedAt: null, child: null });
    return token;
  }
  tx<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => {});
    return result;
  }
}
const GRACE = 20;
```

```ts starter
async function refresh(db: Db, token: string, now: number): Promise<string | null> {
  const rec = await db.find(token);
  if (!rec || db.revoked.has(rec.family)) return null;
  if (rec.usedAt !== null) {
    db.revoked.add(rec.family);
    return null;
  }
  const child = await db.issue(rec.family);
  await db.save({ ...rec, usedAt: now, child });
  return child;
}
```

```ts tests
async function start() { const db = new Db(); return { db, rt1: await db.issue('F') }; }
const unused = (db: Db) => [...db.tokens.values()].filter((r) => r.usedAt === null).length;
test('ordinary rotation still works', async () => {
  const { db, rt1 } = await start();
  const rt2 = await refresh(db, rt1, 300);
  assert.ok(rt2 && rt2 !== rt1);
  assert.ok(await refresh(db, rt2!, 600));
});
test('the answer was lost in a tunnel, and the app asks again after 4 seconds', async () => {
  const { db, rt1 } = await start();
  const lost = await refresh(db, rt1, 300);
  assert.equal(await refresh(db, rt1, 304), lost, 'the same successor as in the lost answer');
  assert.ok(await refresh(db, lost!, 600), 'and it works five minutes later');
});
test('two requests at the same moment get one successor', async () => {
  const { db, rt1 } = await start();
  const [a, b] = await Promise.all([refresh(db, rt1, 300), refresh(db, rt1, 300)]);
  assert.ok(a, 'the first request must succeed');
  assert.equal(b, a, 'both callers must end up with the same token');
  assert.equal(unused(db), 1, 'unused tokens in the family; two would be a fork, and a fork hides a thief');
});
test('after 20 seconds it is a reuse', async () => {
  const one = await start();
  const rt2 = await refresh(one.db, one.rt1, 300);
  assert.equal(await refresh(one.db, one.rt1, 320), rt2, 'exactly 20 seconds later');
  assert.equal(await refresh(one.db, one.rt1, 325), null, '25 seconds later');
  assert.equal(await refresh(one.db, rt2!, 330), null, 'the family must be revoked');
});
test('asking again and again does not keep the window open', async () => {
  const { db, rt1 } = await start();
  await refresh(db, rt1, 300);
  await refresh(db, rt1, 315);
  assert.equal(await refresh(db, rt1, 330), null, '30 seconds after the first exchange');
});
test('the window answers once: a third request is a reuse', async () => {
  const { db, rt1 } = await start();
  const rt2 = await refresh(db, rt1, 300);
  assert.equal(await refresh(db, rt1, 304), rt2, 'the retry after a lost answer');
  assert.equal(await refresh(db, rt1, 308), null, 'a client_id is a string anyone can send: a second replay is not a retry');
  assert.equal(await refresh(db, rt2!, 310), null, 'the family must be revoked');
});
test('a thief inside the window shares the token, and is caught a little later', async () => {
  const { db, rt1 } = await start();
  const app = await refresh(db, rt1, 300);
  const eve = await refresh(db, rt1, 310);
  assert.equal(eve, app, 'this is the price of the window');
  const next = await refresh(db, app!, 600);
  assert.equal(await refresh(db, eve!, 700), null, 'Eve presents a token that the app has used up');
  assert.equal(await refresh(db, next!, 900), null, 'and the family is gone');
});
```

```ts solution
async function refresh(db: Db, token: string, now: number): Promise<string | null> {
  return db.tx(async () => {
    const rec = await db.find(token);
    if (!rec || db.revoked.has(rec.family)) return null;
    if (rec.usedAt !== null) {
      if (now - rec.usedAt <= GRACE && rec.child !== null) {
        await db.save({ ...rec, child: null }); // the window answers once
        return rec.child;
      }
      db.revoked.add(rec.family);
      return null;
    }
    const child = await db.issue(rec.family);
    await db.save({ ...rec, usedAt: now, child });
    return child;
  });
}
```

```ts wrong | Replays the successor to anyone, any number of times, inside the window
async function refresh(db: Db, token: string, now: number): Promise<string | null> {
  return db.tx(async () => {
    const rec = await db.find(token);
    if (!rec || db.revoked.has(rec.family)) return null;
    if (rec.usedAt !== null) {
      if (now - rec.usedAt <= GRACE) return rec.child;
      db.revoked.add(rec.family);
      return null;
    }
    const child = await db.issue(rec.family);
    await db.save({ ...rec, usedAt: now, child });
    return child;
  });
}
```

```ts wrong | Adds the window but no lock, so two requests fork the family
async function refresh(db: Db, token: string, now: number): Promise<string | null> {
  const rec = await db.find(token);
  if (!rec || db.revoked.has(rec.family)) return null;
  if (rec.usedAt !== null) {
    if (now - rec.usedAt <= GRACE) return rec.child;
    db.revoked.add(rec.family);
    return null;
  }
  const child = await db.issue(rec.family);
  await db.save({ ...rec, usedAt: now, child });
  return child;
}
```

```ts wrong | Issues another successor inside the window
async function refresh(db: Db, token: string, now: number): Promise<string | null> {
  return db.tx(async () => {
    const rec = await db.find(token);
    if (!rec || db.revoked.has(rec.family)) return null;
    if (rec.usedAt !== null && now - rec.usedAt > GRACE) { db.revoked.add(rec.family); return null; }
    const child = await db.issue(rec.family);
    await db.save({ ...rec, usedAt: rec.usedAt ?? now, child });
    return child;
  });
}
```

```ts wrong | Starts the window again on every retry
async function refresh(db: Db, token: string, now: number): Promise<string | null> {
  return db.tx(async () => {
    const rec = await db.find(token);
    if (!rec || db.revoked.has(rec.family)) return null;
    if (rec.usedAt !== null) {
      if (now - rec.usedAt <= GRACE) { await db.save({ ...rec, usedAt: now }); return rec.child; }
      db.revoked.add(rec.family);
      return null;
    }
    const child = await db.issue(rec.family);
    await db.save({ ...rec, usedAt: now, child });
    return child;
  });
}
```

hint: The record already has a place for the successor: `child`. Inside the window, return it, and clear it so that it is returned only once.
hint: Put everything from the first read to the last write into one `db.tx(async () => { … })`.
why: The window is a hole that you opened on purpose, and its size is a decision: 20 seconds and one replay pay for a tunnel, and Eve gets the same 20 seconds and the same one replay, if she is first. The lock is not a trade at all. Without it the family splits into two healthy-looking branches, and from then on no reuse is ever noticed.

## code | gate | Check the list where minutes are too long
see: propagation

Rotation ends the refreshes. The access token that was issued at 14:01 is still good until 14:06, and exports cannot wait that long. Write the class `Gate` for the API. `load()` returns the revoked subjects, as a map from `sub` to the time of the revocation, and it can fail.

`check(token, highRisk, now)` returns a status:

- An ordinary route returns `200` and never touches the list.
- A high-risk route uses the copy in memory while it is less than 60 seconds old. Otherwise it loads a new one.
- `load()` returns the list and `heartbeat`, the time of the provider's last message. The provider sends one every 30 seconds, also when nobody was revoked. **The age of a copy counts from that heartbeat**, not from the moment you read the database.
- When loading fails, go on with the old copy. Whether loading worked or not, return `503` when the copy you have is more than 330 seconds old, or when you have none.
- Return `401` when the subject is listed and the token was issued in the second of the revocation or before it. A token that was issued later is fine.

```ts setup
interface Token { sub: string; iat: number }
type Revoked = Map<string, number>;
interface Feed { revoked: Revoked; heartbeat: number }
const AT = (clock: string) => { const [h, m, s = 0] = clock.split(':').map(Number); return h * 3600 + m * 60 + s; };
```

```ts starter
class Gate {
  constructor(private load: () => Promise<Feed>) {}

  async check(token: Token, highRisk: boolean, now: number): Promise<200 | 401 | 503> {
    const { revoked } = await this.load().catch(() => ({ revoked: new Map() as Revoked })); // no list, no problem?
    return revoked.has(token.sub) ? 401 : 200;
  }
}
```

```ts tests
function world() {
  const w = { list: new Map() as Revoked, down: false, silent: false, heartbeat: 0, loads: 0 };
  const gate = new Gate(async () => { w.loads += 1; if (w.down) throw new Error('database unreachable'); return { revoked: new Map(w.list), heartbeat: w.heartbeat }; });
  const check = (token: Token, highRisk: boolean, now: number) => { if (!w.silent) w.heartbeat = now; return gate.check(token, highRisk, now); };
  return { w, check };
}
const omars: Token = { sub: 'u_88', iat: AT('14:01') };
test('the export stops within 60 seconds of the disablement', async () => {
  const { w, check } = world();
  assert.equal(await check(omars, true, AT('14:01:30')), 200, 'before anything happened');
  w.list.set('u_88', AT('14:02'));
  assert.equal(await check(omars, true, AT('14:02:30')), 401, 'the copy in memory is 60 seconds old, so it must be loaded again');
});
test('one load a minute, however busy the route is', async () => {
  const { w, check } = world();
  for (let s = 0; s < 120; s += 1) await check({ sub: 'u_42', iat: AT('14:00') }, true, AT('14:02') + s);
  assert.equal(w.loads, 2, 'loads in two minutes');
});
test('ordinary routes do not depend on the list', async () => {
  const { w, check } = world();
  w.list.set('u_88', AT('14:02'));
  w.down = true;
  assert.equal(await check(omars, false, AT('14:03')), 200, 'ordinary reads wait for the token to expire, by decision');
  assert.equal(w.loads, 0, 'loads for an ordinary route');
});
test('Omar is enabled again and signs in: his new token works', async () => {
  const { w, check } = world();
  w.list.set('u_88', AT('14:02'));
  assert.equal(await check({ sub: 'u_88', iat: AT('14:04') }, true, AT('14:04:10')), 200, 'issued after the revocation');
  assert.equal(await check({ sub: 'u_88', iat: AT('14:02') }, true, AT('14:04:10')), 401, 'issued in the same second: treat it as older');
});
test('the database is away for a while: the last good copy still counts', async () => {
  const { w, check } = world();
  w.list.set('u_88', AT('14:02'));
  await check(omars, true, AT('14:02:10'));
  w.down = true;
  assert.equal(await check(omars, true, AT('14:04')), 401, 'the old copy already names him');
  assert.equal(await check({ sub: 'u_42', iat: AT('14:00') }, true, AT('14:04')), 200, 'and everybody else can work');
  assert.equal(await check({ sub: 'u_42', iat: AT('14:07') }, true, AT('14:02:10') + 330), 200, 'a copy of exactly 330 seconds');
  assert.equal(await check({ sub: 'u_42', iat: AT('14:07') }, true, AT('14:02:10') + 331), 503, 'older than any token it could protect against: refuse');
});
test('an API instance that never had a list does not guess', async () => {
  const { w, check } = world();
  w.down = true;
  assert.equal(await check(omars, true, AT('14:03')), 503);
});
test('the provider goes silent while our own database still answers', async () => {
  const { w, check } = world();
  const danas: Token = { sub: 'u_42', iat: AT('14:07') };
  assert.equal(await check(danas, true, AT('14:02')), 200);
  w.silent = true; // no heartbeat after 14:02: whoever was revoked since then is not in our table
  assert.equal(await check(danas, true, AT('14:07:30')), 200, 'the last heartbeat is exactly 330 seconds old');
  assert.equal(await check(danas, true, AT('14:07:31')), 503, 'reading our own table again does not make its content newer');
});
```

```ts solution
class Gate {
  private feed: Feed = { revoked: new Map(), heartbeat: -Infinity };
  private loadedAt = -Infinity;

  constructor(private load: () => Promise<Feed>) {}

  async check(token: Token, highRisk: boolean, now: number): Promise<200 | 401 | 503> {
    if (!highRisk) return 200;
    if (now - this.loadedAt >= 60) {
      try {
        this.feed = await this.load();
        this.loadedAt = now;
      } catch { /* keep the last copy; its age is checked below */ }
    }
    if (now - this.feed.heartbeat > 330) return 503;
    const at = this.feed.revoked.get(token.sub);
    return at !== undefined && token.iat <= at ? 401 : 200;
  }
}
```

```ts wrong | Measures the age from its own read of the database
class Gate {
  private revoked: Revoked = new Map();
  private loadedAt = -Infinity;
  constructor(private load: () => Promise<Feed>) {}
  async check(token: Token, highRisk: boolean, now: number): Promise<200 | 401 | 503> {
    if (!highRisk) return 200;
    if (now - this.loadedAt >= 60) {
      try { this.revoked = (await this.load()).revoked; this.loadedAt = now; } catch { if (now - this.loadedAt > 330) return 503; }
    }
    const at = this.revoked.get(token.sub);
    return at !== undefined && token.iat <= at ? 401 : 200;
  }
}
```

```ts wrong | Treats a list that cannot be loaded as an empty one
class Gate {
  private feed: Feed = { revoked: new Map(), heartbeat: -Infinity };
  private loadedAt = -Infinity;
  constructor(private load: () => Promise<Feed>) {}
  async check(token: Token, highRisk: boolean, now: number): Promise<200 | 401 | 503> {
    if (!highRisk) return 200;
    if (now - this.loadedAt >= 60) { this.feed = await this.load().catch(() => ({ revoked: new Map() as Revoked, heartbeat: now })); this.loadedAt = now; }
    if (now - this.feed.heartbeat > 330) return 503;
    const at = this.feed.revoked.get(token.sub);
    return at !== undefined && token.iat <= at ? 401 : 200;
  }
}
```

```ts wrong | Refuses a listed person even with a token from after the revocation
class Gate {
  private feed: Feed = { revoked: new Map(), heartbeat: -Infinity };
  private loadedAt = -Infinity;
  constructor(private load: () => Promise<Feed>) {}
  async check(token: Token, highRisk: boolean, now: number): Promise<200 | 401 | 503> {
    if (!highRisk) return 200;
    if (now - this.loadedAt >= 60) {
      try { this.feed = await this.load(); this.loadedAt = now; } catch { /* keep the last copy */ }
    }
    if (now - this.feed.heartbeat > 330) return 503;
    return this.feed.revoked.has(token.sub) ? 401 : 200;
  }
}
```

hint: Keep two things: the last good copy with its heartbeat, and the time you loaded it. The second one only decides when to load again.
hint: `-Infinity` as the first heartbeat makes "never loaded" the same case as "much too old".
why: 330 seconds is not a round number by accident. It is one token lifetime plus the clock tolerance. Up to that age, a stale list protects at least as well as doing nothing, and after it the route can no longer say anything about anyone.

## text | settings | Choose settings for a promise
see: compare

A larger customer brings 60,000 active devices and its own list of demands. Set the four values so that all of them hold. The tests compute the consequences with the chapter's formulas and the usual 30 seconds of clock tolerance.

- After a disablement, high-risk routes stop within 2 minutes, and everything else within 10 minutes.
- A disabled admin can never change payment details.
- When the identity provider is down, ordinary reads go on for at least 8 minutes. When the revocation list cannot be loaded, ordinary reads do not notice.
- The identity provider can serve 120 calls a second, refreshes and introspection together. The API gets 3,000 requests a second. Billing gets 5 of them, and 100 are high-risk.

`listOn` and `introspectOn` are lists that may contain `"ordinary"`, `"high-risk"` and `"billing"`.

```ts setup
type Route = 'ordinary' | 'high-risk' | 'billing';
interface Settings { accessTokenMinutes: number; listReloadSeconds: number; listOn: Route[]; introspectOn: Route[] }
const RATE: Record<Route, number> = { ordinary: 2895, 'high-risk': 100, billing: 5 };
function consequences(s: Settings) {
  const lifetime = s.accessTokenMinutes * 60 + 30;
  const stops = (r: Route) => (s.introspectOn.includes(r) ? 0 : s.listOn.includes(r) ? Math.min(s.listReloadSeconds, lifetime) : lifetime);
  const introspections = s.introspectOn.reduce((sum, r) => sum + RATE[r], 0);
  return {
    stops: { ordinary: stops('ordinary'), 'high-risk': stops('high-risk'), billing: stops('billing') },
    idpCalls: 60_000 / (s.accessTokenMinutes * 60) + introspections,
    readsSurviveMinutes: s.introspectOn.includes('ordinary') ? 0 : s.accessTokenMinutes,
  };
}
```

```json starter
{
  "accessTokenMinutes": 15,
  "listReloadSeconds": 60,
  "listOn": ["ordinary", "high-risk", "billing"],
  "introspectOn": []
}
```

```ts tests
const s: Settings = JSON.parse(answer);
const c = consequences(s);
test('high-risk routes stop within 2 minutes', () => {
  assert.ok(c.stops['high-risk'] <= 120, `they stop after ${c.stops['high-risk']} seconds`);
});
test('ordinary routes stop within 10 minutes, even if the list never hears of it', () => {
  assert.ok(s.accessTokenMinutes * 60 + 30 <= 600, `a token is accepted for up to ${s.accessTokenMinutes * 60 + 30} seconds`);
});
test('a disabled admin never changes payment details', () => {
  assert.equal(c.stops.billing, 0, 'seconds until billing stops; a list is never quite current');
});
test('reads outlive an outage of the identity provider by 8 minutes', () => {
  assert.ok(c.readsSurviveMinutes >= 8, `reads go on for ${c.readsSurviveMinutes} minutes`);
});
test('reads do not depend on the revocation list', () => {
  assert.ok(!s.listOn.includes('ordinary'), 'nobody asked for seconds on ordinary reads, so do not put the list on their path');
});
test('the identity provider can serve it', () => {
  assert.ok(c.idpCalls <= 120, `${c.idpCalls.toFixed(0)} calls a second, and the limit is 120`);
});
```

```json solution
{
  "accessTokenMinutes": 9,
  "listReloadSeconds": 60,
  "listOn": ["high-risk"],
  "introspectOn": ["billing"]
}
```

```json wrong | Reuses WorkSphere's 5 minutes without doing the sums
{
  "accessTokenMinutes": 5,
  "listReloadSeconds": 60,
  "listOn": ["high-risk"],
  "introspectOn": ["billing"]
}
```

```json wrong | Forgets the clock tolerance at the 10-minute limit
{
  "accessTokenMinutes": 10,
  "listReloadSeconds": 60,
  "listOn": ["high-risk"],
  "introspectOn": ["billing"]
}
```

```json wrong | Introspects the high-risk routes as well
{
  "accessTokenMinutes": 9,
  "listReloadSeconds": 60,
  "listOn": [],
  "introspectOn": ["high-risk", "billing"]
}
```

hint: Three demands limit the lifetime. Work out what each one allows, and see what is left.
hint: Billing's introspection uses 5 of the 120 calls, so refreshes may use 115 a second.
why: One whole number of minutes fits, and all three limits touch it. Notice which promise the lifetime carries: the 10 minutes that hold even if the list, the push and the alert all fail. The other two mechanisms only make some routes better than that.
