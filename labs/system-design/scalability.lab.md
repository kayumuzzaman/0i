---
title: Scale out without breaking what works
minutes: 45
goal: Move four kinds of state out of a server so that ten can replace it, find which tier sets the limit before you buy anything, and write an autoscaler that survives a normal day and a known spike.
---
The photo app runs on one server and the server is full. Putting nine more behind a load balancer takes an afternoon. In this lab you find out what breaks when you do that, how much you gain, and who adds the servers at eight in the evening.

## code | stateless | Make the server replaceable
see: stateless

`Server` works perfectly as long as there is one. The tests run three of them behind a load balancer that sends each request to the next server. Move all state into `shared`, a fast store that every server can reach, and into `files`, the object storage.

- `signIn(user)` returns a session ID, and `whoAmI(session)` returns the user or `null`.
- `upload(name, bytes)` stores a file and `download(name)` returns it.
- `allow(user, minute)` returns `true` for the first 100 calls of a user in a given minute, whichever servers they hit.
- `nightly(date)` is called on every server each night. It returns `true` on exactly one of them.

```ts setup
class Shared {
  private values = new Map<string, string>();
  private counters = new Map<string, number>();
  get(key: string): string | null { return this.values.get(key) ?? null; }
  set(key: string, value: string) { this.values.set(key, value); }
  /** Stores the value only if the key is still free. Returns whether it did. */
  setIfFree(key: string, value: string): boolean {
    if (this.values.has(key)) return false;
    this.values.set(key, value);
    return true;
  }
  /** Adds one and returns the new count. */
  incr(key: string): number { const n = (this.counters.get(key) ?? 0) + 1; this.counters.set(key, n); return n; }
}
```

```ts starter
class Server {
  private sessions = new Map<string, string>();
  private disk = new Map<string, string>();
  private calls = new Map<string, number>();

  constructor(private shared: Shared, private files: Map<string, string>) {}

  signIn(user: string): string {
    const id = `s${this.sessions.size + 1}`;
    this.sessions.set(id, user);
    return id;
  }
  whoAmI(session: string): string | null { return this.sessions.get(session) ?? null; }

  upload(name: string, bytes: string) { this.disk.set(name, bytes); }
  download(name: string): string | null { return this.disk.get(name) ?? null; }

  allow(user: string, minute: number): boolean {
    const key = `${user}@${minute}`;
    this.calls.set(key, (this.calls.get(key) ?? 0) + 1);
    return this.calls.get(key)! <= 100;
  }

  nightly(date: string): boolean { return true; }
}
```

```ts tests
const cluster = (n = 3) => {
  const shared = new Shared(); const files = new Map<string, string>();
  const servers = Array.from({ length: n }, () => new Server(shared, files));
  let turn = 0;
  return { shared, files, servers, next: () => servers[turn++ % servers.length] };
};
test('you stay signed in, whichever server answers', () => {
  const c = cluster();
  const ana = c.next().signIn('ana'); const ben = c.next().signIn('ben');
  for (const s of c.servers) { assert.equal(s.whoAmI(ana), 'ana', 'the session Ana was given'); assert.equal(s.whoAmI(ben), 'ben'); }
  assert.equal(c.next().whoAmI('made-up'), null);
  assert.equal(c.next().whoAmI('ana'), null, 'a user name is not a session: anybody could type it');
});
test('a deployment replaces every server and nobody is signed out', () => {
  const c = cluster();
  const ana = c.next().signIn('ana'); c.next().upload('beach.jpg', 'waves');
  const fresh = new Server(c.shared, c.files);
  assert.equal(fresh.whoAmI(ana), 'ana');
  assert.equal(fresh.download('beach.jpg'), 'waves');
  assert.notEqual(fresh.signIn('eve'), ana, 'a new session must not reuse an ID that is in use');
});
test('a file uploaded to one server can be read from another', () => {
  const c = cluster();
  c.next().upload('beach.jpg', 'waves');
  assert.equal(c.next().download('beach.jpg'), 'waves');
  assert.equal(c.next().download('nothing.jpg'), null);
});
test('100 calls a minute means 100, not 100 per server', () => {
  const c = cluster();
  assert.equal(Array.from({ length: 400 }, () => c.next().allow('ana', 7)).filter(Boolean).length, 100);
  assert.equal(c.next().allow('ben', 7), true, 'another user has a limit of their own');
  assert.equal(c.next().allow('ana', 8), true, 'the next minute starts at zero');
});
test('the limit holds when one server gets all the calls', () => {
  const c = cluster();
  assert.equal(Array.from({ length: 150 }, () => c.servers[0].allow('ana', 7)).filter(Boolean).length, 100);
});
test('the nightly job runs once a night, every night', () => {
  const c = cluster(10);
  for (const date of ['2026-12-01', '2026-12-02']) assert.equal(c.servers.filter((s) => s.nightly(date)).length, 1, `servers that ran the job on ${date}`);
});
```

```ts solution
class Server {
  constructor(private shared: Shared, private files: Map<string, string>) {}

  signIn(user: string): string {
    const id = `s${this.shared.incr('sessions')}`; // a real one is long and random
    this.shared.set(`session:${id}`, user);
    return id;
  }
  whoAmI(session: string): string | null { return this.shared.get(`session:${session}`); }

  upload(name: string, bytes: string) { this.files.set(name, bytes); }
  download(name: string): string | null { return this.files.get(name) ?? null; }

  allow(user: string, minute: number): boolean { return this.shared.incr(`calls:${user}:${minute}`) <= 100; }

  nightly(date: string): boolean { return this.shared.setIfFree(`nightly:${date}`, 'taken'); }
}
```

```ts wrong | Gives each of the three servers a third of the limit
class Server {
  private calls = new Map<string, number>();
  constructor(private shared: Shared, private files: Map<string, string>) {}
  signIn(user: string): string { const id = `s${this.shared.incr('sessions')}`; this.shared.set(`session:${id}`, user); return id; }
  whoAmI(session: string): string | null { return this.shared.get(`session:${session}`); }
  upload(name: string, bytes: string) { this.files.set(name, bytes); }
  download(name: string): string | null { return this.files.get(name) ?? null; }
  allow(user: string, minute: number): boolean {
    const key = `${user}@${minute}`; this.calls.set(key, (this.calls.get(key) ?? 0) + 1);
    return this.calls.get(key)! <= 100 / 3;
  }
  nightly(date: string): boolean { return this.shared.setIfFree(`nightly:${date}`, 'taken'); }
}
```

```ts wrong | Claims the nightly job once and for all nights
class Server {
  constructor(private shared: Shared, private files: Map<string, string>) {}
  signIn(user: string): string { const id = `s${this.shared.incr('sessions')}`; this.shared.set(`session:${id}`, user); return id; }
  whoAmI(session: string): string | null { return this.shared.get(`session:${session}`); }
  upload(name: string, bytes: string) { this.files.set(name, bytes); }
  download(name: string): string | null { return this.files.get(name) ?? null; }
  allow(user: string, minute: number): boolean { return this.shared.incr(`calls:${user}:${minute}`) <= 100; }
  nightly(date: string): boolean { return this.shared.setIfFree('nightly', date); }
}
```

```ts wrong | Uses the user name as the session ID
class Server {
  constructor(private shared: Shared, private files: Map<string, string>) {}
  signIn(user: string): string { this.shared.set(user, user); return user; }
  whoAmI(session: string): string | null { return this.shared.get(session); }
  upload(name: string, bytes: string) { this.files.set(name, bytes); }
  download(name: string): string | null { return this.files.get(name) ?? null; }
  allow(user: string, minute: number): boolean { return this.shared.incr(`${user}@${minute}`) <= 100; }
  nightly(date: string): boolean { return this.shared.setIfFree(date, '1'); }
}
```

hint: When you are done, the class has no fields of its own except `shared` and `files`.
hint: `incr` counts and returns in one step, so two servers can never both see the count 100.
hint: For the nightly job, let the servers race for a key that contains the date. `setIfFree` has one winner.
why: Nothing in the starter looks like architecture. It is three maps and a method that returns `true`. Together they decide that the second server cannot be added, and you learn it from users who are signed out at random.

## code | capacity | Find the tier that sets the limit
see: evolution

Buying the wrong thing is easy, so compute what each tier can carry. Write `capacity(d, w)`. It returns `rps`, the highest number of requests per second the design can serve, and `limit`, the tier that stops it: `'app'` or `'database'`.

An application server handles 1,000 requests per second. A database machine handles 10,000 operations per second. For each request per second that users send:

- a share `w.writes` are writes. A write goes to one partition, and there it costs one operation on **every** machine, because the primary and each replica must all store it.
- the others are reads. The cache answers a share `d.cacheHit` of them. The rest are spread evenly over all database machines, and each costs one operation on one machine.

There are `d.partitions` partitions, and each has one primary and `d.replicas` replicas. Load is spread evenly over partitions.

```ts setup
interface Design { app: number; cacheHit: number; replicas: number; partitions: number }
interface Workload { writes: number }        // 0.05 means 5% of requests are writes
const APP = 1000;
const DB = 10000;
```

```ts starter
function capacity(d: Design, w: Workload): { rps: number; limit: 'app' | 'database' } {
  return { rps: d.app * APP, limit: 'app' };
}
```

```ts tests
const start: Design = { app: 4, cacheHit: 0, replicas: 0, partitions: 1 };
const readHeavy = { writes: 0.05 };
const near = (actual: number, expected: number, msg?: string) => assert.close(actual, expected, expected * 0.001, msg);
test('four servers and one database: the application is the limit', () => {
  assert.deepEqual(capacity(start, readHeavy), { rps: 4000, limit: 'app' });
});
test('forty servers move the limit to the database, at a quarter of what you paid for', () => {
  const c = capacity({ ...start, app: 40 }, readHeavy);
  assert.equal(c.limit, 'database'); near(c.rps, 10000);
});
test('a cache that answers 90% of the reads gives nearly seven times more', () => {
  near(capacity({ ...start, app: 100, cacheHit: 0.9 }, readHeavy).rps, 68966);
});
test('four replicas help a read-heavy system, but not five times over', () => {
  near(capacity({ ...start, app: 100, replicas: 4 }, readHeavy).rps, 41667, 'every machine still stores every write');
});
test('when 60% are writes, four more machines add 47% as replicas and 400% as partitions', () => {
  const chat = { writes: 0.6 };
  near(capacity({ ...start, app: 100, replicas: 4 }, chat).rps, 14706, 'five machines, four of them replicas');
  near(capacity({ ...start, app: 100, partitions: 5 }, chat).rps, 50000, 'five machines, five partitions');
});
test('all of it together', () => {
  near(capacity({ app: 500, cacheHit: 0.8, replicas: 1, partitions: 4 }, readHeavy).rps, 275862);
});
```

```ts solution
function capacity(d: Design, w: Workload): { rps: number; limit: 'app' | 'database' } {
  const app = d.app * APP;
  const misses = (1 - w.writes) * (1 - d.cacheHit);
  const machines = d.partitions * (1 + d.replicas);
  const operationsPerRequest = w.writes / d.partitions + misses / machines; // on one machine
  const database = DB / operationsPerRequest;
  return app <= database ? { rps: app, limit: 'app' } : { rps: database, limit: 'database' };
}
```

```ts wrong | Believes that replicas share the writes too
function capacity(d: Design, w: Workload): { rps: number; limit: 'app' | 'database' } {
  const app = d.app * APP;
  const machines = d.partitions * (1 + d.replicas);
  const database = (DB * machines) / (w.writes + (1 - w.writes) * (1 - d.cacheHit));
  return app <= database ? { rps: app, limit: 'app' } : { rps: database, limit: 'database' };
}
```

```ts wrong | Lets the cache absorb writes
function capacity(d: Design, w: Workload): { rps: number; limit: 'app' | 'database' } {
  const app = d.app * APP;
  const machines = d.partitions * (1 + d.replicas);
  const database = DB / ((1 - d.cacheHit) * (w.writes / d.partitions + (1 - w.writes) / machines));
  return app <= database ? { rps: app, limit: 'app' } : { rps: database, limit: 'database' };
}
```

hint: Look at one database machine and ask how many operations it gets for each request that users send. The database's limit is `DB` divided by that.
hint: A write costs that machine something only if it belongs to its partition, so the write part is `writes / partitions`. It does not get smaller with more replicas.
why: The same five machines gave 14,706 or 50,000 requests per second, depending on how they were arranged. Reads scale by adding copies and writes scale by splitting. A tool like this also tells you when to stop: once the application is the limit again, the next database machine buys nothing.

## code | autoscaler | Write an autoscaler that keeps up
see: elasticity

A server handles 100 requests per second here and needs 3 minutes to start. Once a minute, `desired(s)` is asked how many servers there should be. The starter reacts when the servers are full, which is 3 minutes too late.

`s` holds `requests` (per second, right now), `ready` and `starting` (numbers of servers), `minute`, and `event`: a spike that somebody announced, as `{ at, requests }` with the minute it begins, or `null`. Return the total you want, ready and starting together. Whatever you return below the current total is removed at once.

The targets, checked over a simulated day: no dropped requests, no more than 1.9 times as many servers as the load strictly needs (1.95 on the day of the television advertisement), no nervous adding and removing (at most 12 changes in ten hours of steady load), and that advertisement, at 20:00, survived.

```ts setup
const PER_SERVER = 100;
const START_MINUTES = 3;
interface State { minute: number; requests: number; ready: number; starting: number; event: { at: number; requests: number } | null }

function simulate(desired: (s: State) => number, load: (minute: number) => number, minutes: number, event: State['event'] = null) {
  let ready = Math.ceil(load(0) / 60);
  const starting: number[] = [];           // the minutes at which new servers become ready
  let dropped = 0; let changes = 0; let used = 0; let needed = 0;
  for (let minute = 0; minute < minutes; minute += 1) {
    while (starting.length && starting[0] <= minute) { starting.shift(); ready += 1; }
    const requests = load(minute);
    dropped += Math.max(0, requests - ready * PER_SERVER);
    const have = ready + starting.length;
    const want = Math.max(1, Math.round(desired({ minute, requests, ready, starting: starting.length, event })));
    if (want !== have) changes += 1;
    for (let i = have; i < want; i += 1) starting.push(minute + START_MINUTES);
    for (let i = want; i < have; i += 1) if (starting.length) starting.pop(); else ready -= 1;
    used += want; needed += requests / PER_SERVER;
  }
  return { dropped: Math.round(dropped), changes, cost: used / needed };
}
```

```ts starter
function desired(s: State): number {
  const busy = s.requests / (s.ready * PER_SERVER);
  if (busy >= 0.95) return s.ready + 1;
  if (busy < 0.9) return s.ready - 1;
  return s.ready;
}
```

```ts tests
const noisy = (base: (m: number) => number, seed: number) => { const r = seeded(seed); return (m: number) => base(m) * (0.92 + 0.16 * r()); };
const day = (m: number) => 1100 - 900 * Math.cos((2 * Math.PI * (m - 240)) / 1440); // 200 at 04:00, 2,000 at 16:00
test('an ordinary day: nobody is turned away', () => {
  const r = simulate(desired, noisy(day, 5), 1440);
  assert.equal(r.dropped, 0, `requests dropped. Changes: ${r.changes}, cost: ${r.cost.toFixed(2)} times the minimum`);
});
test('the bill stays below 1.9 times the strict minimum', () => {
  const r = simulate(desired, noisy(day, 5), 1440);
  assert.ok(r.cost < 1.9, `you used ${r.cost.toFixed(2)} times the servers that the load needs`);
});
test('steady load with a little noise does not make it nervous', () => {
  const r = simulate(desired, noisy(() => 1500, 9), 600);
  assert.ok(r.changes <= 12, `${r.changes} changes in ten hours of steady load, and 12 are allowed`);
});
test('servers that are still starting are counted', () => {
  const s = { minute: 10, requests: 900, ready: 10, event: null };
  const first = desired({ ...s, starting: 0 });
  assert.ok(first > 10, '900 requests on ten servers is 90% busy');
  assert.equal(desired({ ...s, starting: first - 10 }), first, 'one minute later the same servers are on their way: do not order them again');
});
test('the advertisement at 20:00 doubles the traffic within a minute', () => {
  const ad = { at: 1200, requests: 3200 };
  const r = simulate(desired, noisy((m) => (m >= 1200 && m < 1215 ? 3000 : day(m)), 5), 1440, ad);
  assert.equal(r.dropped, 0, 'requests dropped');
  assert.ok(r.cost < 1.95, `an event is no reason to pay for it all day: ${r.cost.toFixed(2)} times the minimum`);
});
```

```ts solution
function desired(s: State): number {
  const target = 0.6;
  let expected = s.requests;
  if (s.event && s.minute >= s.event.at - START_MINUTES - 5 && s.minute <= s.event.at) {
    expected = Math.max(expected, s.event.requests);
  }
  const need = Math.max(2, Math.ceil(expected / (PER_SERVER * target)));
  const have = s.ready + s.starting;
  if (need > have) return need;
  if (need < have * 0.8) return have - 1; // remove slowly, and only when it is clearly too much
  return have;
}
```

```ts wrong | Waits until 90% busy, so the new servers come too late
function desired(s: State): number {
  const have = s.ready + s.starting;
  const expected = s.event && s.minute >= s.event.at - 8 && s.minute <= s.event.at ? Math.max(s.requests, s.event.requests) : s.requests;
  const need = Math.max(1, Math.ceil(expected / (PER_SERVER * 0.97)));
  if (need > have) return need;
  return need < have * 0.8 ? have - 1 : have;
}
```

```ts wrong | Forgets the servers that are still starting and orders them again
function desired(s: State): number {
  const expected = s.event && s.minute >= s.event.at - 8 && s.minute <= s.event.at ? Math.max(s.requests, s.event.requests) : s.requests;
  const need = Math.max(2, Math.ceil(expected / (PER_SERVER * 0.6)));
  if (need > s.ready) return s.ready + s.starting + (need - s.ready);
  return need < s.ready * 0.8 ? s.ready + s.starting - 1 : s.ready + s.starting;
}
```

```ts wrong | Follows every small change of the load, up and down
function desired(s: State): number {
  const expected = s.event && s.minute >= s.event.at - 8 && s.minute <= s.event.at ? Math.max(s.requests, s.event.requests) : s.requests;
  return Math.max(2, Math.ceil(expected / (PER_SERVER * 0.6)));
}
```

hint: Start from the load, not from the last decision: servers needed are `requests / (100 * target)`, with a target of 0.6 or so.
hint: Compare that with `ready + starting`. If you compare with `ready` alone, you order the same servers three times.
hint: Go up at once and come down slowly: remove a server only when you have clearly too many, such as 20% more than needed.
hint: If an event begins within the next few minutes, plan for whichever is larger, its load or the current one. "A few" has to be more than the 3 minutes a server needs.
why: Three small rules did the work: a target well below full, a gap between going up and coming down, and counting what is already on its way. None of them could have caught a doubling within one minute. Only the calendar did, and for a spike that nobody announced you need rate limits and load shedding.

## number | amdahl | Pay for speed-up that does not come
see: limits

A feed service spends 96% of its work on things that spread over servers and 4% waiting for its turn at one shared primary database. Use Amdahl's law.

field: Speed-up with 32 servers || 14.3 || 2% || times
field: The limit, with any number of servers || 25 || 1% || times
field: Servers needed for a speed-up of 20 || 96 || 1% || servers
field: Speed-up with 32 servers after halving the shared part to 2% || 19.75 || 2% || times

hint: Speed-up is `1 / ((1 - p) + p / n)`, with p = 0.96.
hint: For the third field, solve for n: `0.96 / n = 1 / 20 - 0.04`.
why: Halving the shared part gave 32 servers almost the speed that would otherwise need 96. An engineer who spends two weeks on that one database call saves about sixty servers, every month from then on.
