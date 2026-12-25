---
title: Design a table from its questions
minutes: 45
goal: Size the tracking table, choose keys that answer four questions without a filter, keep a sparse index honest, and sell the last saree in one conditional transaction.
---
The table in these tasks is a small DynamoDB written in TypeScript. It stores items by partition key and keeps each partition in sort-key order. A query must name one partition, there is no join and no total, and it counts every item it has to look at.

## number | capacity | What the tracking page costs
see: capacity

A tracking event is 600 bytes. On a sale evening, riders write 4,000 events a second, and customers open 20,000 tracking pages a second. Each page is one Query that reads five events of its order with the default, eventually consistent read. The orders themselves are 10 million items of 500 bytes.

field: Write units per second for the events || 4000 || 0 || WCU
field: Read units per second for the tracking pages || 10000 || 0 || RCU
field: Read units for **one** Scan of the 10 million orders, filtered by status || 610000 || 5% || RCU

hint: A write unit covers up to 1 KB, and sizes round up for each item written.
hint: A Query adds up the sizes of what it reads and rounds once: five events are 3,000 bytes, which is one step of 4 KB. An eventually consistent read of one step costs half a unit.
hint: The Scan reads 5,000,000,000 bytes in steps of 4 KB, at half a unit for each step. The filter changes nothing.
why: One refresh of a screen built on a Scan costs as much as a minute of the busiest hour of the tracking page. The same screen on an index that holds a few hundred items costs a few dozen units, which is the third task.

## code | keys | Four questions, two keys
see: patterns

Fill in the two key functions and the four queries, so that each query reads exactly the items it returns.

1. `ordersOf(customer)`: the customer's orders, newest first.
2. `history(order)`: the events of an order, oldest first.
3. `latest(order)`: only the newest event of an order.
4. `historySince(order, time)`: the events from `time` on, oldest first.

A query is an object: `pk` is required, and `beginsWith`, `from` and `to` (both inclusive) limit the sort key. `newestFirst: true` reads backward, and `limit` stops early. Times are ISO text such as `2026-10-28T10:20`. An item with the same `pk` and `sk` as an old one **replaces** it, as in DynamoDB.

```ts setup
type Order = { id: number; customer: number; at: string; status: string };
type Event = { order: number; at: string; status: string };
type Key = { pk: string; sk: string };
type Ask = { pk: string; beginsWith?: string; from?: string; to?: string; newestFirst?: boolean; limit?: number };
class Table {
  private partitions = new Map<string, (Key & Record<string, any>)[]>(); examined = 0;
  put(item: Key & Record<string, any>) {
    if (typeof item.pk !== 'string' || typeof item.sk !== 'string' || !item.pk || !item.sk) throw new Error('ValidationException: pk and sk must be strings that are not empty');
    const p = (this.partitions.get(item.pk) ?? []).filter((i) => i.sk !== item.sk); p.push(item);
    this.partitions.set(item.pk, p.sort((a, b) => (a.sk < b.sk ? -1 : 1)));
  }
  query(ask: Ask) {
    if (!ask.pk) throw new Error('ValidationException: Query condition missed key schema element: pk');
    let slice = (this.partitions.get(ask.pk) ?? []).filter((i) => i.sk.startsWith(ask.beginsWith ?? '') && i.sk >= (ask.from ?? '') && (ask.to === undefined || i.sk <= ask.to));
    if (ask.newestFirst) slice = slice.reverse();
    slice = slice.slice(0, ask.limit ?? Infinity); this.examined += slice.length; return slice;
  }
}
const orders: Order[] = [
  { id: 1027, customer: 7, at: '2026-10-26T13:40', status: 'shipped' }, { id: 1010, customer: 7, at: '2026-08-08T12:45', status: 'delivered' }, { id: 1018, customer: 7, at: '2026-09-07T09:50', status: 'delivered' },
  { id: 1001, customer: 1, at: '2026-07-03T10:15', status: 'delivered' }, { id: 1026, customer: 5, at: '2026-10-25T11:15', status: 'shipped' }, { id: 1024, customer: 3, at: '2026-10-05T10:05', status: 'delivered' },
];
const events: Event[] = [
  { order: 1027, at: '2026-10-28T10:20', status: 'out_for_delivery' }, { order: 1026, at: '2026-10-29T08:15', status: 'out_for_delivery' }, { order: 1027, at: '2026-10-27T09:05', status: 'packed' },
  { order: 1024, at: '2026-10-07T15:20', status: 'delivered' }, { order: 1027, at: '2026-10-28T16:10', status: 'delivery_attempted' }, { order: 1024, at: '2026-10-05T16:30', status: 'packed' },
  { order: 1027, at: '2026-10-27T18:30', status: 'in_transit' }, { order: 1026, at: '2026-10-27T10:00', status: 'packed' }, { order: 1027, at: '2026-10-28T07:45', status: 'arrived_at_hub' }, { order: 1024, at: '2026-10-07T09:40', status: 'out_for_delivery' },
];
```

```ts starter
const orderKey = (o: Order): Key => ({ pk: `ORDER#${o.id}`, sk: 'HEADER' });
const eventKey = (e: Event): Key => ({ pk: `EVENT#${e.at.slice(0, 10)}`, sk: e.at }); // one partition per day

const ordersOf = (customer: number): Ask => ({ pk: `CUSTOMER#${customer}` });
const history = (order: number): Ask => ({ pk: `ORDER#${order}` });
const latest = (order: number): Ask => ({ pk: `ORDER#${order}` });
const historySince = (order: number, time: string): Ask => ({ pk: `ORDER#${order}` });
```

```ts tests
function load(extra: Order[] = []) { const t = new Table(); for (const o of [...orders, ...extra]) t.put({ ...o, ...orderKey(o) }); for (const e of events) t.put({ ...e, ...eventKey(e) }); return t; }
const ids = (items: Record<string, any>[]) => items.map((i) => i.id); const states = (items: Record<string, any>[]) => items.map((i) => i.status);
test('customer 7: three orders, newest first', () => {
  assert.deepEqual(ids(load().query(ordersOf(7))), [1027, 1018, 1010]);
});
test('order 1027: five events in time order, and nothing else', () => {
  assert.deepEqual(states(load().query(history(1027))), ['packed', 'in_transit', 'arrived_at_hub', 'out_for_delivery', 'delivery_attempted']);
});
test('the latest event is found by reading one item', () => {
  const t = load(); assert.deepEqual(states(t.query(latest(1027))), ['delivery_attempted']);
  assert.equal(t.examined, 1, 'items read');
});
test('the events since midnight of 28 October', () => {
  const t = load(); assert.deepEqual(states(t.query(historySince(1027, '2026-10-28T00:00'))), ['arrived_at_hub', 'out_for_delivery', 'delivery_attempted']);
  assert.equal(t.examined, 3, 'items read');
});
test('two orders in the same minute are both kept', () => {
  const t = load([{ id: 1031, customer: 7, at: '2026-10-26T13:40', status: 'placed' }]);
  assert.deepEqual(ids(t.query(ordersOf(7))).sort(), [1010, 1018, 1027, 1031], 'a second item with the same pk and sk replaces the first');
});
test('newest means the time, not the number', () => {
  const t = load([{ id: 1000, customer: 7, at: '2026-10-28T09:00', status: 'placed' }]); // taken by phone with an old order number
  assert.deepEqual(ids(t.query(ordersOf(7))), [1000, 1027, 1018, 1010], 'order 1000 is the newest, although its number is the lowest');
});
test('customer 1027 and order 1027 do not share a partition', () => {
  const t = load([{ id: 1040, customer: 1027, at: '2026-10-29T10:00', status: 'placed' }]);
  assert.equal(t.query(history(1027)).length, 5, 'the history of order 1027 must not hold an order of customer 1027');
  assert.deepEqual(ids(t.query(ordersOf(1027))), [1040]);
});
```

```ts solution
const orderKey = (o: Order): Key => ({ pk: `CUSTOMER#${o.customer}`, sk: `ORDER#${o.at}#${o.id}` });
const eventKey = (e: Event): Key => ({ pk: `ORDER#${e.order}`, sk: `EVENT#${e.at}` });

const ordersOf = (customer: number): Ask => ({ pk: `CUSTOMER#${customer}`, beginsWith: 'ORDER#', newestFirst: true });
const history = (order: number): Ask => ({ pk: `ORDER#${order}`, beginsWith: 'EVENT#' });
const latest = (order: number): Ask => ({ ...history(order), newestFirst: true, limit: 1 });
const historySince = (order: number, time: string): Ask => ({ ...history(order), from: `EVENT#${time}` });
```

```ts wrong | Leaves the order number out of the sort key, so one of two orders in a minute is overwritten
const orderKey = (o: Order): Key => ({ pk: `CUSTOMER#${o.customer}`, sk: `ORDER#${o.at}` });
const eventKey = (e: Event): Key => ({ pk: `ORDER#${e.order}`, sk: `EVENT#${e.at}` });
const ordersOf = (customer: number): Ask => ({ pk: `CUSTOMER#${customer}`, newestFirst: true });
const history = (order: number): Ask => ({ pk: `ORDER#${order}` });
const latest = (order: number): Ask => ({ pk: `ORDER#${order}`, newestFirst: true, limit: 1 });
const historySince = (order: number, time: string): Ask => ({ pk: `ORDER#${order}`, from: `EVENT#${time}` });
```

```ts wrong | Sorts by order number, which is not the order in which things happened
const orderKey = (o: Order): Key => ({ pk: `CUSTOMER#${o.customer}`, sk: `ORDER#${o.id}` });
const eventKey = (e: Event): Key => ({ pk: `ORDER#${e.order}`, sk: `EVENT#${e.at}` });
const ordersOf = (customer: number): Ask => ({ pk: `CUSTOMER#${customer}`, newestFirst: true });
const history = (order: number): Ask => ({ pk: `ORDER#${order}` });
const latest = (order: number): Ask => ({ pk: `ORDER#${order}`, newestFirst: true, limit: 1 });
const historySince = (order: number, time: string): Ask => ({ pk: `ORDER#${order}`, from: `EVENT#${time}` });
```

```ts wrong | Uses the bare number as the partition key, so a customer and an order can meet in one partition
const orderKey = (o: Order): Key => ({ pk: String(o.customer), sk: `${o.at}#${o.id}` });
const eventKey = (e: Event): Key => ({ pk: String(e.order), sk: e.at });
const ordersOf = (customer: number): Ask => ({ pk: String(customer), newestFirst: true });
const history = (order: number): Ask => ({ pk: String(order) });
const latest = (order: number): Ask => ({ pk: String(order), newestFirst: true, limit: 1 });
const historySince = (order: number, time: string): Ask => ({ pk: String(order), from: time });
```

```ts wrong | Reads the whole history to show its last line
const orderKey = (o: Order): Key => ({ pk: `CUSTOMER#${o.customer}`, sk: `ORDER#${o.at}#${o.id}` });
const eventKey = (e: Event): Key => ({ pk: `ORDER#${e.order}`, sk: `EVENT#${e.at}` });
const ordersOf = (customer: number): Ask => ({ pk: `CUSTOMER#${customer}`, newestFirst: true });
const history = (order: number): Ask => ({ pk: `ORDER#${order}` });
const latest = (order: number): Ask => ({ pk: `ORDER#${order}`, newestFirst: true });
const historySince = (order: number, time: string): Ask => ({ pk: `ORDER#${order}`, from: `EVENT#${time}` });
```

hint: Each question names one thing and wants what belongs to it. That thing is the partition key.
hint: The sort key decides the order of the answer. Put the time first in it, and after the time whatever makes the key unique.
hint: A range must start with the same text as the sort key: if the key is `EVENT#2026-…`, then `from` is `EVENT#` and the time.
why: No filter was needed anywhere, so the cost follows the answer and not the table. The starter's key, one partition per day, would also have sent every rider's write to a single partition, which stops at 1,000 write units a second however much you pay.

## code | sparse-index | The list of open orders
see: gsi

Operations wants all undelivered orders, oldest first. The table has an index, `gsi1`, that contains **only** the items that have both `gsi1pk` and `gsi1sk`. Write three functions:

- `saveOrder(table, order)` stores a new order.
- `setStatus(table, order, status)` changes the status of a stored order and leaves its other attributes alone. An order marked `delivered` by mistake can go back to `shipped`, and is then open again.
- `openOrders(table)` returns the items with status `placed`, `paid` or `shipped`, oldest first.

Delivered and cancelled orders must not be in the index at all. `table.update(key, { set, remove })` changes some attributes of an item and removes others.

```ts setup
type Order = { id: number; customer: number; at: string; status: string };
type Item = { pk: string; sk: string; gsi1pk?: string; gsi1sk?: string; [name: string]: any };
const keyOf = (o: Order) => ({ pk: `CUSTOMER#${o.customer}`, sk: `ORDER#${o.at}#${o.id}` });
class Table {
  private items = new Map<string, Item>(); examined = 0;
  private id = (k: { pk: string; sk: string }) => `${k.pk} | ${k.sk}`;
  put(item: Item) { this.items.set(this.id(item), structuredClone(item)); }
  get(key: { pk: string; sk: string }) { return structuredClone(this.items.get(this.id(key))); }
  update(key: { pk: string; sk: string }, change: { set?: Record<string, any>; remove?: string[] }) {
    const item: Item = { ...(this.items.get(this.id(key)) ?? key), ...change.set };
    for (const name of change.remove ?? []) delete item[name];
    this.items.set(this.id(key), item);
  }
  private index() { return [...this.items.values()].filter((i) => i.gsi1pk && i.gsi1sk); }
  indexSize() { return this.index().length; }
  queryIndex(gsi1pk: string, options: { newestFirst?: boolean; limit?: number } = {}): Item[] {
    const slice = this.index().filter((i) => i.gsi1pk === gsi1pk).sort((a, b) => (a.gsi1sk! < b.gsi1sk! ? -1 : 1));
    if (options.newestFirst) slice.reverse();
    const page = slice.slice(0, options.limit ?? Infinity); this.examined += page.length; return structuredClone(page);
  }
}
const open: Order[] = [
  { id: 1029, customer: 9, at: '2026-10-28T21:05', status: 'placed' }, { id: 1026, customer: 5, at: '2026-10-25T11:15', status: 'shipped' }, { id: 1030, customer: 1, at: '2026-10-29T08:50', status: 'placed' },
  { id: 1028, customer: 2, at: '2026-10-27T09:25', status: 'paid' }, { id: 1027, customer: 7, at: '2026-10-26T13:40', status: 'shipped' },
];
const past: Order[] = Array.from({ length: 2000 }, (_, i) => ({ id: 3000 + i, customer: 1 + (i % 12), at: `2026-0${1 + (i % 9)}-${10 + (i % 18)}T10:${10 + (i % 50)}`, status: i % 15 ? 'delivered' : 'cancelled' }));
```

```ts starter
function saveOrder(table: Table, order: Order): void {
  table.put({ ...order, ...keyOf(order), gsi1pk: `STATUS#${order.status}`, gsi1sk: order.at });
}

function setStatus(table: Table, order: Order, status: string): void {
  table.update(keyOf(order), { set: { status } });
}

function openOrders(table: Table): Item[] {
  return table.queryIndex('STATUS#shipped');
}
```

```ts tests
function load() { const t = new Table(); for (const o of [...past, ...open]) saveOrder(t, o); return t; }
const list = (t: Table) => openOrders(t).map((i) => i.id); const order = (id: number) => open.find((o) => o.id === id)!;
test('the five open orders, oldest first', () => {
  assert.deepEqual(list(load()), [1026, 1027, 1028, 1029, 1030]);
});
test('2,000 finished orders cost nothing', () => {
  const t = load(); assert.equal(t.indexSize(), 5, 'items in the index');
  openOrders(t); assert.equal(t.examined, 5, 'items read for the screen');
});
test('a delivered order leaves the list and the index, and stays in the table', () => {
  const t = load(); setStatus(t, order(1026), 'delivered');
  assert.deepEqual([list(t), t.indexSize()], [[1027, 1028, 1029, 1030], 4]);
  assert.equal(t.get(keyOf(order(1026)))?.status, 'delivered');
});
test('an order marked delivered by mistake comes back', () => {
  const t = load(); setStatus(t, order(1026), 'delivered'); setStatus(t, order(1026), 'shipped');
  assert.deepEqual([list(t), t.indexSize()], [[1026, 1027, 1028, 1029, 1030], 5]);
});
test('a status change leaves the rest of the item alone', () => {
  const t = load(); t.update(keyOf(order(1027)), { set: { note: 'nobody home, call first' } });
  setStatus(t, order(1027), 'delivered');
  assert.equal(t.get(keyOf(order(1027)))?.note, 'nobody home, call first', 'a note that the rider added to the order');
});
test('a cancelled order leaves too', () => {
  const t = load(); setStatus(t, order(1029), 'cancelled'); assert.deepEqual([list(t), t.indexSize()], [[1026, 1027, 1028, 1030], 4]);
});
test('an order that moves on is listed once, with its new status', () => {
  const t = load(); setStatus(t, order(1028), 'shipped'); setStatus(t, order(1030), 'paid');
  assert.deepEqual(openOrders(t).map((i) => `${i.id} ${i.status}`), ['1026 shipped', '1027 shipped', '1028 shipped', '1029 placed', '1030 paid']);
});
```

```ts solution
const isOpen = (status: string) => ['placed', 'paid', 'shipped'].includes(status);

function saveOrder(table: Table, order: Order): void {
  const index = isOpen(order.status) ? { gsi1pk: 'OPEN', gsi1sk: order.at } : {};
  table.put({ ...order, ...keyOf(order), ...index });
}

function setStatus(table: Table, order: Order, status: string): void {
  if (isOpen(status)) table.update(keyOf(order), { set: { status, gsi1pk: 'OPEN', gsi1sk: order.at } });
  else table.update(keyOf(order), { set: { status }, remove: ['gsi1pk', 'gsi1sk'] });
}

function openOrders(table: Table): Item[] {
  return table.queryIndex('OPEN');
}
```

```ts wrong | Never removes the index attributes, so delivered orders stay on the screen for ever
const isOpen = (status: string) => ['placed', 'paid', 'shipped'].includes(status);
function saveOrder(table: Table, order: Order): void {
  table.put({ ...order, ...keyOf(order), ...(isOpen(order.status) ? { gsi1pk: 'OPEN', gsi1sk: order.at } : {}) });
}
function setStatus(table: Table, order: Order, status: string): void { table.update(keyOf(order), { set: { status } }); }
function openOrders(table: Table): Item[] { return table.queryIndex('OPEN'); }
```

```ts wrong | Only ever removes the index attributes, so an order that is reopened stays invisible
const isOpen = (status: string) => ['placed', 'paid', 'shipped'].includes(status);
function saveOrder(table: Table, order: Order): void {
  table.put({ ...order, ...keyOf(order), ...(isOpen(order.status) ? { gsi1pk: 'OPEN', gsi1sk: order.at } : {}) });
}
function setStatus(table: Table, order: Order, status: string): void {
  table.update(keyOf(order), { set: { status }, remove: isOpen(status) ? [] : ['gsi1pk', 'gsi1sk'] });
}
function openOrders(table: Table): Item[] { return table.queryIndex('OPEN'); }
```

```ts wrong | Saves the whole order again, which wipes out what others wrote on the item
const isOpen = (status: string) => ['placed', 'paid', 'shipped'].includes(status);
function saveOrder(table: Table, order: Order): void {
  table.put({ ...order, ...keyOf(order), ...(isOpen(order.status) ? { gsi1pk: 'OPEN', gsi1sk: order.at } : {}) });
}
function setStatus(table: Table, order: Order, status: string): void { saveOrder(table, { ...order, status }); }
function openOrders(table: Table): Item[] { return table.queryIndex('OPEN'); }
```

```ts wrong | Indexes every order, so the history rides along
function saveOrder(table: Table, order: Order): void { table.put({ ...order, ...keyOf(order), gsi1pk: `STATUS#${order.status}`, gsi1sk: `${order.at}#${order.id}` }); }
function setStatus(table: Table, order: Order, status: string): void { table.update(keyOf(order), { set: { status, gsi1pk: `STATUS#${status}` } }); }
function openOrders(table: Table): Item[] {
  return ['placed', 'paid', 'shipped'].flatMap((s) => table.queryIndex(`STATUS#${s}`)).sort((a, b) => (a.at < b.at ? -1 : 1));
}
```

```ts wrong | Runs one Query per status and forgets to merge the three lists by time
const isOpen = (status: string) => ['placed', 'paid', 'shipped'].includes(status);
function saveOrder(table: Table, order: Order): void { table.put({ ...order, ...keyOf(order), ...(isOpen(order.status) ? { gsi1pk: `STATUS#${order.status}`, gsi1sk: order.at } : {}) }); }
function setStatus(table: Table, order: Order, status: string): void {
  if (isOpen(status)) table.update(keyOf(order), { set: { status, gsi1pk: `STATUS#${status}` } }); else table.update(keyOf(order), { set: { status }, remove: ['gsi1pk', 'gsi1sk'] });
}
function openOrders(table: Table): Item[] { return ['placed', 'paid', 'shipped'].flatMap((s) => table.queryIndex(`STATUS#${s}`)); }
```

hint: An item without `gsi1pk` and `gsi1sk` is simply not in the index. When should an order have them, and when should it lose them?
hint: One constant value such as `OPEN` for `gsi1pk` gives one Query that is already in time order. With one value per status you need three queries and a merge.
hint: `setStatus` has two cases. An open status sets both index attributes, and a final status must `remove: ['gsi1pk', 'gsi1sk']`.
why: The size of the index follows the work in progress, not the age of the company. The risk has moved into your code: one path that sets `delivered` and forgets the two attributes puts a finished order on the screen of the operations team, and nothing in the database will complain.

## code | conditional | One saree, two buyers, three clicks
see: writes

Write `placeOrder(table, order)`. In one transaction it stores the order **only if it is new** and takes one unit of stock **only if there is one**. It returns

- `'ordered'` when both were done,
- `'already placed'` when this order exists, because phones repeat requests on a bad connection,
- `'sold out'` when there is no stock.

`table.transactWrite([…])` takes operations of two kinds: `{ put: item, ifNew: true }`, and `{ add: -1, to: 'stock', key, ifAtLeast: 1 }`. All of them happen or none. When a condition fails it throws a `TransactionCanceled` error with `reasons`, one per operation in your order: `'None'` or `'ConditionalCheckFailed'`. Other errors must reach the caller.

```ts setup
type Key = { pk: string; sk: string };
type Order = { id: number; customer: number; at: string; product: number };
type Write = { put: Key & Record<string, any>; ifNew?: boolean } | { add: number; to: string; key: Key; ifAtLeast?: number };
class TransactionCanceled extends Error {
  constructor(public reasons: ('None' | 'ConditionalCheckFailed')[]) { super(`Transaction cancelled, please refer cancellation reasons for specific reasons [${reasons.join(', ')}]`); }
}
class Table {
  items = new Map<string, Record<string, any>>(); down = false;
  private id = (k: Key) => `${k.pk} | ${k.sk}`;
  private async wait() { for (let i = 0; i < 3; i += 1) await null; if (this.down) throw new Error('ServiceUnavailable'); }
  async get(key: Key): Promise<Record<string, any> | undefined> { await this.wait(); const i = this.items.get(this.id(key)); return i && { ...i }; }
  async put(item: Key & Record<string, any>) { await this.wait(); this.items.set(this.id(item), { ...item }); }
  async transactWrite(writes: Write[]) {
    await this.wait();
    const reasons = writes.map((w) => {
      const now = this.items.get(this.id('put' in w ? w.put : w.key));
      const ok = 'put' in w ? !(w.ifNew && now) : w.ifAtLeast === undefined || (now !== undefined && now[w.to] >= w.ifAtLeast);
      return ok ? 'None' as const : 'ConditionalCheckFailed' as const;
    });
    if (reasons.includes('ConditionalCheckFailed')) throw new TransactionCanceled(reasons);
    for (const w of writes) {
      if ('put' in w) this.items.set(this.id(w.put), { ...w.put });
      else { const now = this.items.get(this.id(w.key)) ?? { ...w.key }; this.items.set(this.id(w.key), { ...now, [w.to]: (now[w.to] ?? 0) + w.add }); }
    }
  }
}
const stockKey = (product: number): Key => ({ pk: `PRODUCT#${product}`, sk: 'STOCK' });
const orderKey = (o: Order): Key => ({ pk: `CUSTOMER#${o.customer}`, sk: `ORDER#${o.at}#${o.id}` });
```

```ts starter
async function placeOrder(table: Table, order: Order): Promise<'ordered' | 'already placed' | 'sold out'> {
  const stock = await table.get(stockKey(order.product));
  if (!stock || stock.stock < 1) return 'sold out';
  await table.put({ ...stockKey(order.product), stock: stock.stock - 1 });
  await table.put({ ...orderKey(order), status: 'placed' });
  return 'ordered';
}
```

```ts tests
async function shop(stock: number) { const t = new Table(); await t.put({ ...stockKey(8), name: 'Handloom saree', stock }); return t; }
const by = (customer: number, id: number): Order => ({ id, customer, at: '2026-10-29T09:10', product: 8 });
const left = async (t: Table) => (await t.get(stockKey(8)))?.stock; const headers = (t: Table) => [...t.items.values()].filter((i) => String(i.sk).startsWith('ORDER#')).length;
test('one buyer gets the last saree', async () => {
  const t = await shop(1); assert.equal(await placeOrder(t, by(1, 1031)), 'ordered');
  assert.deepEqual([await left(t), headers(t)], [0, 1], 'stock left, orders stored');
  assert.equal((await t.get(stockKey(8)))?.name, 'Handloom saree', 'the other attributes of the stock item');
});
test('two buyers at the same moment: one order', async () => {
  const t = await shop(1); const answers = await Promise.all([placeOrder(t, by(1, 1031)), placeOrder(t, by(2, 1032))]);
  assert.deepEqual([...answers].sort(), ['ordered', 'sold out']);
  assert.deepEqual([await left(t), headers(t)], [0, 1], 'stock left, orders stored');
});
test('the same request twice takes one saree', async () => {
  const t = await shop(5); const answers = [await placeOrder(t, by(1, 1031)), await placeOrder(t, by(1, 1031))];
  assert.deepEqual(answers, ['ordered', 'already placed']);
  assert.deepEqual([await left(t), headers(t)], [4, 1], 'stock left, orders stored');
});
test('the same request twice at the same moment takes one saree as well', async () => {
  const t = await shop(5); const answers = await Promise.all([placeOrder(t, by(1, 1031)), placeOrder(t, by(1, 1031))]);
  assert.deepEqual([...answers].sort(), ['already placed', 'ordered']);
  assert.deepEqual([await left(t), headers(t)], [4, 1], 'stock left, orders stored. Looking first and writing afterwards leaves a gap for the second request');
});
test('the buyer of the last saree clicks again and is not told that it is sold out', async () => {
  const t = await shop(1); await placeOrder(t, by(1, 1031));
  assert.equal(await placeOrder(t, by(1, 1031)), 'already placed', 'now both conditions fail at once; which one matters to this customer?');
});
test('an outage is not "sold out"', async () => {
  const t = await shop(1); t.down = true;
  await assert.rejects(placeOrder(t, by(1, 1031)), /ServiceUnavailable/);
});
```

```ts solution
async function placeOrder(table: Table, order: Order): Promise<'ordered' | 'already placed' | 'sold out'> {
  try {
    await table.transactWrite([
      { put: { ...orderKey(order), status: 'placed' }, ifNew: true },
      { add: -1, to: 'stock', key: stockKey(order.product), ifAtLeast: 1 },
    ]);
    return 'ordered';
  } catch (error) {
    if (!(error instanceof TransactionCanceled)) throw error;
    return error.reasons[0] === 'ConditionalCheckFailed' ? 'already placed' : 'sold out';
  }
}
```

```ts wrong | Calls every failure "sold out", also an outage and a repeated click
async function placeOrder(table: Table, order: Order): Promise<'ordered' | 'already placed' | 'sold out'> {
  try {
    await table.transactWrite([{ put: { ...orderKey(order), status: 'placed' }, ifNew: true }, { add: -1, to: 'stock', key: stockKey(order.product), ifAtLeast: 1 }]);
    return 'ordered';
  } catch { return 'sold out'; }
}
```

```ts wrong | Looks for the order first and leaves out ifNew, so two requests at once take two sarees
async function placeOrder(table: Table, order: Order): Promise<'ordered' | 'already placed' | 'sold out'> {
  if (await table.get(orderKey(order))) return 'already placed';
  try {
    await table.transactWrite([{ put: { ...orderKey(order), status: 'placed' } }, { add: -1, to: 'stock', key: stockKey(order.product), ifAtLeast: 1 }]);
    return 'ordered';
  } catch (error) { if (!(error instanceof TransactionCanceled)) throw error; return 'sold out'; }
}
```

```ts wrong | Looks at the stock first, so a repeated click on the last saree says "sold out"
async function placeOrder(table: Table, order: Order): Promise<'ordered' | 'already placed' | 'sold out'> {
  try {
    await table.transactWrite([{ put: { ...orderKey(order), status: 'placed' }, ifNew: true }, { add: -1, to: 'stock', key: stockKey(order.product), ifAtLeast: 1 }]);
    return 'ordered';
  } catch (error) {
    if (!(error instanceof TransactionCanceled)) throw error;
    return error.reasons[1] === 'ConditionalCheckFailed' ? 'sold out' : 'already placed';
  }
}
```

hint: Read nothing first. Send both writes with their conditions and let the answer tell you what happened.
hint: `error.reasons[0]` belongs to your first operation, `error.reasons[1]` to the second.
hint: Rethrow everything that is not a `TransactionCanceled`.
why: The order number does two jobs: it names the order, and it makes a repeated request harmless. A transaction costs twice the write units of the same writes on their own, so use it where two items must agree, as here, and not for every put.
