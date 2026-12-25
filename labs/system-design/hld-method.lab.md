---
title: Take the pastebin through the method
minutes: 35
goal: Turn estimates into decisions, size storage before the first pastes expire, and make the create and read paths survive expiry and failure.
---
The pastebin team has read your design and has three questions before anyone builds it. What changes if it gets ten or a hundred times as popular? How much will be stored a month after launch, and how much later? And does the code for the two main requests really do what the drawing says?

## code | so-what | End every estimate with a decision
see: estimates

Write `decide(users)`. It takes the number of daily users and returns three decisions, using the pastebin's behavior: each user creates 0.25 pastes and opens 5 a day, the peak is 3 times the average, a paste averages 10 KB and is kept 27 days on average, and a row takes 300 bytes.

- `partition`: `true` when peak creates pass 1,000 a second (one database's write limit) or when the rows no longer fit in 64 GB of memory.
- `cacheNodes`: how many cache servers hold one day of new pastes, if each may give at most 32 GB to the cache. At least 1.
- `singleAppServerIsEnough`: the design needs more than one app server for one of two reasons, load or failure. One server takes 10,000 reads a second. The availability target says no single server may stop the service.

Count 1 KB as 1,000 bytes.

```ts setup
type Decisions = { partition: boolean; cacheNodes: number; singleAppServerIsEnough: boolean };
```

```ts starter
function decide(users: number): Decisions {
  const createsPerDay = users * 0.25;
  // Peak creates a second, bytes of rows alive, bytes of one day of new pastes.
  return { partition: true, cacheNodes: 0, singleAppServerIsEnough: true };
}
```

```ts tests
test('at 2 million users one database and one cache server are enough', () => {
  const d = decide(2_000_000);
  assert.equal(d.partition, false, 'partition at 17 creates a second and 4 GB of rows?');
  assert.equal(d.cacheNodes, 1, 'cache servers for 5 GB');
});
test('at 20 million users a day of pastes is 50 GB, more than one cache server gives', () => {
  const d = decide(20_000_000);
  assert.equal(d.cacheNodes, 2);
  assert.equal(d.partition, false, 'the database still takes 174 creates a second and 41 GB of rows');
});
test('at 200 million users the table is partitioned', () => {
  const d = decide(200_000_000);
  assert.equal(d.partition, true);
  assert.equal(d.cacheNodes, 16, '500 GB at 32 GB a server');
});
test('rows that outgrow memory are enough to partition, even while writes are low', () => {
  assert.equal(decide(40_000_000).partition, true, '81 GB of rows do not fit in 64 GB');
  assert.equal(decide(40_000_000).cacheNodes, 4, '100 GB at 32 GB a server is a little over three, so round up');
});
test('one app server is never enough, however little the traffic', () => {
  assert.equal(decide(1_000).singleAppServerIsEnough, false, 'what do users see when that one server crashes?');
  assert.equal(decide(2_000_000).singleAppServerIsEnough, false);
});
```

```ts solution
function decide(users: number): Decisions {
  const createsPerDay = users * 0.25;
  const peakCreates = (createsPerDay / 86_400) * 3;
  const rowBytes = createsPerDay * 27 * 300;
  const dayBytes = createsPerDay * 10_000;
  return {
    partition: peakCreates > 1_000 || rowBytes > 64e9,
    cacheNodes: Math.max(1, Math.ceil(dayBytes / 32e9)),
    singleAppServerIsEnough: false,
  };
}
```

```ts wrong | Sizes the number of app servers from load alone
function decide(users: number): Decisions {
  const createsPerDay = users * 0.25;
  return {
    partition: (createsPerDay / 86_400) * 3 > 1_000 || createsPerDay * 27 * 300 > 64e9,
    cacheNodes: Math.max(1, Math.ceil((createsPerDay * 10_000) / 32e9)),
    singleAppServerIsEnough: ((users * 5) / 86_400) * 3 <= 10_000,
  };
}
```

```ts wrong | Watches the write rate and forgets how large the table grows
function decide(users: number): Decisions {
  const createsPerDay = users * 0.25;
  return {
    partition: (createsPerDay / 86_400) * 3 > 1_000,
    cacheNodes: Math.max(1, Math.ceil((createsPerDay * 10_000) / 32e9)),
    singleAppServerIsEnough: false,
  };
}
```

```ts wrong | Rounds the number of cache servers to the nearest
function decide(users: number): Decisions {
  const createsPerDay = users * 0.25;
  const peakCreates = (createsPerDay / 86_400) * 3;
  const rowBytes = createsPerDay * 27 * 300;
  const dayBytes = createsPerDay * 10_000;
  return { partition: peakCreates > 1_000 || rowBytes > 64e9, cacheNodes: Math.max(1, Math.round(dayBytes / 32e9)), singleAppServerIsEnough: false };
}
```

hint: Rows alive are creates a day times 27 days, each 300 bytes.
hint: `Math.ceil` gives whole servers.
hint: The third answer does not depend on `users` at all. Ask why the drawing has several app servers.
why: Each number settles a choice: no partitioning today, a second cache server from about 6 times as many users, a partitioned table from about 16 times, when the rows outgrow memory. Several app servers are in the first design for availability, and arithmetic about load would never have asked for them.

## code | ramp | Count the pastes alive on a given day
see: dive-expiry

Little's law gives the level the count settles at, 13.5 million, but not how long it takes to get there. Write `aliveOnDay(day, perDay, mix)`: the number of pastes alive `day` days after launch, when `perDay` pastes have been created every day since launch and `mix` says what share is kept for how many days.

A paste kept for `d` days is alive if it was created within the last `d` days, and nothing was created before launch.

```ts setup
type Choice = { days: number; share: number };
const MIX: Choice[] = [
  { days: 1 / 24, share: 0.10 },
  { days: 1, share: 0.30 },
  { days: 7, share: 0.35 },
  { days: 30, share: 0.20 },
  { days: 365, share: 0.05 },
];
```

```ts starter
function aliveOnDay(day: number, perDay: number, mix: Choice[]): number {
  // This is Little's law: right in the end, wrong for the first year.
  return perDay * mix.reduce((sum, c) => sum + c.share * c.days, 0);
}
```

```ts tests
test('nothing is alive at the moment of launch', () => {
  assert.equal(aliveOnDay(0, 500_000, MIX), 0);
});
test('after a month about 5.1 million are alive', () => {
  assert.close(aliveOnDay(30, 500_000, MIX), 5_127_000, 20_000);
});
test('the count is level after a year, near 13.5 million', () => {
  assert.close(aliveOnDay(365, 500_000, MIX), 13_502_000, 20_000);
  assert.close(aliveOnDay(900, 500_000, MIX), aliveOnDay(365, 500_000, MIX), 1, 'it must not keep growing');
});
test('it works for another mix', () => {
  assert.close(aliveOnDay(3, 100, [{ days: 2, share: 0.5 }, { days: 10, share: 0.5 }]), 250, 0.001);
});
```

```ts solution
function aliveOnDay(day: number, perDay: number, mix: Choice[]): number {
  return perDay * mix.reduce((sum, c) => sum + c.share * Math.min(day, c.days), 0);
}
```

```ts wrong | Lets every paste live for as long as the service has run
function aliveOnDay(day: number, perDay: number, mix: Choice[]): number {
  return perDay * day;
}
```

```ts wrong | Uses the average lifetime as the moment the count stops growing
function aliveOnDay(day: number, perDay: number, mix: Choice[]): number {
  const mean = mix.reduce((sum, c) => sum + c.share * c.days, 0);
  return perDay * Math.min(day, mean);
}
```

hint: Take each expiry choice on its own. On day 3, how many days' worth of one-week pastes exist?
hint: Each choice contributes `perDay × share × min(day, days)`.
why: A month in, you see 5.1 million and the steady state is 2.6 times that. The 5% of pastes kept for a year are two thirds of what is stored, so a capacity plan drawn from the first month is far too small.

## code | paths | Write the create and read paths
see: design

The code below has the stores from the drawing and a `Pastebin` whose `read` works on a good day. Fix it so that it matches the design:

1. `create` stores the text in object storage **first**, then the row, then fills the cache.
2. `read` returns `{ status: 404 }` for an unknown id and `{ status: 410 }` for an expired paste, even though nothing has cleaned it up yet. A paste is expired when `now` has reached `expiresAt`.
3. A cache entry must not outlive its paste. `stores.cacheSet(id, text, until)` drops the entry at time `until`.
4. A read that misses refills the cache.

```ts setup
type Row = { textKey: string; expiresAt: number };
type Answer = { status: 200 | 404 | 410; text?: string };
class Clock { now = 0; }
class Stores {
  rows = new Map<string, Row>();
  objects = new Map<string, string>();
  entries = new Map<string, { text: string; until: number }>();
  log: string[] = [];
  failInsert = false;
  constructor(private clock: Clock) {}
  putText(key: string, text: string) { this.log.push('put'); this.objects.set(key, text); }
  getText(key: string) { this.log.push('get'); return this.objects.get(key)!; }
  insert(id: string, row: Row) {
    if (this.failInsert) throw new Error('database is down');
    this.log.push('insert'); this.rows.set(id, row);
  }
  select(id: string) { this.log.push('select'); return this.rows.get(id); }
  cacheSet(id: string, text: string, until: number) { this.entries.set(id, { text, until }); }
  cacheGet(id: string) {
    const e = this.entries.get(id);
    return e && this.clock.now < e.until ? e.text : undefined;
  }
}
```

```ts starter
class Pastebin {
  constructor(private stores: Stores, private clock: Clock) {}

  create(id: string, text: string, ttl: number) {
    const expiresAt = this.clock.now + ttl;
    this.stores.insert(id, { textKey: id, expiresAt });
    this.stores.putText(id, text);
  }

  read(id: string): Answer {
    const cached = this.stores.cacheGet(id);
    if (cached !== undefined) return { status: 200, text: cached };
    const row = this.stores.select(id);
    if (!row) return { status: 404 };
    const text = this.stores.getText(row.textKey);
    this.stores.cacheSet(id, text, this.clock.now + 86_400);
    return { status: 200, text };
  }
}
```

```ts tests
function setup() {
  const clock = new Clock();
  const stores = new Stores(clock);
  return { clock, stores, bin: new Pastebin(stores, clock) };
}
test('a failed insert leaves a stray object, never a row without text', () => {
  const { stores, bin } = setup();
  stores.failInsert = true;
  assert.throws(() => bin.create('a', 'SELECT 1', 3600));
  assert.equal(stores.objects.size, 1, 'store the text before the row');
  assert.equal(stores.entries.size, 0, 'a paste that was not created must not be in the cache');
});
test('the first read of a new paste comes from the cache', () => {
  const { stores, bin } = setup();
  bin.create('a', 'SELECT 1', 3600);
  stores.log.length = 0;
  assert.deepEqual(bin.read('a'), { status: 200, text: 'SELECT 1' });
  assert.deepEqual(stores.log, [], 'fill the cache at creation, so this read touches no store');
});
test('after the cache restarts, one read refills it', () => {
  const { stores, bin } = setup();
  bin.create('a', 'x', 3600);
  stores.entries.clear();
  stores.log.length = 0;
  bin.read('a');
  bin.read('a');
  assert.deepEqual(stores.log, ['select', 'get']);
});
test('an expired paste is gone even though its row and text are still there', () => {
  const { clock, stores, bin } = setup();
  bin.create('a', 'x', 3600);
  clock.now = 3600;
  stores.entries.clear();
  assert.deepEqual(bin.read('a'), { status: 410 });
});
test('a refilled cache entry ends when the paste does', () => {
  const { clock, stores, bin } = setup();
  bin.create('a', 'x', 3600);
  stores.entries.clear();
  clock.now = 3000;
  assert.equal(bin.read('a').status, 200);
  clock.now = 3601;
  assert.equal(bin.read('a').status, 410, 'the cache served a paste after it expired');
});
test('an unknown id is 404', () => {
  assert.deepEqual(setup().bin.read('nope'), { status: 404 });
});
```

```ts solution
class Pastebin {
  constructor(private stores: Stores, private clock: Clock) {}

  create(id: string, text: string, ttl: number) {
    const expiresAt = this.clock.now + ttl;
    this.stores.putText(id, text);
    this.stores.insert(id, { textKey: id, expiresAt });
    this.stores.cacheSet(id, text, expiresAt);
  }

  read(id: string): Answer {
    const cached = this.stores.cacheGet(id);
    if (cached !== undefined) return { status: 200, text: cached };
    const row = this.stores.select(id);
    if (!row) return { status: 404 };
    if (this.clock.now >= row.expiresAt) return { status: 410 };
    const text = this.stores.getText(row.textKey);
    this.stores.cacheSet(id, text, row.expiresAt);
    return { status: 200, text };
  }
}
```

```ts wrong | Fills the cache only on a miss
class Pastebin {
  constructor(private stores: Stores, private clock: Clock) {}
  create(id: string, text: string, ttl: number) {
    this.stores.putText(id, text);
    this.stores.insert(id, { textKey: id, expiresAt: this.clock.now + ttl });
  }
  read(id: string): Answer {
    const cached = this.stores.cacheGet(id);
    if (cached !== undefined) return { status: 200, text: cached };
    const row = this.stores.select(id);
    if (!row) return { status: 404 };
    if (this.clock.now >= row.expiresAt) return { status: 410 };
    const text = this.stores.getText(row.textKey);
    this.stores.cacheSet(id, text, row.expiresAt);
    return { status: 200, text };
  }
}
```

```ts wrong | Gives every refilled entry a day, whatever the paste has left
class Pastebin {
  constructor(private stores: Stores, private clock: Clock) {}
  create(id: string, text: string, ttl: number) {
    const expiresAt = this.clock.now + ttl;
    this.stores.putText(id, text);
    this.stores.insert(id, { textKey: id, expiresAt });
    this.stores.cacheSet(id, text, expiresAt);
  }
  read(id: string): Answer {
    const cached = this.stores.cacheGet(id);
    if (cached !== undefined) return { status: 200, text: cached };
    const row = this.stores.select(id);
    if (!row) return { status: 404 };
    if (this.clock.now >= row.expiresAt) return { status: 410 };
    const text = this.stores.getText(row.textKey);
    this.stores.cacheSet(id, text, this.clock.now + 86_400);
    return { status: 200, text };
  }
}
```

hint: Work out `expiresAt` once, and use it for both the row and the cache.
hint: In `read`, check the expiry after you have the row and before you fetch the text.
why: Correctness never depends on cleanup: the row's expiry is checked on every read, and the cache entry ends when the paste does. Writing the text first means a crash leaves an orphan that a lifecycle rule removes, and filling at creation takes the hit ratio past the 96% that filling on a miss can never pass.

## sort | dives | Choose the deep dives
see: deep-dives

You have time for two or three hard parts. Sort each candidate.

item: Reading within 100 ms when a miss costs 100 to 200 ms || Deep dive here || A requirement the simple design may not meet
item: How pastes expire when 500,000 a day stop being valid || Deep dive here || It is what sets this problem apart, and it decides how much is stored
item: Splitting the pastes table across 16 databases || Not for this design || At 17 creates a second and 4 GB of rows no number breaks one database
item: The load balancer's choice of algorithm || Not for this design || Hard in general, but nothing about pastes depends on it
item: Never selling the last seat twice, in a ticket system || Deep dive there || Contended inventory is that problem's shape
item: A content delivery network to carry 28 Mbit/s || Not for this design || One link carries it hundreds of times over

why: A deep dive is chosen where a number breaks the simple design, where a requirement is at risk, or where the problem's shape lies. A famous technique that none of these asks for costs you the minutes the real difficulty needed.
