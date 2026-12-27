---
title: Put Redis in front of the shop
minutes: 45
goal: Write a cache that never serves an old price for long, survive a stampede, count requests without leaking keys, and run a flash sale that cannot oversell.
---
Each task has a small Redis written in TypeScript, with a clock that the tests control, so five minutes pass in no time. Its commands answer as the real ones do: a plain `SET` clears the expiry, `TTL` gives -1 for a key without one, and `DECR` goes below zero without a word.

## code | cache-aside | Fix the tea page
see: cache-aside

Customers saw last month's tea price for days. Both functions below have a fault. Fix them.

- `getProduct(redis, db, id)` returns the product, or `null` when there is none. It reads `product:{id}` first. On a miss it reads the database and stores a JSON copy for 300 seconds.
- `changePrice(redis, db, id, price)` changes the row and removes the copy. While the update is running, other customers go on opening the page, and the check does that too.

```ts setup
type Product = { id: number; name: string; price: number; stock: number };
type Clock = { now(): number };
class Redis {
  private data = new Map<string, { value: string; until: number }>();
  constructor(private clock: Clock) {}
  private live(key: string) { const e = this.data.get(key); if (e && e.until <= this.clock.now()) { this.data.delete(key); return undefined; } return e; }
  async get(key: string): Promise<string | null> { return this.live(key)?.value ?? null; }
  async set(key: string, value: string, options: { EX?: number; NX?: boolean; KEEPTTL?: boolean } = {}): Promise<'OK' | null> {
    if (typeof value !== 'string') throw new TypeError('Redis stores strings: use JSON.stringify');
    const old = this.live(key); if (options.NX && old) return null;
    this.data.set(key, { value, until: options.EX ? this.clock.now() + options.EX * 1000 : options.KEEPTTL && old ? old.until : Infinity }); return 'OK';
  }
  async del(key: string): Promise<number> { const had = this.live(key) ? 1 : 0; this.data.delete(key); return had; }
  async ttl(key: string): Promise<number> { const e = this.live(key); return !e ? -2 : e.until === Infinity ? -1 : Math.round((e.until - this.clock.now()) / 1000); }
}
class Database {
  reads = 0; whileUpdating: () => Promise<unknown> = async () => {};
  private rows = new Map<number, Product>([[9, { id: 9, name: 'Sylhet black tea 400 g', price: 380, stock: 120 }]]);
  async readProduct(id: number): Promise<Product | null> { this.reads += 1; const row = this.rows.get(id); return row ? { ...row } : null; }
  async updatePrice(id: number, price: number) { await this.whileUpdating(); const row = this.rows.get(id); if (row) row.price = price; } // the last line is the COMMIT
}
```

```ts starter
async function getProduct(redis: Redis, db: Database, id: number): Promise<Product | null> {
  const cached = await redis.get(`product:${id}`);
  if (cached !== null) return JSON.parse(cached);
  const row = await db.readProduct(id);
  if (!row) return null;
  await redis.set(`product:${id}`, JSON.stringify(row));
  return row;
}

async function changePrice(redis: Redis, db: Database, id: number, price: number): Promise<void> {
  await redis.del(`product:${id}`);
  await db.updatePrice(id, price);
}
```

```ts tests
function start() { const clock = fakeClock(0); return { clock, redis: new Redis(clock), db: new Database() }; }
test('the second reader does not reach the database', async () => {
  const { redis, db } = start();
  const first = await getProduct(redis, db, 9); const second = await getProduct(redis, db, 9);
  assert.deepEqual([first, second], [first, { id: 9, name: 'Sylhet black tea 400 g', price: 380, stock: 120 }]);
  assert.equal(db.reads, 1, 'database reads for two page views');
});
test('the copy lives for 300 seconds', async () => {
  const { clock, redis, db } = start(); await getProduct(redis, db, 9);
  assert.equal(await redis.ttl('product:9'), 300, 'TTL product:9 (-1 means that it never expires)');
  clock.tick(301_000); await getProduct(redis, db, 9);
  assert.equal(db.reads, 2, 'after five minutes the row is read again');
});
test('a page that is opened all the time is still read again after 300 seconds', async () => {
  const { clock, redis, db } = start(); await getProduct(redis, db, 9);
  for (let i = 0; i < 4; i += 1) { clock.tick(100_000); await getProduct(redis, db, 9); }
  assert.equal(db.reads, 2, 'database reads in 400 seconds. A hit must not restart the clock, or a busy page keeps its old copy for ever');
});
test('a product that does not exist is null, and the page does not break', async () => {
  const { redis, db } = start(); assert.equal(await getProduct(redis, db, 99), null);
});
test('after a price change the next reader sees the new price', async () => {
  const { redis, db } = start(); await getProduct(redis, db, 9); await changePrice(redis, db, 9, 400);
  assert.equal((await getProduct(redis, db, 9))?.price, 400);
});
test('a customer who opens the page during the update does not bring the old price back', async () => {
  const { redis, db } = start(); await getProduct(redis, db, 9);
  db.whileUpdating = () => getProduct(redis, db, 9);
  await changePrice(redis, db, 9, 400);
  assert.equal((await getProduct(redis, db, 9))?.price, 400, 'the reader in the middle stored a copy of the old row');
});
```

```ts solution
async function getProduct(redis: Redis, db: Database, id: number): Promise<Product | null> {
  const key = `product:${id}`;
  const cached = await redis.get(key);
  if (cached !== null) return JSON.parse(cached);
  const row = await db.readProduct(id);
  if (!row) return null;
  await redis.set(key, JSON.stringify(row), { EX: 300 });
  return row;
}

async function changePrice(redis: Redis, db: Database, id: number, price: number): Promise<void> {
  await db.updatePrice(id, price);
  await redis.del(`product:${id}`);
}
```

```ts wrong | Adds the expiry but still deletes before the database has committed
async function getProduct(redis: Redis, db: Database, id: number): Promise<Product | null> {
  const cached = await redis.get(`product:${id}`);
  if (cached !== null) return JSON.parse(cached);
  const row = await db.readProduct(id);
  if (row) await redis.set(`product:${id}`, JSON.stringify(row), { EX: 300 });
  return row;
}
async function changePrice(redis: Redis, db: Database, id: number, price: number): Promise<void> {
  await redis.del(`product:${id}`);
  await db.updatePrice(id, price);
}
```

```ts wrong | Starts the 300 seconds again on every hit, so the busiest page is never refreshed
async function getProduct(redis: Redis, db: Database, id: number): Promise<Product | null> {
  const key = `product:${id}`;
  const cached = await redis.get(key);
  if (cached !== null) {
    await redis.set(key, cached, { EX: 300 });
    return JSON.parse(cached);
  }
  const row = await db.readProduct(id);
  if (!row) return null;
  await redis.set(key, JSON.stringify(row), { EX: 300 });
  return row;
}
async function changePrice(redis: Redis, db: Database, id: number, price: number): Promise<void> {
  await db.updatePrice(id, price);
  await redis.del(`product:${id}`);
}
```

```ts wrong | Updates the copy with a plain SET, which throws the expiry away and can crash on a miss
async function getProduct(redis: Redis, db: Database, id: number): Promise<Product | null> {
  const cached = await redis.get(`product:${id}`);
  if (cached !== null) return JSON.parse(cached);
  const row = await db.readProduct(id);
  await redis.set(`product:${id}`, JSON.stringify(row));
  return row;
}
async function changePrice(redis: Redis, db: Database, id: number, price: number): Promise<void> {
  await db.updatePrice(id, price);
  await redis.set(`product:${id}`, JSON.stringify({ ...JSON.parse((await redis.get(`product:${id}`))!), price }));
}
```

hint: `redis.set(key, value, { EX: 300 })` stores and starts the clock in one command.
hint: Which of the two is the source of truth? Change that one first, then remove the copy.
why: One small race is left: a reader who fetched the old row just before the commit can still store it just after your `DEL`. It lasts at most 300 seconds, and that is what the expiry is for. A cache without a TTL turns every such accident into a permanent one.

## code | stampede | One rebuild for a hundred readers
see: cache-aside

The tea page is on the front page, and its key has just expired. A hundred requests miss in the same moment, and a database read takes 200 ms. Write `getProduct(world, id)` so that **one** of them reads the database and the others wait for its copy.

You have `world.redis` (`get`, `set` with `EX` and `NX`, `del`, and `delIfValue(key, value)`, which deletes the key only if it still holds that value, in one step), `world.token()` (a value no other request will get), `world.db.readProduct(id)` and `world.sleep(ms)`. Use a lock that ends by itself after 5 seconds, because the server that holds it can crash. A read can outlive the lock, so release only a lock that is still yours.

```ts setup
type Product = { id: number; name: string; price: number };
class World {
  now = 0; private timers: { at: number; go: () => void }[] = []; private data = new Map<string, { value: string; until: number }>();
  sleep = (ms: number) => new Promise<void>((go) => { this.timers.push({ at: this.now + ms, go }); });
  private live(key: string) { const e = this.data.get(key); if (e && e.until <= this.now) { this.data.delete(key); return undefined; } return e; }
  redis = {
    get: async (key: string): Promise<string | null> => this.live(key)?.value ?? null,
    set: async (key: string, value: string, o: { EX?: number; NX?: boolean } = {}): Promise<'OK' | null> => { if (o.NX && this.live(key)) return null; this.data.set(key, { value, until: o.EX ? this.now + o.EX * 1000 : Infinity }); return 'OK'; },
    del: async (key: string): Promise<number> => { const had = this.live(key) ? 1 : 0; this.data.delete(key); return had; },
    // Real Redis does this in one step with a short Lua script: if GET equals the value, DEL.
    delIfValue: async (key: string, value: string): Promise<number> => { if (this.live(key)?.value !== value) return 0; this.data.delete(key); return 1; },
  };
  private tokens = 0;
  token = () => `t${(this.tokens += 1)}`;
  db = {
    reads: 0, first: 'works' as 'works' | 'fails' | 'crashes' | 'slow-fails',
    readProduct: async (id: number): Promise<Product> => {
      this.db.reads += 1; const mode = this.db.reads === 1 ? this.db.first : 'works';
      await this.sleep(mode === 'slow-fails' ? 5100 : 200); // slow-fails outlives a 5-second lock
      if (mode === 'crashes') await new Promise(() => {}); // this server never answers again
      if (mode === 'fails' || mode === 'slow-fails') throw new Error('database connection lost');
      return { id, name: 'Sylhet black tea 400 g', price: 380 };
    },
  };
  keysWithoutExpiry = () => [...this.data].filter(([, e]) => e.until === Infinity).map(([k]) => k);
  // Moves the clock from one timer to the next until `wanted` requests have finished.
  async run(requests: Promise<Product>[], wanted = requests.length) {
    const done: (Product | Error)[] = [];
    for (const r of requests) r.then((p) => done.push(p), (e) => done.push(e));
    for (let steps = 0; done.length < wanted; steps += 1) {
      for (let i = 0; i < 60; i += 1) await null;
      if (done.length >= wanted) break;
      this.timers.sort((a, b) => a.at - b.at); const next = this.timers.shift();
      if (!next || this.now > 60_000 || steps > 120_000) throw new Error(`after ${this.now / 1000} s, ${wanted - done.length} requests are still waiting`);
      this.now = Math.max(this.now, next.at); next.go();
    }
    return done;
  }
}
```

```ts starter
async function getProduct(world: World, id: number): Promise<Product> {
  const key = `product:${id}`;
  const cached = await world.redis.get(key);
  if (cached !== null) return JSON.parse(cached);
  const row = await world.db.readProduct(id);
  await world.redis.set(key, JSON.stringify(row), { EX: 300 });
  return row;
}
```

```ts tests
const crowd = (world: World, n: number) => Array.from({ length: n }, () => getProduct(world, 9));
const good = (list: (Product | Error)[]) => list.filter((x) => !(x instanceof Error) && x.price === 380).length;
test('a hundred simultaneous requests cost one database read', async () => {
  const world = new World(); const answers = await world.run(crowd(world, 100));
  assert.equal(good(answers), 100, 'requests that got the tea');
  assert.equal(world.db.reads, 1, 'database reads');
});
test('two different pages are rebuilt side by side', async () => {
  const world = new World(); await world.run([getProduct(world, 9), getProduct(world, 3)]);
  assert.ok(world.now <= 250, `both pages were ready after ${world.now} ms, and each read takes 200 ms: give every product a lock of its own`);
});
test('nobody waits much longer than the one read takes', async () => {
  const world = new World(); await world.run(crowd(world, 100));
  assert.ok(world.now <= 500, `the last answer came after ${world.now} ms, for a read of 200 ms`);
});
test('when the read fails, the others do not wait for the lock to run out', async () => {
  const world = new World(); world.db.first = 'fails';
  const answers = await world.run(crowd(world, 100));
  assert.ok(good(answers) >= 99, `${good(answers)} of 100 requests got the tea; only the one whose own read failed may get the error`);
  assert.ok(world.now < 2000, `the last answer came after ${world.now} ms; release the lock when the read fails`);
  assert.ok(world.db.reads <= 3, `database reads: ${world.db.reads}`);
});
test('when the server with the lock crashes, another one takes over', async () => {
  const world = new World(); world.db.first = 'crashes';
  const answers = await world.run(crowd(world, 100), 99);
  assert.equal(good(answers), 99, 'requests on the other servers that got the tea');
  assert.ok(world.db.reads <= 3, `database reads: ${world.db.reads}`);
  assert.deepEqual(world.keysWithoutExpiry(), [], 'keys that would stay for ever');
});
test('a read that outlives its lock does not free the next holder\'s lock', async () => {
  const world = new World(); world.db.first = 'slow-fails';
  const answers = await world.run(crowd(world, 100));
  assert.ok(good(answers) >= 99, `${good(answers)} of 100 requests got the tea`);
  assert.ok(world.db.reads <= 2, `database reads: ${world.db.reads}; the slow request deleted a lock that another request held by then`);
});
test('the next page view is a plain cache hit', async () => {
  const world = new World(); await world.run(crowd(world, 10)); await world.run(crowd(world, 10));
  assert.equal(world.db.reads, 1);
});
```

```ts solution
async function getProduct(world: World, id: number): Promise<Product> {
  const key = `product:${id}`;
  const lock = `lock:${key}`;
  for (;;) {
    const cached = await world.redis.get(key);
    if (cached !== null) return JSON.parse(cached);
    const token = world.token();
    const mine = await world.redis.set(lock, token, { NX: true, EX: 5 });
    if (mine) {
      try {
        const row = await world.db.readProduct(id);
        await world.redis.set(key, JSON.stringify(row), { EX: 300 });
        return row;
      } finally {
        await world.redis.delIfValue(lock, token); // only if the lock is still ours
      }
    }
    await world.sleep(50);
  }
}
```

```ts wrong | Deletes the lock even after it ran out and another request took it
async function getProduct(world: World, id: number): Promise<Product> {
  const key = `product:${id}`;
  const lock = `lock:${key}`;
  for (;;) {
    const cached = await world.redis.get(key);
    if (cached !== null) return JSON.parse(cached);
    const mine = await world.redis.set(lock, '1', { NX: true, EX: 5 });
    if (mine) {
      try {
        const row = await world.db.readProduct(id);
        await world.redis.set(key, JSON.stringify(row), { EX: 300 });
        return row;
      } finally {
        await world.redis.del(lock);
      }
    }
    await world.sleep(50);
  }
}
```

```ts wrong | A lock without an expiry, which a crash turns into a closed shop
async function getProduct(world: World, id: number): Promise<Product> {
  const key = `product:${id}`;
  for (;;) {
    const cached = await world.redis.get(key);
    if (cached !== null) return JSON.parse(cached);
    if (await world.redis.set(`lock:${key}`, '1', { NX: true })) {
      try { const row = await world.db.readProduct(id); await world.redis.set(key, JSON.stringify(row), { EX: 300 }); return row; } finally { await world.redis.del(`lock:${key}`); }
    }
    await world.sleep(50);
  }
}
```

```ts wrong | Uses one lock for the whole shop, so products wait for each other
async function getProduct(world: World, id: number): Promise<Product> {
  const key = `product:${id}`;
  for (;;) {
    const cached = await world.redis.get(key);
    if (cached !== null) return JSON.parse(cached);
    if (await world.redis.set('lock', '1', { NX: true, EX: 5 })) {
      try {
        const row = await world.db.readProduct(id);
        await world.redis.set(key, JSON.stringify(row), { EX: 300 });
        return row;
      } finally { await world.redis.del('lock'); }
    }
    await world.sleep(50);
  }
}
```

```ts wrong | Waits once and then reads the database anyway
async function getProduct(world: World, id: number): Promise<Product> {
  const key = `product:${id}`;
  const cached = await world.redis.get(key);
  if (cached !== null) return JSON.parse(cached);
  const mine = await world.redis.set(`lock:${key}`, '1', { NX: true, EX: 5 });
  if (!mine) await world.sleep(50);
  const again = await world.redis.get(key);
  if (again !== null) return JSON.parse(again);
  const row = await world.db.readProduct(id);
  await world.redis.set(key, JSON.stringify(row), { EX: 300 });
  return row;
}
```

```ts wrong | Keeps the lock when the read fails, so everybody waits out the five seconds
async function getProduct(world: World, id: number): Promise<Product> {
  const key = `product:${id}`;
  for (;;) {
    const cached = await world.redis.get(key);
    if (cached !== null) return JSON.parse(cached);
    if (await world.redis.set(`lock:${key}`, '1', { NX: true, EX: 5 })) {
      const row = await world.db.readProduct(id);
      await world.redis.set(key, JSON.stringify(row), { EX: 300 });
      await world.redis.del(`lock:${key}`);
      return row;
    }
    await world.sleep(50);
  }
}
```

hint: `SET lock:product:9 1 NX EX 5` answers `OK` to exactly one caller and `null` to all the others.
hint: Whoever does not get the lock sleeps for a moment and starts again from the top: is the copy there now? Is the lock free?
hint: Release the lock in `finally`, so that a failed read frees it at once. The `EX` is for the case where `finally` never runs.
hint: Store a token of your own as the lock's value and release with `delIfValue`: after 5 seconds the lock may already belong to someone else.
why: Without the lock, the database gets its worst load at the moment the cache is empty, which is also what happens after a Redis restart. A plain `DEL` in `finally` releases whatever lock is there, and after the expiry that can be somebody else's, so real code checks the value and deletes in one Lua script.

## code | rate-limit | Sixty requests a minute, no leaked keys
see: atomic

Write `allow(redis, customerId, now)`. It returns `true` for the first 60 requests of a customer in one minute and `false` after that. The counter is the key `rate:{customer}:{minute}`, with `minute(now)` giving `202610290850`.

The counter must be gone 60 seconds after the **first** request of that minute. The connection can break after any command, and even then no counter may be left without an expiry.

`redis.multi()` collects commands and `exec()` sends them as one unit: `await redis.multi().incr(key).expire(key, 60, 'NX').exec()` returns the list of answers, one for each command.

```ts setup
type Clock = { now(): number };
const minute = (now: number) => new Date(now + 6 * 3600_000).toISOString().replace(/[-T:]/g, '').slice(0, 12); // Dhaka time
class Redis {
  private data = new Map<string, { value: string; until: number }>();
  tripsLeft = Infinity; // the connection breaks when this reaches 0
  constructor(private clock: Clock) {}
  private live(key: string) { const e = this.data.get(key); if (e && e.until <= this.clock.now()) { this.data.delete(key); return undefined; } return e; }
  private trip() { if (this.tripsLeft <= 0) throw new Error('connection lost'); this.tripsLeft -= 1; }
  private run = {
    incr: (key: string) => { const e = this.live(key) ?? { value: '0', until: Infinity }; e.value = String(Number(e.value) + 1); this.data.set(key, e); return Number(e.value); },
    expire: (key: string, seconds: number, mode?: 'NX') => { const e = this.live(key); if (!e || (mode === 'NX' && e.until !== Infinity)) return 0; e.until = this.clock.now() + seconds * 1000; return 1; },
    set: (key: string, value: string, o: { EX?: number; NX?: boolean } = {}) => { if (o.NX && this.live(key)) return null; this.data.set(key, { value, until: o.EX ? this.clock.now() + o.EX * 1000 : Infinity }); return 'OK' as const; },
  };
  async incr(key: string): Promise<number> { this.trip(); return this.run.incr(key); }
  async expire(key: string, seconds: number, mode?: 'NX'): Promise<number> { this.trip(); return this.run.expire(key, seconds, mode); }
  async set(key: string, value: string, o: { EX?: number; NX?: boolean } = {}): Promise<'OK' | null> { this.trip(); return this.run.set(key, value, o); }
  multi() {
    const queue: (() => unknown)[] = [];
    const block = {
      incr: (key: string) => { queue.push(() => this.run.incr(key)); return block; },
      expire: (key: string, seconds: number, mode?: 'NX') => { queue.push(() => this.run.expire(key, seconds, mode)); return block; },
      set: (key: string, value: string, o: { EX?: number; NX?: boolean } = {}) => { queue.push(() => this.run.set(key, value, o)); return block; },
      exec: async (): Promise<any[]> => { this.trip(); return queue.map((command) => command()); },
    };
    return block;
  }
  keys() { return [...this.data.keys()].filter((k) => this.live(k)); }
  keysWithoutExpiry() { return this.keys().filter((k) => this.live(k)!.until === Infinity); }
}
```

```ts starter
async function allow(redis: Redis, customerId: number, now: number): Promise<boolean> {
  const key = `rate:${customerId}:${minute(now)}`;
  const count = await redis.incr(key);
  await redis.expire(key, 60);
  return count < 60;
}
```

```ts tests
const start = () => { const clock = fakeClock(Date.UTC(2026, 9, 29, 2, 50, 0)); return { clock, redis: new Redis(clock) }; };
test('the 60th request passes and the 61st does not', async () => {
  const { clock, redis } = start(); const answers: boolean[] = [];
  for (let i = 0; i < 62; i += 1) answers.push(await allow(redis, 1, clock.now()));
  assert.deepEqual(answers.slice(58), [true, true, false, false], 'requests 59, 60, 61 and 62');
  assert.deepEqual(redis.keys(), ['rate:1:202610290850']);
});
test('every customer and every minute has a counter of its own', async () => {
  const { clock, redis } = start();
  for (let i = 0; i < 61; i += 1) await allow(redis, 1, clock.now());
  assert.equal(await allow(redis, 2, clock.now()), true, 'customer 2 has sent nothing yet');
  clock.tick(60_000);
  assert.equal(await allow(redis, 1, clock.now()), true, 'customer 1 in the next minute');
});
test('later requests do not restart the clock', async () => {
  const { clock, redis } = start(); await allow(redis, 1, clock.now());
  clock.tick(50_000); await allow(redis, 1, clock.now()); clock.tick(10_001);
  assert.deepEqual(redis.keys(), [], 'keys left 60 seconds after the first request');
});
test('wherever the connection breaks, no counter stays for ever', async () => {
  for (const trips of [0, 1, 2, 3]) {
    const { clock, redis } = start(); redis.tripsLeft = trips;
    await allow(redis, 1, clock.now()).catch(() => {});
    assert.deepEqual(redis.keysWithoutExpiry(), [], `keys without an expiry when the connection breaks after ${trips} command(s)`);
  }
});
```

```ts solution
async function allow(redis: Redis, customerId: number, now: number): Promise<boolean> {
  const key = `rate:${customerId}:${minute(now)}`;
  const [count] = await redis.multi().incr(key).expire(key, 60, 'NX').exec();
  return count <= 60;
}
```

```ts wrong | Sets the expiry in a second call, after the first request only
async function allow(redis: Redis, customerId: number, now: number): Promise<boolean> {
  const key = `rate:${customerId}:${minute(now)}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 60);
  return count <= 60;
}
```

```ts wrong | Sends both together but restarts the clock on every request
async function allow(redis: Redis, customerId: number, now: number): Promise<boolean> {
  const key = `rate:${customerId}:${minute(now)}`;
  const [count] = await redis.multi().incr(key).expire(key, 60).exec();
  return count <= 60;
}
```

hint: `INCR` returns the number **after** adding one. Which number is the last one allowed?
hint: Two commands in two calls leave a gap between them. Put both into one `multi()`.
hint: `EXPIRE key 60 NX` does nothing when the key already has an expiry.
why: Each leaked counter is tiny, and there can be one per customer per minute. They have no TTL, so a `volatile-` eviction policy never removes them either, and the memory of a busy Redis fills with counters of last spring.

## code | flash-sale | Two hundred notebooks, a thousand clicks
see: stock

Finish `buy(redis, db, productId, customer)`. Redis is the gate and PostgreSQL has the final say.

- The counter `stock:{id}` holds the units left. Take one unit with **one** command. Below 0 means sold out: put the unit back and return `'sold out'`.
- Behind the gate, `db.placeOrder(productId, customer)` runs one transaction. It returns `true`, or `false` when the database has no stock left, which is also `'sold out'`.
- If `placeOrder` throws, the unit goes back to the counter and the caller gets the error.
- Otherwise return `'ordered'`.

```ts setup
const wait = async () => { for (let i = 0; i < 3; i += 1) await null; }; // the network
class Redis {
  private numbers = new Map<string, number>();
  async get(key: string): Promise<string | null> { await wait(); const n = this.numbers.get(key); return n === undefined ? null : String(n); }
  async set(key: string, value: number | string): Promise<'OK'> { await wait(); this.numbers.set(key, Number(value)); return 'OK'; }
  async incr(key: string): Promise<number> { await wait(); const n = (this.numbers.get(key) ?? 0) + 1; this.numbers.set(key, n); return n; }
  async decr(key: string): Promise<number> { await wait(); const n = (this.numbers.get(key) ?? 0) - 1; this.numbers.set(key, n); return n; }
}
class Database {
  orders: string[] = []; asked = 0; failFor = new Set<string>();
  constructor(public stock: number) {}
  // BEGIN; UPDATE products SET stock = stock - 1 WHERE id = … AND stock > 0; INSERT INTO orders …; COMMIT
  async placeOrder(productId: number, customer: string): Promise<boolean> {
    this.asked += 1; await wait();
    if (this.failFor.has(customer)) throw new Error('database connection lost');
    if (this.stock <= 0) return false;
    this.stock -= 1; this.orders.push(customer); return true;
  }
}
```

```ts starter
async function buy(redis: Redis, db: Database, productId: number, customer: string): Promise<'ordered' | 'sold out'> {
  const key = `stock:${productId}`;
  const left = Number(await redis.get(key));
  if (left <= 0) return 'sold out';
  await redis.set(key, left - 1);
  await db.placeOrder(productId, customer);
  return 'ordered';
}
```

```ts tests
async function sale(units: number, dbStock = units) { const redis = new Redis(); await redis.set('stock:11', units); return { redis, db: new Database(dbStock) }; }
const count = (list: string[], what: string) => list.filter((x) => x === what).length;
test('1,000 clicks at once sell exactly 200 packs', async () => {
  const { redis, db } = await sale(200);
  const answers = await Promise.all(Array.from({ length: 1000 }, (_, i) => buy(redis, db, 11, `customer ${i}`)));
  assert.deepEqual([count(answers, 'ordered'), count(answers, 'sold out')], [200, 800], 'answers "ordered" and "sold out"');
  assert.equal(db.orders.length, 200, 'orders in PostgreSQL');
});
test('the crowd stops at the gate', async () => {
  const { redis, db } = await sale(200);
  await Promise.all(Array.from({ length: 1000 }, (_, i) => buy(redis, db, 11, `customer ${i}`)));
  assert.equal(db.asked, 200, 'transactions that reached PostgreSQL');
  assert.equal(await redis.get('stock:11'), '0', 'the counter after the sale: put back what you took below zero');
});
test('a failed order gives its unit back to the next customer', async () => {
  const { redis, db } = await sale(1); db.failFor.add('Ayesha');
  await assert.rejects(buy(redis, db, 11, 'Ayesha'), /connection lost/);
  assert.equal(await buy(redis, db, 11, 'Tanvir'), 'ordered', 'the pack that Ayesha did not get');
  assert.deepEqual(db.orders, ['Tanvir']);
});
test('when the counter is wrong, the database decides', async () => {
  const { redis, db } = await sale(5, 2); const answers: string[] = [];
  for (const c of ['A', 'B', 'C', 'D']) answers.push(await buy(redis, db, 11, c));
  assert.deepEqual(answers, ['ordered', 'ordered', 'sold out', 'sold out'], 'Redis says 5 units, PostgreSQL has 2');
});
```

```ts solution
async function buy(redis: Redis, db: Database, productId: number, customer: string): Promise<'ordered' | 'sold out'> {
  const key = `stock:${productId}`;
  const left = await redis.decr(key);
  if (left < 0) {
    await redis.incr(key);
    return 'sold out';
  }
  try {
    return (await db.placeOrder(productId, customer)) ? 'ordered' : 'sold out';
  } catch (error) {
    await redis.incr(key);
    throw error;
  }
}
```

```ts wrong | Ignores what the database answers and trusts the counter
async function buy(redis: Redis, db: Database, productId: number, customer: string): Promise<'ordered' | 'sold out'> {
  const key = `stock:${productId}`;
  if ((await redis.decr(key)) < 0) { await redis.incr(key); return 'sold out'; }
  try { await db.placeOrder(productId, customer); } catch (error) { await redis.incr(key); throw error; }
  return 'ordered';
}
```

```ts wrong | Lets the counter sink below zero, so a returned unit can never be sold
async function buy(redis: Redis, db: Database, productId: number, customer: string): Promise<'ordered' | 'sold out'> {
  const key = `stock:${productId}`;
  if ((await redis.decr(key)) < 0) return 'sold out';
  try { return (await db.placeOrder(productId, customer)) ? 'ordered' : 'sold out'; } catch (error) { await redis.incr(key); throw error; }
}
```

```ts wrong | Loses the unit when the order fails
async function buy(redis: Redis, db: Database, productId: number, customer: string): Promise<'ordered' | 'sold out'> {
  const key = `stock:${productId}`;
  if ((await redis.decr(key)) < 0) { await redis.incr(key); return 'sold out'; }
  return (await db.placeOrder(productId, customer)) ? 'ordered' : 'sold out';
}
```

hint: `GET` and then `SET` is the lost update again. `DECR` reads and writes in one command and tells you the result.
hint: The answer of `DECR` is the number left after your unit. 0 means that you got the last one.
hint: Three ways out of the function need care: below zero, an error from the database, and `false` from the database.
why: Two gaps remain, and both fail on the safe side. A server that dies between `DECR` and the order leaves the counter one too low, and a customer who arrives during a give-back may hear "sold out" a moment too early. You lose a sale and never sell a pack you do not have.
