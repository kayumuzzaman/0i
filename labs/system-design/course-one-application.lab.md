---
title: Keep the shop's core clean
minutes: 35
goal: Add a rule that reaches the world only through ports, repair a test double that lies, make a border check for the monolith, and decide what is worth splitting out.
---
A'xoShop is still one application and one database. You have been asked for a way to cancel orders, and you want the rule to be testable without a database, as `placeOrder` is.

## code | cancel | Add the cancel rule to the core
see: step-01-hexagonal

"Can this order still be canceled?" Write `cancelOrder(id, orders, inventory)`, using only the two ports.

- No such order: return `'unknown order'`.
- A `shipped` or already `canceled` order cannot be canceled: return `'too late'` and change nothing.
- Otherwise save the order as `canceled` (lines unchanged), release its stock and return `'canceled'`.

```ts setup
type Status = 'pending' | 'confirmed' | 'shipped' | 'canceled';
interface Order { id: string; status: Status }
interface Line { product: string; quantity: number }
interface Orders {
  save(order: Order, lines: Line[]): Promise<void>;
  get(id: string): Promise<{ order: Order; lines: Line[] } | null>;
}
interface Inventory { release(orderId: string): Promise<void> }
type Outcome = 'canceled' | 'too late' | 'unknown order';
```

```ts starter
async function cancelOrder(id: string, orders: Orders, inventory: Inventory): Promise<Outcome> {
  await inventory.release(id);
  return 'canceled';
}
```

```ts tests
function world(status: Status) {
  const rows = new Map([['o-1', { order: { id: 'o-1', status } as Order, lines: [{ product: 'p03', quantity: 2 }] }]]);
  const released: string[] = [];
  const orders: Orders = {
    async save(order, lines) { rows.set(order.id, structuredClone({ order, lines })); },
    async get(id) { return structuredClone(rows.get(id) ?? null); },
  };
  return { rows, released, orders, inventory: { async release(id: string) { for (let i = 0; i < 9; i += 1) await null; released.push(id); } } };
}
test('an order that has not shipped is canceled and its pairs are freed', async () => {
  for (const status of ['pending', 'confirmed'] as const) {
    const w = world(status);
    assert.equal(await cancelOrder('o-1', w.orders, w.inventory), 'canceled');
    assert.equal(w.rows.get('o-1')!.order.status, 'canceled', 'the new status was not saved');
    assert.equal(w.rows.get('o-1')!.lines.length, 1, 'the order lost its lines');
    assert.deepEqual(w.released, ['o-1']);
  }
});
test('a shipped or canceled order is left alone', async () => {
  for (const status of ['shipped', 'canceled'] as const) {
    const w = world(status);
    assert.equal(await cancelOrder('o-1', w.orders, w.inventory), 'too late');
    assert.equal(w.rows.get('o-1')!.order.status, status);
    assert.deepEqual(w.released, [], 'stock was released for an order that keeps its pairs or has none');
  }
});
test('an unknown order releases nothing', async () => {
  const w = world('pending');
  assert.equal(await cancelOrder('o-9', w.orders, w.inventory), 'unknown order');
  assert.deepEqual(w.released, []);
});
test('if the save fails, the pairs stay reserved', async () => {
  const w = world('confirmed');
  const failing: Orders = { ...w.orders, async save() { throw new Error('database is down'); } };
  await assert.rejects(() => cancelOrder('o-1', failing, w.inventory));
  assert.deepEqual(w.released, [], 'the order still stands, and its pairs could now be sold to somebody else');
});
```

```ts solution
async function cancelOrder(id: string, orders: Orders, inventory: Inventory): Promise<Outcome> {
  const found = await orders.get(id);
  if (!found) return 'unknown order';
  const { order, lines } = found;
  if (order.status === 'shipped' || order.status === 'canceled') return 'too late';
  await orders.save({ ...order, status: 'canceled' }, lines);
  await inventory.release(id);
  return 'canceled';
}
```

```ts wrong | Changes the object it read and never saves it
async function cancelOrder(id: string, orders: Orders, inventory: Inventory): Promise<Outcome> {
  const found = await orders.get(id);
  if (!found) return 'unknown order';
  if (found.order.status === 'shipped' || found.order.status === 'canceled') return 'too late';
  found.order.status = 'canceled';
  await inventory.release(id);
  return 'canceled';
}
```

```ts wrong | Cancels orders that have already shipped
async function cancelOrder(id: string, orders: Orders, inventory: Inventory): Promise<Outcome> {
  const found = await orders.get(id);
  if (!found) return 'unknown order';
  if (found.order.status === 'canceled') return 'too late';
  await orders.save({ ...found.order, status: 'canceled' }, found.lines);
  await inventory.release(id);
  return 'canceled';
}
```

```ts wrong | Frees the pairs before the cancellation is saved
async function cancelOrder(id: string, orders: Orders, inventory: Inventory): Promise<Outcome> {
  const found = await orders.get(id);
  if (!found) return 'unknown order';
  const { order, lines } = found;
  if (order.status === 'shipped' || order.status === 'canceled') return 'too late';
  await inventory.release(id);
  await orders.save({ ...order, status: 'canceled' }, lines);
  return 'canceled';
}
```

hint: Read first, decide, then write. Both ports are all you have.
why: The rule runs against two objects in memory, and will run unchanged against SQLite. Because the port returns data, a change counts only when you save it back.

## code | fake | Repair the test double
see: step-02-ports-adapters

The tests use `InMemoryOrders` in place of SQLite. A bug got through: code that forgot to call `save` still passed, because the fake hands out its own stored objects. A real database never does.

Fix the fake so that nothing a caller does to an object changes what is stored. It must still save, replace and return orders.

```ts setup
interface Order { id: string; status: string }
interface Line { product: string; quantity: number }
interface Row { order: Order; lines: Line[] }
```

```ts starter
class InMemoryOrders {
  private rows = new Map<string, Row>();
  async save(order: Order, lines: Line[]): Promise<void> {
    this.rows.set(order.id, { order, lines });
  }
  async get(id: string): Promise<Row | null> {
    return this.rows.get(id) ?? null;
  }
}
```

```ts tests
const make = () => ({ order: { id: 'o-1', status: 'pending' }, lines: [{ product: 'p03', quantity: 2 }] });
const stored = async () => {
  const repo = new InMemoryOrders();
  const row = make();
  await repo.save(row.order, row.lines);
  return { repo, row };
};
test('what was saved can be read back, and unknown ids give null', async () => {
  const { repo } = await stored();
  assert.deepEqual(await repo.get('o-1'), make());
  assert.equal(await repo.get('o-9'), null);
});
test('saving again replaces the order', async () => {
  const { repo, row } = await stored();
  await repo.save({ ...row.order, status: 'confirmed' }, row.lines);
  assert.equal((await repo.get('o-1'))!.order.status, 'confirmed');
});
test('changing the object after save changes nothing stored', async () => {
  const { repo, row } = await stored();
  row.order.status = 'canceled';
  row.lines[0].quantity = 9;
  assert.deepEqual(await repo.get('o-1'), make());
});
test('changing what get returned changes nothing stored', async () => {
  const { repo } = await stored();
  const got = (await repo.get('o-1'))!;
  got.order.status = 'canceled';
  got.lines[0].quantity = 9;
  got.lines.push({ product: 'p01', quantity: 1 });
  assert.deepEqual(await repo.get('o-1'), make());
});
```

```ts solution
class InMemoryOrders {
  private rows = new Map<string, Row>();
  async save(order: Order, lines: Line[]): Promise<void> {
    this.rows.set(order.id, structuredClone({ order, lines }));
  }
  async get(id: string): Promise<Row | null> {
    return structuredClone(this.rows.get(id) ?? null);
  }
}
```

```ts wrong | Copies on the way in only
class InMemoryOrders {
  private rows = new Map<string, Row>();
  async save(order: Order, lines: Line[]): Promise<void> { this.rows.set(order.id, structuredClone({ order, lines })); }
  async get(id: string): Promise<Row | null> { return this.rows.get(id) ?? null; }
}
```

```ts wrong | Copies the outer object and shares what is inside
class InMemoryOrders {
  private rows = new Map<string, Row>();
  async save(order: Order, lines: Line[]): Promise<void> { this.rows.set(order.id, { order: { ...order }, lines: [...lines] }); }
  async get(id: string): Promise<Row | null> {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }
}
```

```ts wrong | Hands out a new list that holds its own lines
class InMemoryOrders {
  private rows = new Map<string, Row>();
  async save(order: Order, lines: Line[]): Promise<void> {
    this.rows.set(order.id, structuredClone({ order, lines }));
  }
  async get(id: string): Promise<Row | null> {
    const row = this.rows.get(id);
    return row ? { order: { ...row.order }, lines: [...row.lines] } : null;
  }
}
```

hint: `structuredClone` makes a deep copy. You need it in both directions.
why: Two adapters on one port must behave the same, or a test that passes on the fake proves nothing about production. That is what a contract test run against both is for.

## code | borders | Fail the build when a module reaches in
see: step-03-modular-monolith

The team names every table after its module: `inventory_stock`, `orders_lines`, or just `orders`. Write `violations(module, sql)`: the other modules' tables that these statements read or write, each once, sorted.

A table name is the word after `FROM`, `JOIN`, `INTO` or `UPDATE`. Its owner is the part before the first `_`. Keywords may be in any case, and a statement may run over several lines. This is enough for the shop's own SQL: an upsert, with `DO UPDATE SET`, would need a real parser.

```ts starter
function violations(module: string, sql: string[]): string[] {
  return [];
}
```

```ts tests
test('a module may use its own tables', () => {
  assert.deepEqual(violations('orders', ['INSERT INTO orders VALUES (?)', 'SELECT * FROM orders_lines WHERE order_id = ?']), []);
});
test('reading and writing another module is reported', () => {
  assert.deepEqual(
    violations('orders', ['SELECT price_cents FROM catalog_products WHERE id = ?', 'update inventory_stock set reserved = 1']),
    ['catalog_products', 'inventory_stock'],
  );
});
test('a join is found, and a table is listed once', () => {
  assert.deepEqual(
    violations('orders', [
      'SELECT * FROM orders JOIN payments_holds ON 1 = 1',
      'SELECT * FROM orders\nJOIN\n  shipping_parcels ON 1 = 1',
      'SELECT * FROM inventory_stock',
    ]),
    ['inventory_stock', 'payments_holds', 'shipping_parcels'],
  );
});
test('every table of a statement is found, not only the first', () => {
  assert.deepEqual(violations('orders', ['INSERT INTO orders SELECT id FROM catalog_products JOIN shipping_parcels ON 1 = 1']), ['catalog_products', 'shipping_parcels']);
});
test('the owner is the whole first part of the name', () => {
  assert.deepEqual(violations('order', ['SELECT * FROM orders_lines']), ['orders_lines'], 'the module order does not own the tables of orders');
});
test('a column that only looks like another module is not a table', () => {
  assert.deepEqual(violations('orders', ['SELECT payments_total FROM orders WHERE catalog_id = ?']), []);
  assert.deepEqual(violations('orders', ['SELECT shipped_from AS origin FROM orders']), [], 'shipped_from is one word: the keyword must stand alone');
});
```

```ts solution
function violations(module: string, sql: string[]): string[] {
  const found = new Set<string>();
  for (const statement of sql) {
    for (const match of statement.matchAll(/\b(?:from|join|into|update)\s+([a-z_][a-z0-9_]*)/gi)) {
      if (match[1].split('_')[0] !== module) found.add(match[1]);
    }
  }
  return [...found].sort();
}
```

```ts wrong | Looks only after FROM
function violations(module: string, sql: string[]): string[] {
  const found = new Set<string>();
  for (const s of sql) for (const m of s.matchAll(/\bfrom\s+([a-z_][a-z0-9_]*)/gi)) if (m[1].split('_')[0] !== module) found.add(m[1]);
  return [...found].sort();
}
```

```ts wrong | Treats every word with an underscore as a table
function violations(module: string, sql: string[]): string[] {
  const words = sql.join(' ').match(/[a-z]+_[a-z_]+/g) ?? [];
  return [...new Set(words.filter((w) => w.split('_')[0] !== module))].sort();
}
```

```ts wrong | Looks only at the first table of each statement
function violations(module: string, sql: string[]): string[] {
  const found = new Set<string>();
  for (const statement of sql) {
    const match = statement.match(/\b(?:from|join|into|update)\s+([a-z_][a-z0-9_]*)/i);
    if (match && match[1].split('_')[0] !== module) found.add(match[1]);
  }
  return [...found].sort();
}
```

hint: A regular expression with the flags `g` and `i`, used with `matchAll`, finds every keyword and the name after it.
why: A border holds only while something checks it. A check like this in the build turns a quiet shortcut into a failed pull request, while the shortcut is still one line.

## sort | split-or-stay | Split it out, or leave it in
see: step-04-microservices

Each team wants its module to become a service. Which cases give a real reason?

item: At sale time, orders needs several times the servers of every other module || Split it out || Scaling one module alone is one of the three reasons.
item: The payments code must meet tighter security rules than the rest || Split it out || A separate service can be locked down on its own.
item: A second team must release daily while the rest releases monthly || Split it out || Separate release schedules are the third reason.
item: The catalog code is messy and hard to read || Stay in the monolith || A split does not clean code. Draw borders inside the application first.
item: One developer wants to learn how to run services || Stay in the monolith || Every cost of the network would be paid for nothing the shop needs.
item: Orders reads the inventory tables directly || Stay in the monolith || That is a border to repair. Splitting now would have no single place to cut.

hint: The video names three reasons: scale, release schedule and security.
why: A split brings lost replies, stuck orders and no shared transaction. In the chapter's run, 18 of 1,000 orders ended with stock held for no order.
