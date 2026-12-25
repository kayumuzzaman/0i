---
title: Sell one saree once
minutes: 45
goal: Make two buyers oversell on purpose, then write checkouts that survive every possible timing, every deadlock and every serialization failure.
---
Races are hard to test because they depend on timing. Here you control the timing. The provided `Shop` behaves like PostgreSQL at the default level: a statement sees committed data, an `UPDATE` locks its row until the transaction ends, a second writer waits and then checks its condition again on the new row.

## code | break-it | Find the timing that oversells
see: lost-update

`buyNaively` is the checkout from the chapter. It has a transaction, and one saree is left (product 8, stock 1). Return a timeline that makes **both** buyers order it.

A timeline is a list of `'A'` and `'B'`. Each letter lets that buyer run one statement: begin, read, write, insert the order, commit. When your list ends, A runs its remaining statements, and then B runs its own.

```ts setup
type Buyer = 'A' | 'B';
let committed = { stock: 1, orders: 0 };
let lockedBy: Buyer | null = null;

function* buyNaively(me: Buyer): Generator<string, string> {
  yield 'BEGIN';
  const seen = committed.stock;
  yield `SELECT stock (reads ${seen})`;
  if (seen < 1) { yield 'ROLLBACK'; return 'sold out'; }
  while (lockedBy && lockedBy !== me) yield 'waits for the row lock';
  lockedBy = me;
  yield `UPDATE stock = ${seen - 1}`;
  yield 'INSERT order';
  committed = { stock: seen - 1, orders: committed.orders + 1 };
  lockedBy = null;
  yield 'COMMIT';
  return 'bought';
}

// Plays a timeline. Then A runs to the end, and after A, B does. Returns what the shop ends up with.
function play(timeline: Buyer[]): { stock: number; orders: number; log: string[] } {
  committed = { stock: 1, orders: 0 }; lockedBy = null;
  const run = { A: buyNaively('A'), B: buyNaively('B') };
  const log: string[] = [];
  const step = (who: Buyer) => { const s = run[who].next(); if (!s.done) log.push(`${who}> ${s.value}`); return !s.done; };
  for (const who of timeline) step(who);
  const finish = (who: Buyer) => { while (step(who) && !log[log.length - 1].includes('waits')); };
  finish('A'); finish('B'); finish('A'); // A goes twice, in case it had to wait for B's lock
  return { ...committed, log };
}
```

```ts starter
function timeline(): Buyer[] {
  // A runs its five statements, then B runs. Nothing goes wrong here.
  return ['A', 'A', 'A', 'A', 'A', 'B', 'B', 'B'];
}
```

```ts tests
test('the timeline holds only A and B, at most 20 of them', () => {
  const t = timeline();
  assert.ok(t.length <= 20 && t.every((x) => x === 'A' || x === 'B'));
});
test('two orders exist for one saree', () => {
  const end = play(timeline());
  console.log(end.log.join('\n'));
  assert.equal(end.orders, 2, 'orders at the end (the log below shows who ran what, and when)');
});
test('the stock still looks right, which is why nobody notices', () => {
  const end = play(timeline());
  assert.ok(end.orders === 2 && end.stock === 0, `orders ${end.orders}, stock ${end.stock}`);
});
```

```ts solution
function timeline(): Buyer[] {
  // Both have read "1" before either of them writes.
  return ['A', 'A', 'B', 'B', 'A', 'A', 'A', 'B', 'B', 'B'];
}
```

```ts wrong | Overlaps only the two BEGINs, and thinks that this is enough
function timeline(): Buyer[] {
  return ['A', 'B'];
}
```

```ts wrong | Lets B read only after A has committed
function timeline(): Buyer[] {
  return ['A', 'A', 'A', 'B', 'A', 'A', 'B', 'B', 'B', 'B'];
}
```

hint: Look at the log. At which moment does each buyer read the stock?
hint: Both must run `SELECT stock` before the first of them commits.
why: `BEGIN` and `COMMIT` were there all along. They made each checkout all or nothing, and did nothing about the number that went stale between the read and the write. In production this timing needs two clicks a few milliseconds apart, which a sale gives you for free.

## code | sell-once | Write a checkout for every timing
see: fix-atomic

Write `checkout(tx, productId, quantity)`. It returns `'ordered'` or `'sold out'`, and it ends its own transaction in both cases.

Every statement is awaited:

- `tx.begin()`, `tx.commit()`, `tx.rollback()`
- `tx.select(id)` returns the stock, and takes no lock
- `tx.selectForUpdate(id)` locks the row first, then returns the stock
- `tx.take(id, quantity)` is `UPDATE products SET stock = stock - quantity WHERE id = …`
- `tx.takeIfEnough(id, quantity)` is the same with `AND stock >= quantity`. Both return the row count.
- `tx.insertOrder(id, quantity)`

The table has `CHECK (stock >= 0)`. A customer must never see its error. The tests run two buyers through **every** possible order of statements.

```ts setup
class PgError extends Error { constructor(public code: string, message: string) { super(message); } }
class Shop {
  stock = new Map<number, number>(); orders: { id: number; quantity: number }[] = []; locks = new Map<number, Tx>();
  constructor(stock: Record<number, number>) { for (const id in stock) this.stock.set(Number(id), stock[id]); }
}
// One session. Each statement stops until the scheduler lets it run.
class Tx {
  private mine = new Map<number, number>(); private rows: { id: number; quantity: number }[] = []; private failed = false;
  open = false; wake: (() => void) | null = null; needs: number | null = null;
  constructor(public shop: Shop, private changed: () => void) {}
  private async turn(lock: number | null = null) { this.needs = lock; await new Promise<void>((go) => { this.wake = go; this.changed(); }); if (lock !== null && this.open) this.shop.locks.set(lock, this); }
  canRun() { const owner = this.needs === null ? undefined : this.shop.locks.get(this.needs); return this.wake !== null && (!owner || owner === this); }
  private check() { if (!this.open) throw new Error('call tx.begin() first'); if (this.failed) throw new PgError('25P02', 'current transaction is aborted, commands ignored until end of transaction block'); }
  private read(id: number) { return this.mine.get(id) ?? this.shop.stock.get(id) ?? 0; }
  private end() { for (const [id, tx] of this.shop.locks) if (tx === this) this.shop.locks.delete(id); this.open = false; this.failed = false; this.mine.clear(); this.rows = []; }
  async begin() { await this.turn(); this.open = true; }
  async commit() { await this.turn(); if (this.open && !this.failed) { this.mine.forEach((v, id) => this.shop.stock.set(id, v)); this.shop.orders.push(...this.rows); } this.end(); }
  async rollback() { await this.turn(); this.end(); }
  async select(id: number) { await this.turn(); this.check(); return this.read(id); }
  async selectForUpdate(id: number) { await this.turn(id); this.check(); return this.read(id); }
  async take(id: number, quantity: number) { await this.turn(id); this.check(); const left = this.read(id) - quantity; if (left < 0) { this.failed = true; throw new PgError('23514', 'violates check constraint "products_stock_check"'); } this.mine.set(id, left); return 1; }
  async takeIfEnough(id: number, quantity: number) { await this.turn(id); this.check(); if (this.read(id) < quantity) return 0; this.mine.set(id, this.read(id) - quantity); return 1; }
  async insertOrder(id: number, quantity: number) { await this.turn(); this.check(); this.rows.push({ id, quantity }); }
}
// Runs the buyers together, following `choices` whenever more than one of them could go next.
async function race(shop: Shop, buyers: ((tx: Tx) => Promise<string>)[], choices: number[]) {
  let ping = () => {}; const taken: { pick: number; of: number }[] = []; const results: string[] = buyers.map(() => '');
  const changed = () => ping(); let running = buyers.length;
  const txs = buyers.map(() => new Tx(shop, changed)); const over = buyers.map(() => false);
  buyers.forEach((b, i) => { b(txs[i]).then((r) => { results[i] = r; }, (e) => { results[i] = `error: ${e.message}`; }).finally(() => { over[i] = true; running -= 1; ping(); }); });
  for (let guard = 0; guard < 200; guard += 1) {
    while (!txs.every((t, i) => over[i] || t.wake)) await new Promise<void>((r) => { ping = r; });
    if (!running) break;
    const ready = txs.filter((t, i) => !over[i] && t.canRun()); if (!ready.length) { results.push('the other buyer waits for ever'); break; }
    const pick = ready.length > 1 ? choices[taken.length] ?? 0 : 0; if (ready.length > 1) taken.push({ pick, of: ready.length });
    const go = ready[pick].wake!; ready[pick].wake = null; go();
  }
  txs.forEach((t, i) => { if (t.open) results[i] += ', but left its transaction open'; });
  return { results, taken };
}
// Every possible timing of two buyers, one after the other.
async function everyTiming(make: () => Shop, buyers: ((tx: Tx) => Promise<string>)[], look: (shop: Shop, results: string[]) => void) {
  let choices: number[] = []; let runs = 0;
  for (;;) {
    const shop = make(); const { results, taken } = await race(shop, buyers, choices); runs += 1; look(shop, results);
    const next = taken.map((t) => t.pick); let i = taken.length - 1;
    while (i >= 0 && taken[i].pick + 1 >= taken[i].of) i -= 1;
    if (i < 0) return runs;
    choices = [...next.slice(0, i), taken[i].pick + 1];
  }
}
```

```ts starter
async function checkout(tx: Tx, productId: number, quantity: number): Promise<string> {
  await tx.begin();
  const stock = await tx.select(productId);
  if (stock < quantity) {
    await tx.rollback();
    return 'sold out';
  }
  await tx.take(productId, quantity);
  await tx.insertOrder(productId, quantity);
  await tx.commit();
  return 'ordered';
}
```

```ts tests
const sorted = (r: string[]) => [...r].sort();
test('one buyer gets the last saree, and the order is stored', async () => {
  await everyTiming(() => new Shop({ 8: 1 }), [(tx) => checkout(tx, 8, 1)], (shop, results) => {
    assert.deepEqual(results, ['ordered']);
    assert.equal(shop.stock.get(8), 0, 'stock after the sale');
    assert.deepEqual(shop.orders, [{ id: 8, quantity: 1 }]);
  });
});
test('two buyers, one saree: one order in every timing', async () => {
  const buy = (tx: Tx) => checkout(tx, 8, 1);
  const runs = await everyTiming(() => new Shop({ 8: 1 }), [buy, buy], (shop, results) => {
    assert.deepEqual(sorted(results), ['ordered', 'sold out'], 'what the two customers saw');
    assert.equal(shop.orders.length, 1, 'orders for one saree');
    assert.equal(shop.stock.get(8), 0);
  });
  console.log(`${runs} timings tried`);
});
test('the stock and the order become permanent in the same COMMIT', async () => {
  const saved: number[] = [];
  await everyTiming(() => new Shop({ 8: 1 }), [(tx) => {
    const commit = tx.commit.bind(tx);
    tx.commit = async () => { await commit(); saved.push(tx.shop.stock.get(8)! + tx.shop.orders.length); };
    return checkout(tx, 8, 1);
  }], () => {});
  assert.ok(saved.every((sarees) => sarees === 1), 'after one of your COMMITs the saree was off the shelf without an order, or ordered and still on the shelf: a crash at that moment would leave it so');
});
test('four bottles and three bottles, five in stock', async () => {
  await everyTiming(() => new Shop({ 10: 5 }), [(tx) => checkout(tx, 10, 4), (tx) => checkout(tx, 10, 3)], (shop, results) => {
    assert.deepEqual(sorted(results), ['ordered', 'sold out']);
    const sold = shop.orders.reduce((n, o) => n + o.quantity, 0);
    assert.equal(sold + shop.stock.get(10)!, 5, 'bottles sold plus bottles left');
  });
});
test('enough for both: nobody is turned away', async () => {
  await everyTiming(() => new Shop({ 10: 75 }), [(tx) => checkout(tx, 10, 4), (tx) => checkout(tx, 10, 1)], (shop, results) => {
    assert.deepEqual(results, ['ordered', 'ordered']);
    assert.equal(shop.stock.get(10), 70);
  });
});
```

```ts solution
async function checkout(tx: Tx, productId: number, quantity: number): Promise<string> {
  await tx.begin();
  const rows = await tx.takeIfEnough(productId, quantity);
  if (rows === 0) {
    await tx.rollback();
    return 'sold out';
  }
  await tx.insertOrder(productId, quantity);
  await tx.commit();
  return 'ordered';
}
```

```ts wrong | Uses the guarded UPDATE but never looks at the row count
async function checkout(tx: Tx, productId: number, quantity: number): Promise<string> {
  await tx.begin();
  const stock = await tx.select(productId);
  if (stock < quantity) { await tx.rollback(); return 'sold out'; }
  await tx.takeIfEnough(productId, quantity);
  await tx.insertOrder(productId, quantity);
  await tx.commit();
  return 'ordered';
}
```

```ts wrong | Commits the stock first and writes the order in a second transaction
async function checkout(tx: Tx, productId: number, quantity: number): Promise<string> {
  await tx.begin();
  const rows = await tx.takeIfEnough(productId, quantity);
  await tx.commit();
  if (rows === 0) return 'sold out';
  await tx.begin();
  await tx.insertOrder(productId, quantity);
  await tx.commit();
  return 'ordered';
}
```

```ts wrong | Returns without ending the transaction, so the row stays locked
async function checkout(tx: Tx, productId: number, quantity: number): Promise<string> {
  await tx.begin();
  const stock = await tx.selectForUpdate(productId);
  if (stock < quantity) return 'sold out';
  await tx.take(productId, quantity);
  await tx.insertOrder(productId, quantity);
  await tx.commit();
  return 'ordered';
}
```

hint: The starter fails with the `CHECK` error in some timings, because the second `take` runs on a row that has changed since the read.
hint: You can put the check inside the write and read the row count, or lock the row before you read it. Both pass.
hint: `'sold out'` is a normal answer. It still has to end the transaction.
why: Both fixes work for the same reason: the check happens while you hold the row lock. The guarded update holds it for the shortest time, so it is the one for a sale. `FOR UPDATE` is for decisions that need code between the read and the write.

## code | two-carts | Stop two carts from blocking each other
see: deadlock

A cart holds several products. This `checkoutCart(tx, lines)` takes them in the order the customer added them. When one cart holds the saree (8) and then the tea (9), and another holds the tea and then the saree, some timings end in `deadlock detected`.

Fix it, and fix a second fault: when a later line is sold out, the customer must get `'sold out'` and **nothing** may be taken or ordered. Do not catch the deadlock error here. Make it impossible.

```ts setup
class PgError extends Error { constructor(public code: string, message: string) { super(message); } }
type Line = { id: number; quantity: number };
class Shop {
  stock = new Map<number, number>(); orders: Line[] = []; locks = new Map<number, Tx>();
  constructor(stock: Record<number, number>) { for (const id in stock) this.stock.set(Number(id), stock[id]); }
}
class Tx {
  private mine = new Map<number, number>(); private rows: Line[] = []; private failed = false; private kill = false;
  open = false; wake: (() => void) | null = null; needs: number | null = null;
  constructor(public shop: Shop, private changed: () => void) {}
  private async turn(lock: number | null = null) {
    this.needs = lock; await new Promise<void>((go) => { this.wake = go; this.changed(); });
    if (this.kill) { this.kill = false; this.failed = true; for (const [id, tx] of this.shop.locks) if (tx === this) this.shop.locks.delete(id); throw new PgError('40P01', 'deadlock detected'); }
    if (lock !== null && this.open) this.shop.locks.set(lock, this);
  }
  abort() { this.kill = true; }
  blocked() { const owner = this.needs === null ? undefined : this.shop.locks.get(this.needs); return !!owner && owner !== this; }
  private check() { if (!this.open) throw new Error('call tx.begin() first'); if (this.failed) throw new PgError('25P02', 'current transaction is aborted, commands ignored until end of transaction block'); }
  private read(id: number) { return this.mine.get(id) ?? this.shop.stock.get(id) ?? 0; }
  private end() { for (const [id, tx] of this.shop.locks) if (tx === this) this.shop.locks.delete(id); this.open = false; this.failed = false; this.mine.clear(); this.rows = []; }
  async begin() { await this.turn(); this.open = true; }
  async commit() { await this.turn(); if (this.open && !this.failed) { this.mine.forEach((v, id) => this.shop.stock.set(id, v)); this.shop.orders.push(...this.rows); } this.end(); }
  async rollback() { await this.turn(); this.end(); }
  async takeIfEnough(id: number, quantity: number) { await this.turn(id); this.check(); if (this.read(id) < quantity) return 0; this.mine.set(id, this.read(id) - quantity); return 1; }
  async insertLine(id: number, quantity: number) { await this.turn(); this.check(); this.rows.push({ id, quantity }); }
}
async function race(shop: Shop, buyers: ((tx: Tx) => Promise<string>)[], choices: number[]) {
  let ping = () => {}; const taken: { pick: number; of: number }[] = []; const results: string[] = buyers.map(() => '');
  let running = buyers.length; const txs = buyers.map(() => new Tx(shop, () => ping())); const over = buyers.map(() => false);
  buyers.forEach((b, i) => { b(txs[i]).then((r) => { results[i] = r; }, (e) => { results[i] = `error: ${e.message}`; }).finally(() => { over[i] = true; running -= 1; ping(); }); });
  for (let guard = 0; guard < 300; guard += 1) {
    while (!txs.every((t, i) => over[i] || t.wake)) await new Promise<void>((r) => { ping = r; });
    if (!running) break;
    const live = txs.filter((_, i) => !over[i]); let ready = live.filter((t) => !t.blocked());
    if (!ready.length) { if (live.length < 2) { results.push('the other buyer waits for ever'); break; } live[live.length - 1].abort(); ready = [live[live.length - 1]]; }
    const pick = ready.length > 1 ? choices[taken.length] ?? 0 : 0; if (ready.length > 1) taken.push({ pick, of: ready.length });
    const go = ready[pick].wake!; ready[pick].wake = null; go();
  }
  txs.forEach((t, i) => { if (t.open) results[i] += ', but left its transaction open'; });
  return { results, taken };
}
async function everyTiming(make: () => Shop, buyers: ((tx: Tx) => Promise<string>)[], look: (shop: Shop, results: string[]) => void) {
  let choices: number[] = [];
  for (;;) {
    const shop = make(); const { results, taken } = await race(shop, buyers, choices); look(shop, results);
    let i = taken.length - 1; while (i >= 0 && taken[i].pick + 1 >= taken[i].of) i -= 1;
    if (i < 0) return;
    choices = [...taken.slice(0, i).map((t) => t.pick), taken[i].pick + 1];
  }
}
```

```ts starter
async function checkoutCart(tx: Tx, lines: Line[]): Promise<string> {
  await tx.begin();
  for (const line of lines) {
    const rows = await tx.takeIfEnough(line.id, line.quantity);
    if (rows === 1) await tx.insertLine(line.id, line.quantity);
  }
  await tx.commit();
  return 'ordered';
}
```

```ts tests
const cart = (...ids: number[]) => ids.map((id) => ({ id, quantity: 1 }));
test('opposite carts never deadlock, in any timing', async () => {
  await everyTiming(() => new Shop({ 8: 5, 9: 120 }), [(tx) => checkoutCart(tx, cart(8, 9)), (tx) => checkoutCart(tx, cart(9, 8))], (shop, results) => {
    assert.deepEqual(results, ['ordered', 'ordered']);
    assert.deepEqual([shop.stock.get(8), shop.stock.get(9)], [3, 118]);
  });
});
test('carts of different sizes never deadlock either', async () => {
  await everyTiming(() => new Shop({ 9: 5, 10: 5, 11: 5 }), [(tx) => checkoutCart(tx, cart(10, 9)), (tx) => checkoutCart(tx, cart(9, 11, 10))], (_shop, results) => {
    assert.deepEqual(results, ['ordered', 'ordered']);
  });
});
test('a sold-out line cancels the whole cart', async () => {
  await everyTiming(() => new Shop({ 8: 1, 9: 120, 15: 0 }), [(tx) => checkoutCart(tx, cart(9, 15, 8))], (shop, results) => {
    assert.deepEqual(results, ['sold out']);
    assert.deepEqual([shop.stock.get(8), shop.stock.get(9)], [1, 120], 'stock of the products that were available');
    assert.deepEqual(shop.orders, [], 'order lines after a sold-out cart');
  });
});
test('two carts want the last saree: one order, and the other cart leaves the tea alone', async () => {
  await everyTiming(() => new Shop({ 8: 1, 9: 120 }), [(tx) => checkoutCart(tx, cart(9, 8)), (tx) => checkoutCart(tx, cart(8, 9))], (shop, results) => {
    assert.deepEqual([...results].sort(), ['ordered', 'sold out']);
    assert.deepEqual([shop.stock.get(8), shop.stock.get(9)], [0, 119]);
  });
});
test('the cart on the customer\'s screen keeps its order', async () => {
  const lines = cart(9, 8);
  await everyTiming(() => new Shop({ 8: 1, 9: 1 }), [(tx) => checkoutCart(tx, lines)], () => {});
  assert.deepEqual(lines.map((l) => l.id), [9, 8], 'sort a copy, because sort() changes the array you were given');
});
test('an order has one line for each product', async () => {
  await everyTiming(() => new Shop({ 8: 5, 9: 5 }), [(tx) => checkoutCart(tx, cart(9, 8))], (shop) => {
    assert.equal(shop.orders.length, 2, 'the stock went down, and the order lines are missing');
  });
});
```

```ts solution
async function checkoutCart(tx: Tx, lines: Line[]): Promise<string> {
  const inOrder = [...lines].sort((a, b) => a.id - b.id);
  await tx.begin();
  for (const line of inOrder) {
    const rows = await tx.takeIfEnough(line.id, line.quantity);
    if (rows === 0) {
      await tx.rollback();
      return 'sold out';
    }
    await tx.insertLine(line.id, line.quantity);
  }
  await tx.commit();
  return 'ordered';
}
```

```ts wrong | Calls sort() without saying what to compare, so the lines stay in the customer's order
async function checkoutCart(tx: Tx, lines: Line[]): Promise<string> {
  await tx.begin();
  for (const line of [...lines].sort()) {
    if ((await tx.takeIfEnough(line.id, line.quantity)) === 0) { await tx.rollback(); return 'sold out'; }
    await tx.insertLine(line.id, line.quantity);
  }
  await tx.commit();
  return 'ordered';
}
```

```ts wrong | Sorts the customer's own list and not a copy
async function checkoutCart(tx: Tx, lines: Line[]): Promise<string> {
  await tx.begin();
  for (const line of lines.sort((a, b) => a.id - b.id)) {
    if ((await tx.takeIfEnough(line.id, line.quantity)) === 0) { await tx.rollback(); return 'sold out'; }
    await tx.insertLine(line.id, line.quantity);
  }
  await tx.commit();
  return 'ordered';
}
```

```ts wrong | Commits what it already has when a line is sold out
async function checkoutCart(tx: Tx, lines: Line[]): Promise<string> {
  await tx.begin();
  for (const line of [...lines].sort((a, b) => a.id - b.id)) {
    if ((await tx.takeIfEnough(line.id, line.quantity)) === 0) { await tx.commit(); return 'sold out'; }
    await tx.insertLine(line.id, line.quantity);
  }
  await tx.commit();
  return 'ordered';
}
```

hint: Two carts can only block each other when each holds a row that the other one wants. What if everybody takes rows in the same order?
hint: Sort a copy of the lines by product id before the loop.
hint: A row count of 0 on any line means `ROLLBACK`, which gives back every line taken before it.
why: The rule has to hold for all the code that updates `products`, not only for the checkout. One stock-correction script that goes through products by name brings the deadlocks back, which is why the next task exists.

## code | retry | Retry what may be retried
see: rc-rr

Some errors mean "run the whole transaction again": a serialization failure (`40001`) and a deadlock (`40P01`). Others, such as a broken `CHECK` (`23514`), will fail again however often you try.

Write `inTransaction(db, work, attempts)`:

- each attempt sends `BEGIN`, awaits `work()`, sends `COMMIT`, and returns what `work` returned,
- on **any** error, from `work` or from `COMMIT`, it sends `ROLLBACK`,
- after a retryable error it starts again, for at most `attempts` attempts in total,
- otherwise, or when the attempts are used up, it throws the original error.

```ts setup
class PgError extends Error { constructor(public code: string, message: string) { super(message); } }
// Records every statement. `failCommit` lists errors that the next COMMITs give back.
class Db {
  log: string[] = []; failCommit: PgError[] = [];
  async query(sql: string) {
    this.log.push(sql);
    if (sql === 'COMMIT') { const e = this.failCommit.shift(); if (e) throw e; }
  }
}
const conflict = () => new PgError('40001', 'could not serialize access due to concurrent update');
const deadlock = () => new PgError('40P01', 'deadlock detected');
const soldOut = () => new PgError('23514', 'violates check constraint "products_stock_check"');
```

```ts starter
async function inTransaction<T>(db: Db, work: () => Promise<T>, attempts = 3): Promise<T> {
  await db.query('BEGIN');
  const result = await work();
  await db.query('COMMIT');
  return result;
}
```

```ts tests
test('a transaction that works runs once', async () => {
  const db = new Db();
  assert.equal(await inTransaction(db, async () => 'order 1031'), 'order 1031');
  assert.deepEqual(db.log, ['BEGIN', 'COMMIT']);
});
test('a serialization failure runs the whole transaction again', async () => {
  const db = new Db(); let runs = 0;
  const result = await inTransaction(db, async () => { runs += 1; await db.query(`SELECT stock, run ${runs}`); if (runs === 1) throw conflict(); return runs; });
  assert.equal(result, 2);
  assert.deepEqual(db.log, ['BEGIN', 'SELECT stock, run 1', 'ROLLBACK', 'BEGIN', 'SELECT stock, run 2', 'COMMIT'], 'every statement that was sent');
});
test('a deadlock is retried too', async () => {
  const db = new Db(); let runs = 0;
  assert.equal(await inTransaction(db, async () => { runs += 1; if (runs < 3) throw deadlock(); return 'done'; }), 'done');
  assert.equal(runs, 3);
});
test('a failure at COMMIT is retried', async () => {
  const db = new Db(); db.failCommit = [conflict()]; let runs = 0;
  assert.equal(await inTransaction(db, async () => { runs += 1; return runs; }), 2, 'at serializable, COMMIT itself can fail');
});
test('a broken CHECK is not retried, and the transaction is closed', async () => {
  const db = new Db(); let runs = 0;
  await assert.rejects(inTransaction(db, async () => { runs += 1; throw soldOut(); }), /products_stock_check/);
  assert.equal(runs, 1, 'times the work ran');
  assert.deepEqual(db.log, ['BEGIN', 'ROLLBACK']);
});
test('an ordinary bug in the program is not retried either', async () => {
  const db = new Db(); let runs = 0;
  await assert.rejects(inTransaction(db, async () => { runs += 1; throw new TypeError('x is undefined'); }), /x is undefined/);
  assert.deepEqual([runs, db.log.at(-1)], [1, 'ROLLBACK']);
});
test('it gives up after the last attempt with the original error', async () => {
  const db = new Db(); let runs = 0;
  await assert.rejects(inTransaction(db, async () => { runs += 1; throw conflict(); }, 4), /could not serialize/);
  assert.equal(runs, 4, 'attempts in total');
  assert.equal(db.log.filter((s) => s === 'ROLLBACK').length, 4, 'every failed attempt is rolled back');
});
```

```ts solution
async function inTransaction<T>(db: Db, work: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    await db.query('BEGIN');
    try {
      const result = await work();
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      const code = (error as { code?: string }).code;
      const retryable = code === '40001' || code === '40P01';
      if (!retryable || attempt >= attempts) throw error;
    }
  }
}
```

```ts wrong | Retries every error, so a broken rule is tried again and again
async function inTransaction<T>(db: Db, work: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    await db.query('BEGIN');
    try { const result = await work(); await db.query('COMMIT'); return result; } catch (error) {
      await db.query('ROLLBACK');
      if (attempt >= attempts) throw error;
    }
  }
}
```

```ts wrong | Repeats only the work, inside a transaction that PostgreSQL has already aborted
async function inTransaction<T>(db: Db, work: () => Promise<T>, attempts = 3): Promise<T> {
  await db.query('BEGIN');
  for (let attempt = 1; ; attempt += 1) {
    try { const result = await work(); await db.query('COMMIT'); return result; } catch (error) {
      const code = (error as { code?: string }).code;
      if ((code !== '40001' && code !== '40P01') || attempt >= attempts) { await db.query('ROLLBACK'); throw error; }
    }
  }
}
```

hint: Put `BEGIN` inside the loop. After an error, PostgreSQL refuses every statement until the transaction has ended.
hint: Keep the `COMMIT` inside the `try`, because it can fail as well.
hint: Look at `error.code`, not at the message. A `TypeError` has no code.
why: `work` can run several times, so it must contain only database statements. If it also sends the confirmation email, a customer whose order needed three attempts gets three emails.
