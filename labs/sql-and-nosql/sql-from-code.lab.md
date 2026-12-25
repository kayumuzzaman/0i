---
title: Connect an application to the shop
minutes: 45
goal: Fix an orders page that can be tricked, a checkout that leaks connections, a screen that sends 31 statements, and a migration that fails on real rows.
---
Jhuri's first web server went live in a hurry. You get four of its files. The database in the first three tasks is a small stand-in written in TypeScript: it parses SQL text, lends connections and counts statements the way the real ones do. The last task is a real PostgreSQL.

## code | list-orders | Keep input out of the SQL
see: identifiers

Support filters the orders screen by status and by city, and picks a sort order. The function below pastes all three into the text. Try it: the last test sends a status that lists every order of the shop.

Rewrite `ordersQuery(filter)`. It returns `{ text, values }`, as `pool.query` takes them:

- `status` and `city` are optional. When one is missing, its condition is not in the query.
- `sort` is `'id'`, `'newest'` (by `o.placed_at`, latest first) or `'city'` (by `o.ship_city`, then by `o.id`). Anything else throws an error that says `unknown sort`.

```ts setup
type Filter = { status?: string; city?: string; sort: string };
type Query = { text: string; values: unknown[] };
type Row = Record<string, string | number>;
const table: Row[] = `1001/delivered/07-03/Dhaka 1002/delivered/07-06/Chattogram 1003/delivered/07-11/Sylhet 1004/delivered/07-15/Dhaka 1005/delivered/07-19/Dhaka
1006/cancelled/07-22/Dhaka 1007/delivered/07-27/Khulna 1008/delivered/08-02/Chattogram 1009/delivered/08-04/Dhaka 1010/delivered/08-08/Chattogram
1011/delivered/08-12/Dhaka 1012/delivered/08-16/Rajshahi 1013/delivered/08-19/Dhaka 1014/delivered/08-23/Sylhet 1015/cancelled/08-27/Dhaka
1016/delivered/09-01/Dhaka 1017/delivered/09-03/Dhaka 1018/delivered/09-07/Chattogram 1019/delivered/09-10/Dhaka 1020/delivered/09-14/Dhaka
1021/delivered/09-18/Khulna 1022/delivered/09-21/Sylhet 1023/delivered/09-25/Sylhet 1024/delivered/10-05/Dhaka 1025/delivered/10-14/Rajshahi
1026/shipped/10-25/Dhaka 1027/shipped/10-26/Chattogram 1028/paid/10-27/Chattogram 1029/placed/10-28/Dhaka 1030/placed/10-29/Dhaka`
  .split(/\s+/).map((r) => r.split('/')).map(([id, status, day, city]) => ({ 'o.id': Number(id), 'o.status': status, 'o.placed_at': `2026-${day}`, 'o.ship_city': city }));

// A tiny SQL server: SELECT … FROM orders AS o [WHERE … AND/OR …] [ORDER BY …]. Returns the ids.
function run({ text, values }: Query): number[] {
  const tokens: string[] = []; const lexer = /\s*(--[^\n]*|'(?:[^']|'')*'|\$\d+|[\w.]+|<>|<=|>=|[=<>(),;*])/y;
  const sql = text.trim();
  while (lexer.lastIndex < sql.length) { const at = lexer.lastIndex; const m = lexer.exec(sql); if (!m) throw new Error(`syntax error at or near "${sql.slice(at).trim().slice(0, 12)}"`); if (!m[1].startsWith('--')) tokens.push(m[1]); }
  const highest = Math.max(0, ...tokens.filter((t) => t[0] === '$').map((t) => Number(t.slice(1))));
  if (highest !== values.length) throw new Error(`bind message supplies ${values.length} parameters, but the statement requires ${highest}`);
  let i = tokens.findIndex((t) => /^from$/i.test(t)) + 4; // FROM orders AS o
  const is = (word: string) => (tokens[i] ?? '').toUpperCase() === word;
  const value = (): ((r: Row) => unknown) => {
    const t = tokens[i++] ?? 'end of input';
    if (t[0] === '$') { const v = values[Number(t.slice(1)) - 1]; return () => v; }
    if (t[0] === "'") { const v = t.slice(1, -1).replaceAll("''", "'"); return () => v; }
    if (/^\d+$/.test(t)) return () => Number(t);
    if (!(t in table[0])) throw new Error(`syntax error or unknown column at "${t}"`);
    return (r) => r[t];
  };
  const test = () => { const a = value(); const op = tokens[i++]; const b = value(); if (op !== '=') throw new Error(`syntax error at or near "${op}"`); return (r: Row) => a(r) === b(r); };
  const and = () => { let f = test(); while (is('AND')) { i += 1; const g = f; const h = test(); f = (r) => g(r) && h(r); } return f; };
  let rows = [...table];
  if (is('WHERE')) { i += 1; let f = and(); while (is('OR')) { i += 1; const g = f; const h = and(); f = (r) => g(r) || h(r); } rows = rows.filter(f); }
  if (is('ORDER')) {
    i += 2; const keys: { get: (r: Row) => unknown; sign: number }[] = [];
    do { if (is(',')) i += 1; const get = value(); const sign = is('DESC') ? -1 : 1; if (is('DESC') || is('ASC')) i += 1; keys.push({ get, sign }); } while (is(','));
    rows.sort((a, b) => { for (const k of keys) { const x = k.get(a) as string; const y = k.get(b) as string; if (x !== y) return x < y ? -k.sign : k.sign; } return 0; });
  }
  if (is(';')) i += 1;
  if (i < tokens.length) throw new Error(`syntax error at or near "${tokens[i]}"`);
  return rows.map((r) => r['o.id'] as number);
}
```

```ts starter
function ordersQuery(filter: Filter): Query {
  let text = 'SELECT o.id, o.status, o.ship_city FROM orders AS o';
  text += ` WHERE o.status = '${filter.status}'`;
  if (filter.city) text += ` AND o.ship_city = '${filter.city}'`;
  text += ` ORDER BY ${filter.sort}`;
  return { text, values: [] };
}
```

```ts tests
const ids = (filter: Filter) => run(ordersQuery(filter));
test('no filter lists all 30 orders by id', () => {
  const all = ids({ sort: 'id' });
  assert.deepEqual([all.length, all[0], all[29]], [30, 1001, 1030]);
});
test('each filter works alone, and both work together', () => {
  assert.deepEqual(ids({ status: 'shipped', sort: 'id' }), [1026, 1027]);
  assert.deepEqual(ids({ city: 'Sylhet', sort: 'id' }), [1003, 1014, 1022, 1023]);
  assert.deepEqual(ids({ status: 'cancelled', city: 'Dhaka', sort: 'id' }), [1006, 1015]);
});
test('newest and city sort the rows, with the id as tie-breaker', () => {
  assert.deepEqual(ids({ sort: 'newest' }).slice(0, 3), [1030, 1029, 1028]);
  assert.deepEqual(ids({ status: 'delivered', sort: 'city' }).slice(0, 5), [1002, 1008, 1010, 1018, 1001], 'the four Chattogram orders by id, then Dhaka');
});
test('a sort that is not on the list is refused', () => {
  for (const sort of ['price', '', 'constructor', '__proto__', 'o.id; DROP TABLE orders'])
    assert.throws(() => ordersQuery({ sort }), /unknown sort/, `sort = ${JSON.stringify(sort)}`);
});
test('a hostile value finds nothing and breaks nothing', () => {
  assert.deepEqual(ids({ status: "' OR '1'='1", sort: 'id' }), [], 'this status exists on no order');
  assert.deepEqual(ids({ status: 'shipped', city: "' OR '1'='1' --", sort: 'id' }), []);
  assert.deepEqual(ids({ city: "Cox's Bazar", sort: 'id' }), [], 'an ordinary city with an apostrophe');
});
test('the text is the same whatever the values are', () => {
  const calm = ordersQuery({ status: 'paid', city: 'Dhaka', sort: 'id' });
  const hostile = ordersQuery({ status: "x' OR 1=1", city: "'; --", sort: 'id' });
  assert.equal(hostile.text, calm.text, 'a value that changes the SQL text can change what the SQL means');
});
```

```ts solution
const SORTS = new Map<string, string>([
  ['id', 'o.id'],
  ['newest', 'o.placed_at DESC, o.id DESC'],
  ['city', 'o.ship_city, o.id'],
]);

function ordersQuery(filter: Filter): Query {
  const orderBy = SORTS.get(filter.sort);
  if (!orderBy) throw new Error(`unknown sort: ${filter.sort}`);
  const values: unknown[] = [];
  const conditions: string[] = [];
  if (filter.status) { values.push(filter.status); conditions.push(`o.status = $${values.length}`); }
  if (filter.city) { values.push(filter.city); conditions.push(`o.ship_city = $${values.length}`); }
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  return { text: `SELECT o.id, o.status, o.ship_city FROM orders AS o${where} ORDER BY ${orderBy}`, values };
}
```

```ts wrong | Doubles the quotes by hand, so the input is still part of the SQL text
const SORTS = new Map<string, string>([['id', 'o.id'], ['newest', 'o.placed_at DESC, o.id DESC'], ['city', 'o.ship_city, o.id']]);
function ordersQuery(filter: Filter): Query {
  const orderBy = SORTS.get(filter.sort);
  if (!orderBy) throw new Error('unknown sort');
  const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
  const conditions: string[] = [];
  if (filter.status) conditions.push(`o.status = ${quote(filter.status)}`);
  if (filter.city) conditions.push(`o.ship_city = ${quote(filter.city)}`);
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  return { text: `SELECT o.id FROM orders AS o${where} ORDER BY ${orderBy}`, values: [] };
}
```

```ts wrong | Sends the sort as a parameter, which sorts by a constant and does nothing
function ordersQuery(filter: Filter): Query {
  const columns: Record<string, string> = { id: 'o.id', newest: 'o.placed_at', city: 'o.ship_city' };
  if (!Object.hasOwn(columns, filter.sort)) throw new Error('unknown sort');
  const values: unknown[] = []; const conditions: string[] = [];
  if (filter.status) { values.push(filter.status); conditions.push(`o.status = $${values.length}`); }
  if (filter.city) { values.push(filter.city); conditions.push(`o.ship_city = $${values.length}`); }
  values.push(columns[filter.sort]);
  return { text: `SELECT o.id FROM orders AS o${conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''} ORDER BY $${values.length}`, values };
}
```

```ts wrong | Looks the sort up in a plain object, where "constructor" finds something
function ordersQuery(filter: Filter): Query {
  const sorts: Record<string, string> = { id: 'o.id', newest: 'o.placed_at DESC, o.id DESC', city: 'o.ship_city, o.id' };
  if (!sorts[filter.sort]) throw new Error('unknown sort');
  const values: unknown[] = []; const conditions: string[] = [];
  if (filter.status) { values.push(filter.status); conditions.push(`o.status = $${values.length}`); }
  if (filter.city) { values.push(filter.city); conditions.push(`o.ship_city = $${values.length}`); }
  return { text: `SELECT o.id FROM orders AS o${conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''} ORDER BY ${sorts[filter.sort]}`, values };
}
```

hint: Two inputs are values and one is structure. Values go into the `values` list. The structure may only come from text that you wrote.
hint: Push the value first, then use `$${values.length}` as its placeholder. The numbers stay right whichever filters are present.
hint: Use a `Map` for the sorts. With a plain object, `sorts['constructor']` is a function that every object inherits.
why: Look at the last test. It does not ask whether an attack works, it asks whether input can reach the SQL text at all. That is also the question to ask in a code review, because nobody can list every attack.

## code | one-client | Plug the connection leak
see: tx

`saveOrder(pool, statements)` must run all the statements as one transaction. This version works while one customer clicks at a time. When two orders overlap, half of a failed order stays in the database.

Rewrite it so that all statements are saved or none, the caller gets the error, and every borrowed connection goes back to the pool, whatever happens. The pool has `connect()` and `query(text)`. A client has `query(text)` and `release()`. This pool allows 2 connections, and `connect()` fails with a timeout error when both are out.

```ts setup
class Client {
  private tx: string[] | null = null; private aborted = false; free = true;
  constructor(private pool: Pool, readonly id: number) {}
  async query(text: string) {
    await null; await null; // the network
    if (this.free) throw new Error('this client was already released: borrow one with pool.connect()');
    if (text === 'BEGIN' && !this.aborted) { this.tx ??= []; return; }
    if (text === 'COMMIT') { if (this.tx && !this.aborted) this.pool.saved.push(...this.tx); this.tx = null; this.aborted = false; return; }
    if (text === 'ROLLBACK') { this.tx = null; this.aborted = false; return; }
    if (this.aborted) throw new Error('current transaction is aborted, commands ignored until end of transaction block');
    if (text.includes('sold out')) { this.aborted = this.tx !== null; throw new Error('violates check constraint "products_stock_check"'); }
    if (this.tx) this.tx.push(text); else this.pool.saved.push(text);
  }
  release() { if (this.free) throw new Error('Release called on client which has already been released to the pool.'); this.free = true; }
}
class Pool {
  saved: string[] = []; private clients = [new Client(this, 1), new Client(this, 2)];
  get busy() { return this.clients.filter((c) => !c.free).length; }
  async connect(): Promise<Client> {
    const client = this.clients.findLast((c) => c.free);
    if (!client) throw new Error('timeout exceeded when trying to connect');
    client.free = false; return client;
  }
  async query(text: string) { const client = await this.connect(); try { await client.query(text); } finally { client.release(); } }
}
```

```ts starter
async function saveOrder(pool: Pool, statements: string[]): Promise<void> {
  await pool.query('BEGIN');
  for (const text of statements) await pool.query(text);
  await pool.query('COMMIT');
}
```

```ts tests
const good = (n: number) => [`INSERT order ${n}`, `INSERT line of ${n}`, `UPDATE stock for ${n}`];
const bad = (n: number) => [`INSERT order ${n}`, `INSERT line of ${n}`, `UPDATE stock for ${n}: sold out`];
test('one order is saved completely', async () => {
  const pool = new Pool(); await saveOrder(pool, good(1031));
  assert.deepEqual(pool.saved, good(1031));
});
test('a failing order leaves nothing behind, and the caller hears about it', async () => {
  const pool = new Pool();
  await assert.rejects(saveOrder(pool, bad(1031)), /products_stock_check/);
  assert.deepEqual(pool.saved, []);
});
test('two orders at the same moment do not mix', async () => {
  const pool = new Pool();
  const results = await Promise.allSettled([saveOrder(pool, good(1031)), saveOrder(pool, bad(1032))]);
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected']);
  assert.deepEqual(pool.saved, good(1031), 'only the order that worked may be in the database');
});
test('ten failed orders do not use up the pool', async () => {
  const pool = new Pool();
  for (let i = 0; i < 10; i += 1) await saveOrder(pool, bad(1031 + i)).catch(() => {});
  assert.equal(pool.busy, 0, 'connections still borrowed after the ten orders');
  await saveOrder(pool, good(1041));
  assert.deepEqual(pool.saved, good(1041));
});
test('with no connection free, the caller sees the pool\'s own error', async () => {
  const pool = new Pool(); await pool.connect(); await pool.connect();
  await assert.rejects(saveOrder(pool, good(1031)), /timeout exceeded/);
});
```

```ts solution
async function saveOrder(pool: Pool, statements: string[]): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const text of statements) await client.query(text);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
```

```ts wrong | Releases the client only when everything went well
async function saveOrder(pool: Pool, statements: string[]): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const text of statements) await client.query(text);
    await client.query('COMMIT');
    client.release();
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
```

```ts wrong | Rolls back and hides the error, so the customer is told that the order worked
async function saveOrder(pool: Pool, statements: string[]): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const text of statements) await client.query(text);
    await client.query('COMMIT');
  } catch {
    await client.query('ROLLBACK');
  } finally {
    client.release();
  }
}
```

```ts wrong | Releases the client but forgets ROLLBACK, so the next order inherits the broken transaction
async function saveOrder(pool: Pool, statements: string[]): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const text of statements) await client.query(text);
    await client.query('COMMIT');
  } finally {
    client.release();
  }
}
```

hint: A transaction belongs to one connection. Which connection does each `pool.query` use?
hint: Borrow before the `try`. If `connect()` itself fails, there is nothing to roll back and nothing to release.
hint: `finally` runs after success, after an error, and after a `throw` inside `catch`.
why: The leak and the mixed transactions share one cause: nobody owned the connection from the first statement to the last. In a real server the leak shows up hours after the errors that caused it, as requests that hang, because the default pool waits without limit.

## code | n-plus-one | From 31 statements to 2
see: fix-n1

The operations screen loads 30 orders and then the lines of each one. Rewrite `loadOrders(q, maxIds)` so that it sends one statement for the orders and one for their lines.

Use the texts in `SQL`. `q(SQL.linesOfMany, [ids])` takes an array of ids. One array may hold at most `maxIds` ids, so a very long page needs more than one of these statements, and a page without orders needs none. Return the orders in the order they came, each with `items`, a list of `{ name, quantity }`. An order without lines has an empty list.

```ts setup
const SQL = {
  orders: 'SELECT id, status FROM orders ORDER BY id',
  linesOfOne: 'SELECT … FROM order_items … WHERE oi.order_id = $1 ORDER BY p.name',
  linesOfMany: 'SELECT … FROM order_items … WHERE oi.order_id = ANY($1) ORDER BY oi.order_id, p.name',
};
type Line = { order_id: number; name: string; quantity: number };
type Order = { id: number; status: string; items: { name: string; quantity: number }[] };
type Ask = (text: string, values?: unknown[]) => Promise<any[]>;
const names = ['', 'Pocket Wi-Fi router', 'Wireless earbuds', 'Smartphone 128 GB', 'USB-C charger 30 W', 'Rice cooker 1.8 L', 'Steel frying pan 26 cm', 'Cotton panjabi', 'Handloom saree', 'Sylhet black tea 400 g',
  'Mustard oil 1 L', 'Notebook A5, pack of 5', 'Bengali to English dictionary', 'Desk lamp, LED', 'Bluetooth speaker', 'Pressure cooker 5 L'];
const jhuriLines: Line[] = ('1001:9x2,10x1;1002:2x1;1003:5x1,6x1;1004:11x3;1005:7x2;1006:3x1;1007:15x1,9x1;1008:4x2,1x1;1009:3x1,4x1;1010:8x1;1011:9x3,10x2,11x1;1012:12x1,11x2;1013:14x1;1014:9x4;1015:5x1;'
  + '1016:7x1,8x1;1017:2x1,14x1,4x1;1018:5x1;1019:1x1;1020:9x2,10x3;1021:12x2;1022:2x2;1023:6x1,10x2;1024:3x1;1025:7x1,11x4;1026:5x1,6x1;1027:14x1,2x1;1028:12x1;1029:9x5;1030:4x1,2x1')
  .split(';').flatMap((o) => { const [id, lines] = o.split(':'); return lines.split(',').map((l) => { const [p, n] = l.split('x'); return { order_id: Number(id), name: names[Number(p)], quantity: Number(n) }; }); });
// Answers the three statements above and records what was sent.
function server(orders: { id: number; status: string }[], lines: Line[], maxIds: number) {
  const sent: { text: string; values: unknown[] }[] = [];
  const by = (a: Line, b: Line) => a.order_id - b.order_id || (a.name < b.name ? -1 : 1);
  const q: Ask = async (text, values = []) => {
    sent.push({ text, values });
    if (text === SQL.orders) return orders.map((o) => ({ ...o }));
    if (text === SQL.linesOfOne) return lines.filter((l) => l.order_id === values[0]).sort(by).map((l) => ({ ...l }));
    if (text !== SQL.linesOfMany) throw new Error('use one of the statements in SQL');
    const ids = values[0]; if (!Array.isArray(ids)) throw new Error('ANY($1) needs an array: pass [ids], a list with one value that is a list');
    if (ids.length > maxIds) throw new Error(`${ids.length} ids in one array, and the limit is ${maxIds}`);
    const wanted = new Set(ids); return lines.filter((l) => wanted.has(l.order_id)).sort(by).map((l) => ({ ...l }));
  };
  return { q, sent };
}
```

```ts starter
async function loadOrders(q: Ask, maxIds: number): Promise<Order[]> {
  const orders = await q(SQL.orders);
  for (const order of orders) {
    const lines: Line[] = await q(SQL.linesOfOne, [order.id]); // a statement inside a loop
    order.items = lines.map((l) => ({ name: l.name, quantity: l.quantity }));
  }
  return orders;
}
```

```ts tests
const jhuriOrders = Array.from({ length: 30 }, (_, i) => ({ id: 1001 + i, status: i < 25 ? 'delivered' : 'open' }));
test('30 orders cost 2 statements', async () => {
  const { q, sent } = server(jhuriOrders, jhuriLines, 1000);
  const orders = await loadOrders(q, 1000);
  assert.equal(sent.length, 2, 'statements sent');
  assert.equal(orders.length, 30);
});
test('every order has its own lines, sorted by name', async () => {
  const { q } = server(jhuriOrders, jhuriLines, 1000);
  const orders = await loadOrders(q, 1000);
  assert.deepEqual(orders[10], { id: 1011, status: 'delivered', items: [{ name: 'Mustard oil 1 L', quantity: 2 }, { name: 'Notebook A5, pack of 5', quantity: 1 }, { name: 'Sylhet black tea 400 g', quantity: 3 }] });
  assert.equal(orders.reduce((n, o) => n + o.items.length, 0), 47, 'lines on the whole page');
});
test('an order without lines has an empty list, and the page keeps its order', async () => {
  const { q } = server([{ id: 7, status: 'placed' }, { id: 1002, status: 'delivered' }, { id: 5, status: 'placed' }], jhuriLines, 1000);
  assert.deepEqual(await loadOrders(q, 1000), [{ id: 7, status: 'placed', items: [] }, { id: 1002, status: 'delivered', items: [{ name: 'Wireless earbuds', quantity: 1 }] }, { id: 5, status: 'placed', items: [] }]);
});
test('2,500 orders with at most 1,000 ids per array cost 4 statements', async () => {
  const many = Array.from({ length: 2500 }, (_, i) => ({ id: i + 1, status: 'delivered' }));
  const { q, sent } = server(many, many.map((o) => ({ order_id: o.id, name: 'Sylhet black tea 400 g', quantity: 1 })), 1000);
  const orders = await loadOrders(q, 1000);
  assert.ok(orders.every((o) => o.items.length === 1), 'every order still has its line');
  assert.equal(sent.length, 4, 'statements sent');
});
test('an empty shop does not ask for lines at all', async () => {
  const { q, sent } = server([], [], 1000);
  assert.deepEqual(await loadOrders(q, 1000), []);
  assert.equal(sent.length, 1, 'statements sent');
});
```

```ts solution
async function loadOrders(q: Ask, maxIds: number): Promise<Order[]> {
  const rows: { id: number; status: string }[] = await q(SQL.orders);
  const orders: Order[] = rows.map((row) => ({ ...row, items: [] }));
  const byId = new Map(orders.map((o) => [o.id, o]));
  const ids = orders.map((o) => o.id);
  for (let from = 0; from < ids.length; from += maxIds) {
    const lines: Line[] = await q(SQL.linesOfMany, [ids.slice(from, from + maxIds)]);
    for (const { order_id, name, quantity } of lines) byId.get(order_id)?.items.push({ name, quantity });
  }
  return orders;
}
```

```ts wrong | Runs the 30 small statements at once, which is quicker to wait for and still 31 statements
async function loadOrders(q: Ask, maxIds: number): Promise<Order[]> {
  const orders = await q(SQL.orders);
  return Promise.all(orders.map(async (o) => ({ ...o, items: (await q(SQL.linesOfOne, [o.id])).map((l: Line) => ({ name: l.name, quantity: l.quantity })) })));
}
```

```ts wrong | Builds the page from the lines, so an order without lines disappears
async function loadOrders(q: Ask, maxIds: number): Promise<Order[]> {
  const rows = await q(SQL.orders);
  const found = new Map<number, Order>();
  for (let from = 0; from < rows.length; from += maxIds) {
    const lines: Line[] = await q(SQL.linesOfMany, [rows.slice(from, from + maxIds).map((o) => o.id)]);
    for (const l of lines) {
      if (!found.has(l.order_id)) found.set(l.order_id, { ...rows.find((o) => o.id === l.order_id), items: [] });
      found.get(l.order_id)!.items.push({ name: l.name, quantity: l.quantity });
    }
  }
  return [...found.values()];
}
```

hint: Collect the ids first: `orders.map((o) => o.id)`. Then `q(SQL.linesOfMany, [ids])`.
hint: A `Map` from order id to order finds the owner of each line at once.
hint: For the limit, step through the ids with `slice(from, from + maxIds)`.
why: Sending the 30 statements in parallel looks like a fix on a laptop. In production it takes 30 connections from the pool for one page, which turns one slow screen into a slow shop.

## sql | migration | Require a value that old rows do not have
see: migrations

`orders.channel` must say where each order came from, and must never be empty. For old orders, the rule is: an order that has at least one `mobile_wallet` payment, whatever its status, came from the `app`. Every other order, also one without any payment, came from the `web`.

The script below fails, because 30 rows exist already and none has a channel. Write the statements that add the column, fill in the old rows by the rule, and then require it. New orders get no default: an insert without a channel must be refused.

```sql starter
ALTER TABLE orders ADD COLUMN channel text NOT NULL;
```

```sql verify
-- Old orders got their channel by the rule
SELECT channel, count(*) AS orders, min(id) AS first, max(id) AS last FROM orders GROUP BY channel ORDER BY channel;
-- No old order was added or lost
SELECT count(*) FROM orders;
-- An order without a channel is refused
INSERT INTO orders (customer_id, status, placed_at, ship_city) VALUES (12, 'placed', '2026-10-29 09:00+06', 'Chattogram');
-- An order with a channel is accepted
INSERT INTO orders (customer_id, status, placed_at, ship_city, channel) VALUES (12, 'placed', '2026-10-29 09:00+06', 'Chattogram', 'app') RETURNING channel;
```

```sql variant
INSERT INTO orders (id, customer_id, status, placed_at, ship_city) VALUES (2001, 11, 'placed', '2026-10-28 10:00+06', 'Dhaka'), (2002, 11, 'placed', '2026-10-28 11:00+06', 'Dhaka');
INSERT INTO payments (order_id, method, amount, status) VALUES (2001, 'mobile_wallet', 500, 'failed'), (2001, 'card', 500, 'pending');
```

```sql solution
ALTER TABLE orders ADD COLUMN channel text;

UPDATE orders SET channel = CASE
  WHEN EXISTS (SELECT 1 FROM payments AS p WHERE p.order_id = orders.id AND p.method = 'mobile_wallet') THEN 'app'
  ELSE 'web'
END
WHERE channel IS NULL;

ALTER TABLE orders ADD CONSTRAINT orders_channel_nn CHECK (channel IS NOT NULL) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_channel_nn;
ALTER TABLE orders ALTER COLUMN channel SET NOT NULL;
ALTER TABLE orders DROP CONSTRAINT orders_channel_nn;
```

```sql wrong | One default for everybody, which is quick and gives app orders the wrong channel
ALTER TABLE orders ADD COLUMN channel text NOT NULL DEFAULT 'web';
```

```sql wrong | Fills in from a join with payments, so orders without a payment stay empty
ALTER TABLE orders ADD COLUMN channel text;
UPDATE orders SET channel = CASE WHEN p.method = 'mobile_wallet' THEN 'app' ELSE 'web' END
FROM payments AS p WHERE p.order_id = orders.id;
ALTER TABLE orders ALTER COLUMN channel SET NOT NULL;
```

```sql wrong | Fills in the old rows and forgets to require the column
ALTER TABLE orders ADD COLUMN channel text;
UPDATE orders SET channel = CASE
  WHEN id IN (SELECT order_id FROM payments WHERE method = 'mobile_wallet') THEN 'app' ELSE 'web' END;
```

hint: Three steps: add the column so that it may be empty, fill it, then require it.
hint: Order 1017 has two payments, and orders 1015 and 1030 have none. `EXISTS` in a `CASE` gives one answer for each order, whatever the number of payments.
hint: `ALTER TABLE … ALTER COLUMN channel SET NOT NULL` passes the checks here. On a large live table, add the validated `CHECK` before it, or on PostgreSQL 18 a `NOT NULL channel NOT VALID` constraint, so that no scan runs under the strongest lock.
why: The variant has an order with two payments and one with none, because real tables always do. A backfill that meets a row it did not expect either stops the migration at `SET NOT NULL`, which is the good case, or stores a wrong value that nobody notices.
