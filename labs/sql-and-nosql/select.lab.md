---
title: Build the storefront's product list
minutes: 40
goal: Fix two filters that return wrong rows without an error, then write the engine that runs a SELECT in its real order and a page that never repeats or skips a row.
---
Nothing in this lab fails with an error message. That is the point: every broken version here runs, returns rows and looks fine. Your job is to notice which rows are wrong, and then to build the two mechanisms behind them yourself.

## sql | sidebar | Fix the filter sidebar
see: precedence

A customer ticks "Audio" (category 3) and "Cookware" (category 5), "in stock only", and a price from 1,000 to 3,000 taka, both ends included. Only active products are for sale. The code that builds the query forgot something, and the page shows a product that costs too much, two that nobody can buy, and two that are neither Audio nor Cookware.

Return `id`, `name` and `price`, cheapest first, with `id` as the tie-breaker.

ordered: yes

```sql starter
SELECT id, name, price
FROM products
WHERE category_id = 3 OR category_id = 5
  AND active AND stock > 0
  OR price BETWEEN 1000 AND 3000
ORDER BY price, id;
```

```sql solution
SELECT id, name, price
FROM products
WHERE (category_id = 3 OR category_id = 5)
  AND active AND stock > 0
  AND price BETWEEN 1000 AND 3000
ORDER BY price, id;
```

```sql variant
INSERT INTO products (sku, name, category_id, price, stock, active) VALUES
  ('LAB-01', 'Lab radio', 3, 3000, 4, true), ('LAB-02', 'Lab headset', 3, 1000, 4, true), ('LAB-03', 'Lab amplifier', 3, 2000, 0, true),
  ('LAB-04', 'Lab kettle', 5, 2000, 4, false), ('LAB-05', 'Lab pot', 5, 1800, 4, true), ('LAB-06', 'Lab megaphone', 3, 9000, 4, true), ('LAB-07', 'Lab stool', 4, 1500, 4, true);
```

```sql wrong | Turns the last OR into AND and still has no parentheses, so every Audio product passes
SELECT id, name, price
FROM products
WHERE category_id = 3 OR category_id = 5
  AND active AND stock > 0
  AND price BETWEEN 1000 AND 3000
ORDER BY price, id;
```

```sql wrong | Leaves out the two ends of the price range
SELECT id, name, price
FROM products
WHERE category_id IN (3, 5)
  AND active AND stock > 0
  AND price > 1000 AND price < 3000
ORDER BY price, id;
```

```sql wrong | Reads the two ticks as a range, which lets in category 4 between them
SELECT id, name, price
FROM products
WHERE category_id BETWEEN 3 AND 5
  AND active AND stock > 0
  AND price BETWEEN 1000 AND 3000
ORDER BY price, id;
```

hint: `AND` binds tighter than `OR`. Put parentheses where the database puts them, and read the condition aloud.
hint: The two ticks are one question ("is it in one of these categories?"). Everything else must hold as well.
why: `category_id IN (3, 5)` avoids the problem, because a list in one predicate cannot fall apart. Code that builds filters from ticked boxes should produce `IN` lists or wrap every group in parentheses, always.

## sql | september | Count a month without losing its last day
see: dates

Finance wants every order placed in September 2026: `id` and `placed_at`, sorted by `placed_at` and then `id`. Order 1031, placed on 30 September at 19:00, is in the table, and this report misses it.

ordered: yes

```sql before
INSERT INTO orders (id, customer_id, status, placed_at, ship_city) VALUES (1031, 11, 'placed', '2026-09-30 19:00+06', 'Dhaka');
```

```sql starter
SELECT id, placed_at
FROM orders
WHERE placed_at BETWEEN '2026-09-01' AND '2026-09-30'
ORDER BY placed_at, id;
```

```sql solution
SELECT id, placed_at
FROM orders
WHERE placed_at >= '2026-09-01'
  AND placed_at < '2026-10-01'
ORDER BY placed_at, id;
```

```sql variant
INSERT INTO orders (id, customer_id, status, placed_at, ship_city) VALUES
  (1032, 11, 'placed', '2026-09-30 23:59:30+06', 'Dhaka'), (1033, 12, 'placed', '2026-10-01 00:00+06', 'Dhaka'), (1034, 12, 'placed', '2026-09-01 00:00+06', 'Dhaka'),
  (1035, 11, 'placed', '2025-09-15 12:00+06', 'Dhaka'), (1036, 11, 'placed', '2026-08-31 23:00+06', 'Dhaka'), (1037, 12, 'placed', '2026-09-30 23:59:59.5+06', 'Dhaka');
```

```sql wrong | Patches the end to 23:59, which loses the last minute
SELECT id, placed_at
FROM orders
WHERE placed_at BETWEEN '2026-09-01' AND '2026-09-30 23:59'
ORDER BY placed_at, id;
```

```sql wrong | Ends on 1 October with BETWEEN, which includes midnight of the next month
SELECT id, placed_at
FROM orders
WHERE placed_at BETWEEN '2026-09-01' AND '2026-10-01'
ORDER BY placed_at, id;
```

```sql wrong | Ends at 23:59:59, which still misses the last second
SELECT id, placed_at
FROM orders
WHERE placed_at BETWEEN '2026-09-01' AND '2026-09-30 23:59:59'
ORDER BY placed_at, id;
```

```sql wrong | Looks at the month alone, so September of every year is counted
SELECT id, placed_at
FROM orders
WHERE extract(month FROM placed_at) = 9
ORDER BY placed_at, id;
```

hint: `'2026-09-30'` compared with a timestamp means midnight at the **start** of the 30th.
hint: Say "before 1 October" and not "up to the end of 30 September".
why: With half-open ranges, one month's end is the next month's start, so twelve monthly reports add up to the year exactly. No order is in two of them, and none is in no month at all.

## code | engine | Run a query in its real order
see: logical-order

Write `run(rows, query)`, a small engine for `SELECT`. The parts of the query arrive as an object, and the order you apply them in decides whether the answer is right.

- `where(row)` gets a **table** row and gives `true`, `false` or `null` (unknown).
- `select` has one function per output column. Each gets a table row.
- `distinct` removes output rows that are equal in every column.
- `orderBy` is a list of `[output column, 'ASC' | 'DESC']`. Later keys only break ties.
- `limit` keeps that many rows.

`compare(a, b)` is given. It returns a negative number, 0 or a positive number, and it treats `null` as larger than everything, as PostgreSQL does. Do not change the `rows` you are given.

```ts setup
type Value = number | string | boolean | null;
type Row = Record<string, Value>;
type Query = {
  where?: (row: Row) => boolean | null;
  select: Record<string, (row: Row) => Value>;
  distinct?: boolean;
  orderBy?: [column: string, direction: 'ASC' | 'DESC'][];
  limit?: number;
};
function compare(a: Value, b: Value): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  return a < b ? -1 : a > b ? 1 : 0;
}
const products: Row[] = [
  { id: 6, name: 'Frying pan', price: 1250, stock: 0, active: true, category: 'Cookware' },
  { id: 8, name: 'Handloom saree', price: 4200, stock: 1, active: true, category: 'Clothing' },
  { id: 9, name: 'Black tea', price: 380, stock: 120, active: true, category: 'Groceries' },
  { id: 10, name: 'Mustard oil', price: 290, stock: 75, active: true, category: 'Groceries' },
  { id: 11, name: 'Notebook', price: 240, stock: 200, active: true, category: 'Books' },
  { id: 15, name: 'Pressure cooker', price: 2900, stock: 0, active: false, category: 'Cookware' },
];
```

```ts starter
function run(rows: Row[], query: Query): Row[] {
  let out = rows;
  if (query.limit !== undefined) out = out.slice(0, query.limit);
  if (query.where) out = out.filter((row) => query.where!(row));
  // select, distinct and orderBy are missing, and what is here is in the wrong order
  return out;
}
```

```ts tests
const col = (list: Row[], name: string) => list.map((r) => r[name]);
const id = (r: Row) => r.id;
const price = (r: Row) => r.price;
test('SELECT builds each output row from a table row', () => {
  assert.deepEqual(run(products, { select: { name: (r) => r.name, sale: (r) => Number(r.price) * 2 } })[0], { name: 'Frying pan', sale: 2500 });
});
test('the chapter\'s budget picks: notebook, then oil', () => {
  const q: Query = { select: { id, price }, where: (r) => r.active === true && Number(r.stock) > 0 && Number(r.price) < 2000, orderBy: [['price', 'ASC']], limit: 2 };
  assert.deepEqual(col(run(products, q), 'id'), [11, 10], 'LIMIT must cut the sorted rows, not the table');
});
test('WHERE keeps only true, and drops unknown', () => {
  const rows: Row[] = [{ id: 1, phone: null }, { id: 2, phone: '01800-000102' }];
  const q: Query = { select: { id }, where: (r) => (r.phone === null ? null : r.phone !== '01700-000101') };
  assert.deepEqual(col(run(rows, q), 'id'), [2]);
});
test('an alias does not exist yet when WHERE runs', () => {
  let seen = false;
  run(products, { select: { sale: (r) => Number(r.price) * 0.9 }, where: (r) => { if ('sale' in r) seen = true; return true; } });
  assert.equal(seen, false, 'WHERE was given an output row; it must be given the table row');
});
test('ORDER BY can use an alias that SELECT made', () => {
  const q: Query = { select: { id, shelf: (r) => Number(r.price) * Number(r.stock) }, orderBy: [['shelf', 'DESC'], ['id', 'ASC']] };
  assert.deepEqual(col(run(products, q), 'id'), [11, 9, 10, 8, 6, 15]);
});
test('DISTINCT runs before LIMIT', () => {
  const q: Query = { select: { category: (r) => r.category }, distinct: true, orderBy: [['category', 'DESC']], limit: 3 };
  assert.deepEqual(col(run(products, q), 'category'), ['Groceries', 'Cookware', 'Clothing'], 'there are four different categories, so a LIMIT of 3 must return three different ones');
});
test('DISTINCT compares every column as a value: two NULLs are equal, and NULL is not empty text', () => {
  const rows: Row[] = [{ city: null, note: 'x' }, { city: '', note: 'x' }, { city: null, note: 'x' }];
  const out = run(rows, { select: { city: (r) => r.city, note: (r) => r.note }, distinct: true });
  assert.deepEqual(col(out, 'city'), [null, '']);
});
test('LIMIT 0 returns no rows', () => {
  assert.equal(run(products, { select: { id }, limit: 0 }).length, 0, '0 is a limit; only a missing limit means "all rows"');
});
test('NULL sorts last in ASC and first in DESC', () => {
  const rows: Row[] = [{ id: 1025, at: '10-18' }, { id: 1026, at: null }, { id: 1024, at: '10-07' }];
  const at = (r: Row) => r.at;
  assert.deepEqual(col(run(rows, { select: { id, at }, orderBy: [['at', 'ASC']] }), 'id'), [1024, 1025, 1026]);
  assert.deepEqual(col(run(rows, { select: { id, at }, orderBy: [['at', 'DESC']] }), 'id'), [1026, 1025, 1024]);
});
test('the table itself is left alone', () => {
  run(products, { select: { id, price }, orderBy: [['price', 'ASC']] });
  assert.deepEqual(col(products, 'id'), [6, 8, 9, 10, 11, 15], 'a query must not reorder or change the rows it reads');
});
```

```ts solution
function run(rows: Row[], query: Query): Row[] {
  const kept = rows.filter((row) => !query.where || query.where(row) === true);
  let out = kept.map((row) => Object.fromEntries(Object.entries(query.select).map(([name, fn]) => [name, fn(row)])) as Row);
  if (query.distinct) {
    const seen = new Set<string>();
    out = out.filter((row) => {
      const key = JSON.stringify(Object.values(row));
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  const keys = query.orderBy ?? [];
  out.sort((a, b) => {
    for (const [name, direction] of keys) {
      const c = compare(a[name], b[name]);
      if (c !== 0) return direction === 'DESC' ? -c : c;
    }
    return 0;
  });
  return query.limit === undefined ? out : out.slice(0, query.limit);
}
```

```ts wrong | Cuts to LIMIT before DISTINCT has removed the duplicates
function run(rows: Row[], query: Query): Row[] {
  let out = rows.filter((row) => !query.where || query.where(row) === true)
    .map((row) => Object.fromEntries(Object.entries(query.select).map(([n, fn]) => [n, fn(row)])) as Row);
  out.sort((a, b) => { for (const [n, d] of query.orderBy ?? []) { const c = compare(a[n], b[n]); if (c) return d === 'DESC' ? -c : c; } return 0; });
  if (query.limit !== undefined) out = out.slice(0, query.limit);
  if (query.distinct) out = out.filter((row, i) => out.findIndex((o) => JSON.stringify(o) === JSON.stringify(row)) === i);
  return out;
}
```

```ts wrong | Runs SELECT before WHERE, in the order the clauses are written
function run(rows: Row[], query: Query): Row[] {
  let out = rows.map((row) => ({ ...row, ...Object.fromEntries(Object.entries(query.select).map(([n, fn]) => [n, fn(row)])) }) as Row);
  out = out.filter((row) => !query.where || query.where(row) === true)
    .map((row) => Object.fromEntries(Object.keys(query.select).map((n) => [n, row[n]])) as Row);
  if (query.distinct) out = out.filter((row, i) => out.findIndex((o) => JSON.stringify(o) === JSON.stringify(row)) === i);
  out.sort((a, b) => { for (const [n, d] of query.orderBy ?? []) { const c = compare(a[n], b[n]); if (c) return d === 'DESC' ? -c : c; } return 0; });
  return query.limit === undefined ? out : out.slice(0, query.limit);
}
```

```ts wrong | Reads a limit of 0 as "no limit"
function run(rows: Row[], query: Query): Row[] {
  let out = rows.filter((row) => !query.where || query.where(row) === true)
    .map((row) => Object.fromEntries(Object.entries(query.select).map(([n, fn]) => [n, fn(row)])) as Row);
  if (query.distinct) out = out.filter((row, i) => out.findIndex((o) => JSON.stringify(o) === JSON.stringify(row)) === i);
  out.sort((a, b) => { for (const [n, d] of query.orderBy ?? []) { const c = compare(a[n], b[n]); if (c) return d === 'DESC' ? -c : c; } return 0; });
  return query.limit ? out.slice(0, query.limit) : out;
}
```

```ts wrong | Joins the columns with commas for DISTINCT, so NULL and empty text look the same
function run(rows: Row[], query: Query): Row[] {
  let out = rows.filter((row) => !query.where || query.where(row) === true)
    .map((row) => Object.fromEntries(Object.entries(query.select).map(([n, fn]) => [n, fn(row)])) as Row);
  const key = (row: Row) => Object.values(row).join(',');
  if (query.distinct) out = out.filter((row, i) => out.findIndex((o) => key(o) === key(row)) === i);
  out.sort((a, b) => { for (const [n, d] of query.orderBy ?? []) { const c = compare(a[n], b[n]); if (c) return d === 'DESC' ? -c : c; } return 0; });
  return query.limit === undefined ? out : out.slice(0, query.limit);
}
```

hint: The order is WHERE, SELECT, DISTINCT, ORDER BY, LIMIT. Write one step per line, and run the checks after each.
hint: For `distinct`, turn each output row into a text key with `JSON.stringify` and keep the first row of each key.
hint: For `DESC`, flip the sign of `compare`. That also moves the nulls to the front.
why: PostgreSQL may do the work in another order when the answer is the same, and it is judged against the order you just wrote. When a query surprises you, walk its rows through these five lines.

## code | keyset | Page through a list that keeps changing
see: paging

Support reads the newest orders a page at a time, while new orders arrive. With `OFFSET`, rows repeat and vanish. Write the keyset version.

`nextPage(orders, after, size)` returns the next `size` orders, newest first: by `placedAt` descending, then `id` descending. `after` is the last order the reader saw, or `null` for the first page. The list arrives in no particular order.

```ts setup
type Order = { id: number; placedAt: string }; // times are ISO text, so they sort as text
const at = (id: number, placedAt: string): Order => ({ id, placedAt });
function feed(): Order[] {
  return [
    at(1025, '2026-10-14T19:30'), at(1028, '2026-10-27T09:25'), at(1026, '2026-10-25T11:15'), at(1030, '2026-10-29T08:50'),
    at(1024, '2026-10-05T10:05'), at(1027, '2026-10-26T13:40'), at(1029, '2026-10-28T21:05'),
  ];
}
```

```ts starter
function nextPage(orders: Order[], after: Order | null, size: number): Order[] {
  const sorted = [...orders].sort((a, b) => (a.placedAt < b.placedAt ? 1 : -1));
  const seen = after ? sorted.findIndex((o) => o.id === after.id) + 1 : 0;
  return sorted.slice(seen, seen + size);
}
```

```ts tests
const ids = (list: Order[]) => list.map((o) => o.id);
function readAll(orders: Order[], size: number, between: (page: number) => void = () => {}): number[] {
  const out: number[] = [];
  let last: Order | null = null;
  for (let page = 1; page <= 50; page += 1) {
    const rows = nextPage(orders, last, size);
    if (!rows.length) return out;
    out.push(...ids(rows));
    last = rows[rows.length - 1];
    between(page);
  }
  throw new Error('50 pages and still not finished: the reader is going round in circles');
}
test('the first page has the newest orders', () => {
  assert.deepEqual(ids(nextPage(feed(), null, 3)), [1030, 1029, 1028]);
});
test('page after page covers every order once', () => {
  assert.deepEqual(readAll(feed(), 3), [1030, 1029, 1028, 1027, 1026, 1025, 1024]);
});
test('orders placed in the same second are neither lost nor repeated', () => {
  const same = [1, 2, 3, 4, 5].map((id) => at(id, '2026-10-29T09:00'));
  assert.deepEqual(readAll([same[2], same[0], same[4], same[1], same[3]], 2), [5, 4, 3, 2, 1]);
});
test('a phone order typed in late has a high id and an old time, and still gets its place', () => {
  assert.deepEqual(readAll([...feed(), at(1031, '2026-10-20T18:00')], 3), [1030, 1029, 1028, 1027, 1026, 1031, 1025, 1024], 'the time decides; the id counts only when two times are equal');
});
test('a new order at the top does not shift the next page', () => {
  const orders = feed();
  const seen = readAll(orders, 2, (page) => { if (page === 1) orders.push(at(1031, '2026-10-29T09:10')); });
  assert.deepEqual(seen, [1030, 1029, 1028, 1027, 1026, 1025, 1024]);
});
test('the reader goes on even when the last order they saw is deleted', () => {
  const orders = feed();
  const seen = readAll(orders, 2, (page) => { if (page === 1) orders.splice(orders.findIndex((o) => o.id === 1029), 1); });
  assert.deepEqual(seen, [1030, 1029, 1028, 1027, 1026, 1025, 1024], 'compare with the values of the last row; do not look the row up');
});
```

```ts solution
function nextPage(orders: Order[], after: Order | null, size: number): Order[] {
  const older = (a: Order, b: Order) => a.placedAt < b.placedAt || (a.placedAt === b.placedAt && a.id < b.id);
  return orders
    .filter((o) => !after || older(o, after))
    .sort((a, b) => (older(a, b) ? 1 : -1))
    .slice(0, size);
}
```

```ts wrong | Compares only the time, so orders from the same second are skipped
function nextPage(orders: Order[], after: Order | null, size: number): Order[] {
  return orders
    .filter((o) => !after || o.placedAt < after.placedAt)
    .sort((a, b) => (a.placedAt === b.placedAt ? b.id - a.id : a.placedAt < b.placedAt ? 1 : -1))
    .slice(0, size);
}
```

```ts wrong | Demands an older time and also a smaller id, which is not how a pair is compared
function nextPage(orders: Order[], after: Order | null, size: number): Order[] {
  return orders
    .filter((o) => !after || (o.placedAt <= after.placedAt && o.id < after.id))
    .sort((a, b) => (a.placedAt === b.placedAt ? b.id - a.id : a.placedAt < b.placedAt ? 1 : -1))
    .slice(0, size);
}
```

```ts wrong | Uses the id as if it were the time, which works only while orders are entered as they arrive
function nextPage(orders: Order[], after: Order | null, size: number): Order[] {
  return orders.filter((o) => !after || o.id < after.id).sort((a, b) => b.id - a.id).slice(0, size);
}
```

hint: This is `WHERE (placed_at, id) < (last_placed_at, last_id)`. The pair is compared left to right: the time decides, and the `id` counts only when the times are equal.
hint: You never need to find `after` in the list. Its two values are enough, even if the row is gone.
why: The cursor is a position in the sort order and not a count of rows, so nothing above it can move it. With an index on the same two columns, the database starts reading at that position, and page 5,000 costs what page 1 did.
