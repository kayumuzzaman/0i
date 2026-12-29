---
title: Keep four databases telling one story
minutes: 45
goal: Cache a price without serving a wrong one, run a saga with its undo steps, and build a read model that survives redelivered events.
---
A'xoShop's data now lives in several services. A read crosses a cache, an order crosses four databases, and the "My orders" screen is built from events.

## code | cache | Cache the price and survive two admins
see: step-24-invalidation

Write `Catalog`.

- `price(id, now)` returns the price from a cache whose copies live for 3,600,000 ms, reading the database on a miss. Readers that miss the same id at the same time share **one** database read.
- `setPrice(id, cents)` changes the price so that the next reader does not get the old copy.

```ts setup
class Db {
  reads = 0;
  private prices = new Map([['p07', 9000]]);
  private before: Promise<void> | null = null;
  private after: Promise<void> | null = null;
  async read(id: string): Promise<number> {
    this.reads += 1;
    const price = this.prices.get(id)!;
    await null;
    return price;
  }
  async write(id: string, cents: number): Promise<void> {
    const before = this.before, after = this.after;
    this.before = this.after = null;
    await before;
    this.prices.set(id, cents);
    await after;
  }
  /** The next write stalls before (or after) it reaches the table, until you call the function returned. */
  stall(where: 'before' | 'after'): () => void {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    this[where] = gate;
    return release;
  }
}
```

```ts starter
class Catalog {
  constructor(private db: Db) {}
  async price(id: string, now: number): Promise<number> {
    return this.db.read(id);
  }
  async setPrice(id: string, cents: number): Promise<void> {
    await this.db.write(id, cents);
  }
}
```

```ts tests
test('a second view is a hit, and a copy lasts one hour', async () => {
  const db = new Db();
  const shop = new Catalog(db);
  await shop.price('p07', 0);
  await shop.price('p07', 3_599_999);
  assert.equal(db.reads, 1);
  await shop.price('p07', 3_600_000);
  assert.equal(db.reads, 2, 'the copy should have expired');
});
test('500 readers who miss together cost one read', async () => {
  const db = new Db();
  const shop = new Catalog(db);
  const got = await Promise.all(Array.from({ length: 500 }, () => shop.price('p07', 0)));
  assert.equal(db.reads, 1);
  assert.ok(got.every((p) => p === 9000));
});
test('a price change is seen by the next reader', async () => {
  const shop = new Catalog(new Db());
  await shop.price('p07', 0);
  await shop.setPrice('p07', 7000);
  assert.equal(await shop.price('p07', 1), 7000);
});
test('an admin who stalls after writing cannot put an old price back', async () => {
  const db = new Db();
  const shop = new Catalog(db);
  const release = db.stall('after');
  const first = shop.setPrice('p07', 7000);
  await shop.setPrice('p07', 6500);
  release();
  await first;
  assert.equal(await shop.price('p07', 1), 6500);
});
test('a reader who arrives during a write cannot leave the old price behind', async () => {
  const db = new Db();
  const shop = new Catalog(db);
  const release = db.stall('before');
  const change = shop.setPrice('p07', 7000);
  await shop.price('p07', 1);
  release();
  await change;
  assert.equal(await shop.price('p07', 2), 7000);
});
```

```ts solution
class Catalog {
  private copies = new Map<string, { cents: number; until: number }>();
  private loading = new Map<string, Promise<number>>();
  constructor(private db: Db) {}

  async price(id: string, now: number): Promise<number> {
    const copy = this.copies.get(id);
    if (copy && now < copy.until) return copy.cents;
    let load = this.loading.get(id);
    if (!load) {
      load = this.db.read(id).then((cents) => {
        this.copies.set(id, { cents, until: now + 3_600_000 });
        this.loading.delete(id);
        return cents;
      });
      this.loading.set(id, load);
    }
    return load;
  }

  async setPrice(id: string, cents: number): Promise<void> {
    await this.db.write(id, cents);
    this.copies.delete(id);
  }
}
```

```ts wrong | Writes the new value into the cache
class Catalog {
  private copies = new Map<string, { cents: number; until: number }>();
  private loading = new Map<string, Promise<number>>();
  constructor(private db: Db) {}
  async price(id: string, now: number): Promise<number> {
    const copy = this.copies.get(id);
    if (copy && now < copy.until) return copy.cents;
    let load = this.loading.get(id);
    if (!load) {
      load = this.db.read(id).then((cents) => { this.copies.set(id, { cents, until: now + 3_600_000 }); this.loading.delete(id); return cents; });
      this.loading.set(id, load);
    }
    return load;
  }
  async setPrice(id: string, cents: number): Promise<void> {
    await this.db.write(id, cents);
    this.copies.set(id, { cents, until: 3_600_000 });
  }
}
```

```ts wrong | Deletes the copy before writing the database
class Catalog {
  private copies = new Map<string, { cents: number; until: number }>();
  private loading = new Map<string, Promise<number>>();
  constructor(private db: Db) {}
  async price(id: string, now: number): Promise<number> {
    const copy = this.copies.get(id);
    if (copy && now < copy.until) return copy.cents;
    let load = this.loading.get(id);
    if (!load) {
      load = this.db.read(id).then((cents) => { this.copies.set(id, { cents, until: now + 3_600_000 }); this.loading.delete(id); return cents; });
      this.loading.set(id, load);
    }
    return load;
  }
  async setPrice(id: string, cents: number): Promise<void> {
    this.copies.delete(id);
    await this.db.write(id, cents);
  }
}
```

hint: Keep a second map of reads that are in progress, holding their promises.
hint: Write the database first, then delete. A delete carries no value, so a late one does no harm.
why: A rare race remains: a slow read that started before the write can store the old row afterwards. That, and every writer that forgets to delete, is why each copy also expires.

## code | saga | Undo an order that cannot finish
see: step-25-saga

Write `runSaga(steps)`. Run each step's `run` in order. If one throws, undo the steps that had succeeded, newest first. An undo may throw: try it up to 3 times. If it still fails, carry on with the older undos and report the step's name in `stuck`.

Return `{ status, stuck }`, where `status` is `'confirmed'` or `'canceled'`.

```ts setup
interface Step { name: string; run: () => void; undo: () => void }
interface Result { status: 'confirmed' | 'canceled'; stuck: string[] }
```

```ts starter
function runSaga(steps: Step[]): Result {
  for (const step of steps) step.run();
  return { status: 'confirmed', stuck: [] };
}
```

```ts tests
const log: string[] = [];
const step = (name: string, fail: 'run' | number | null = null): Step => {
  let undoFailures = typeof fail === 'number' ? fail : 0;
  return {
    name,
    run: () => { if (fail === 'run') throw new Error(`${name} failed`); log.push(name); },
    undo: () => { if (undoFailures > 0) { undoFailures -= 1; throw new Error('busy'); } log.push(`undo ${name}`); },
  };
};
const go = (steps: Step[]) => { log.length = 0; return runSaga(steps); };
test('all steps succeeding confirms the order', () => {
  assert.deepEqual(go([step('reserve'), step('book'), step('capture')]), { status: 'confirmed', stuck: [] });
  assert.deepEqual(log, ['reserve', 'book', 'capture']);
});
test('a failed capture undoes what was done, newest first, and no more', () => {
  assert.deepEqual(go([step('reserve'), step('book'), step('capture', 'run')]), { status: 'canceled', stuck: [] });
  assert.deepEqual(log, ['reserve', 'book', 'undo book', 'undo reserve']);
});
test('an undo that fails twice succeeds on the third try', () => {
  assert.deepEqual(go([step('reserve', 2), step('book', 'run')]).stuck, []);
  assert.deepEqual(log, ['reserve', 'undo reserve']);
});
test('a stuck undo is reported and the older ones still run', () => {
  assert.deepEqual(go([step('reserve'), step('book', 3), step('capture', 'run')]), { status: 'canceled', stuck: ['book'] });
  assert.deepEqual(log, ['reserve', 'book', 'undo reserve']);
});
```

```ts solution
function runSaga(steps: Step[]): Result {
  const done: Step[] = [];
  try {
    for (const step of steps) {
      step.run();
      done.push(step);
    }
    return { status: 'confirmed', stuck: [] };
  } catch {
    const stuck: string[] = [];
    for (const step of done.reverse()) {
      let undone = false;
      for (let attempt = 0; attempt < 3 && !undone; attempt += 1) {
        try {
          step.undo();
          undone = true;
        } catch {
          // try again
        }
      }
      if (!undone) stuck.push(step.name);
    }
    return { status: 'canceled', stuck };
  }
}
```

```ts wrong | Lets a failed undo stop the rest
function runSaga(steps: Step[]): Result {
  const done: Step[] = [];
  try {
    for (const step of steps) { step.run(); done.push(step); }
    return { status: 'confirmed', stuck: [] };
  } catch {
    for (const step of done.reverse()) {
      try { step.undo(); } catch { return { status: 'canceled', stuck: [step.name] }; }
    }
    return { status: 'canceled', stuck: [] };
  }
}
```

```ts wrong | Undoes every step, including the ones that never ran
function runSaga(steps: Step[]): Result {
  try {
    for (const step of steps) step.run();
    return { status: 'confirmed', stuck: [] };
  } catch {
    const stuck: string[] = [];
    for (const step of [...steps].reverse()) {
      let ok = false;
      for (let i = 0; i < 3 && !ok; i += 1) { try { step.undo(); ok = true; } catch { /* again */ } }
      if (!ok) stuck.push(step.name);
    }
    return { status: 'canceled', stuck };
  }
}
```

hint: Push a step onto a list only after its `run` returns. That list, reversed, is what to undo.
why: There is no rollback across four databases, only new actions that cancel earlier ones. What cannot be undone by retrying needs a person, so it has to be reported rather than swallowed.

## code | projection | Fold events that may arrive twice
see: step-27-cqrs

Write `project(table, event)`, which keeps one row per order for "My orders". `placed` creates the row with status `pending`, `confirmed`, `shipped` and `canceled` set the status. The broker redelivers: an event seen before, or an older one arriving late, must not move a row backwards. The order of progress is `pending`, `confirmed`, `shipped`, and `canceled` is final. Different services publish these events, so one can also arrive before `placed`: keep it, and let `placed` fill in the total when it comes.

```ts setup
type Status = 'pending' | 'confirmed' | 'shipped' | 'canceled';
interface Event { type: 'placed' | 'confirmed' | 'shipped' | 'canceled'; order: string; totalCents?: number }
type Table = Map<string, { status: Status; totalCents: number }>;
```

```ts starter
function project(table: Table, event: Event): void {
  const status = event.type === 'placed' ? 'pending' : event.type;
  table.set(event.order, { status, totalCents: event.totalCents ?? 0 });
}
```

```ts tests
const fold = (...types: Event['type'][]) => {
  const table: Table = new Map();
  for (const type of types) project(table, { type, order: 'o-1', totalCents: type === 'placed' ? 9000 : undefined });
  return table.get('o-1');
};
test('events move the row forward and keep the total', () => {
  assert.deepEqual(fold('placed', 'confirmed', 'shipped'), { status: 'shipped', totalCents: 9000 });
});
test('a redelivered placed event does not reset a confirmed order', () => {
  assert.deepEqual(fold('placed', 'confirmed', 'placed'), { status: 'confirmed', totalCents: 9000 });
});
test('a late confirmed event does not undo shipped', () => {
  assert.equal(fold('placed', 'confirmed', 'shipped', 'confirmed')!.status, 'shipped');
});
test('canceled is final', () => {
  assert.equal(fold('placed', 'canceled', 'confirmed', 'shipped')!.status, 'canceled');
});
test('an event that arrives before placed is kept', () => {
  assert.deepEqual(fold('canceled', 'placed'), { status: 'canceled', totalCents: 9000 });
  assert.deepEqual(fold('confirmed', 'placed', 'shipped'), { status: 'shipped', totalCents: 9000 });
});
```

```ts solution
function project(table: Table, event: Event): void {
  const rank = { pending: 0, confirmed: 1, shipped: 2, canceled: 3 };
  const status: Status = event.type === 'placed' ? 'pending' : event.type;
  const row = table.get(event.order) ?? { status: 'pending', totalCents: 0 };
  if (event.type === 'placed') row.totalCents = event.totalCents ?? 0;
  if (rank[status] > rank[row.status]) row.status = status;
  table.set(event.order, row);
}
```

```ts wrong | Guards only the placed event
function project(table: Table, event: Event): void {
  const row = table.get(event.order);
  if (event.type === 'placed') {
    if (!row) table.set(event.order, { status: 'pending', totalCents: event.totalCents ?? 0 });
    return;
  }
  if (row) row.status = event.type;
}
```

```ts wrong | Drops any event that arrives before placed, so a canceled order stays pending
function project(table: Table, event: Event): void {
  const row = table.get(event.order);
  if (event.type === 'placed') {
    if (!row) table.set(event.order, { status: 'pending', totalCents: event.totalCents ?? 0 });
    return;
  }
  const rank = { pending: 0, confirmed: 1, shipped: 2, canceled: 3 };
  if (row && rank[event.type] > rank[row.status]) row.status = event.type;
}
```

hint: Give each status a number, and only ever move to a higher one.
hint: When the row is missing, create it from whatever event came first.
why: A projection is rebuilt and redelivered, so its handler has to give the same rows however many times it sees an event.

## number | fanout | Count what the read model saves
see: step-27-cqrs

A loyal customer has 40 orders. Without a read model the screen makes three service calls for each. Separately, the catalog serves 50,000 product views across 200 products, and no copy expires during them.

field: Calls for one visit to "My orders" without a read model || 120 || 0 || calls
field: Database reads for the 50,000 views with cache-aside || 200 || 0 || reads
field: Cache hit rate || 99.6 || 0.1% || %

hint: Only the first view of each product misses.
why: Both patterns trade a copy for many repeated reads, and both then owe a rule for when the copy is out of date.
