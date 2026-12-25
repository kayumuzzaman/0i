---
title: Keep every row and still see the total
minutes: 45
goal: Repair a statement whose balances skip a line, build ranks and running totals from nothing, and answer two "per group" questions that GROUP BY cannot.
---
`GROUP BY` would be easier if you were allowed to throw the rows away. In these four tasks you are not. Watch for the two traps from the chapter, ties and the default frame, because each task has one of them in it.

## sql | statement | A balance on every line
see: peers
ordered: yes

Jhuri tries out a store wallet, in the table `wallet (id, customer_id, at, amount)`. Money in is positive and money out is negative. The statement below should show each customer's balance after **every** line. Ayesha complains: at 10:00 a payment and a refund were booked together, and both lines show the same balance.

Fix the balance. Keep the columns and the final sort as they are.

```sql before
CREATE TABLE wallet (id integer PRIMARY KEY, customer_id integer NOT NULL, at timestamptz NOT NULL, amount integer NOT NULL);
INSERT INTO wallet VALUES
  (1, 1, '2026-10-20 09:00+06', 5000), (4, 1, '2026-10-20 12:00+06', -950), (3, 1, '2026-10-20 10:00+06', 500), (2, 1, '2026-10-20 10:00+06', -3200),
  (5, 2, '2026-10-21 09:00+06', 2000), (6, 2, '2026-10-21 18:00+06', -650);
```

```sql starter
SELECT id, customer_id, amount,
       sum(amount) OVER (PARTITION BY customer_id ORDER BY at) AS balance
FROM wallet
ORDER BY customer_id, at, id;
```

```sql solution
SELECT id, customer_id, amount,
       sum(amount) OVER (PARTITION BY customer_id ORDER BY at, id
                         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS balance
FROM wallet
ORDER BY customer_id, at, id;
```

```sql variant
INSERT INTO wallet VALUES (9, 2, '2026-10-21 18:00+06', 100), (8, 2, '2026-10-21 18:00+06', -300), (7, 3, '2026-10-19 08:00+06', 700),
  (10, 3, '2026-10-19 09:00+06', 500), (11, 3, '2026-10-19 09:00+06', -200),
  (12, 3, '2026-10-18 20:00+06', 150); -- a line typed in a day late: the highest id, the earliest time
```

```sql wrong | Adds ROWS and no tie-breaker, so two lines booked together may be added in either order
SELECT id, customer_id, amount,
       sum(amount) OVER (PARTITION BY customer_id ORDER BY at
                         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS balance
FROM wallet
ORDER BY customer_id, at, id;
```

```sql wrong | Adds the lines in id order, but a line typed in late has a high id and an early time
SELECT id, customer_id, amount,
       sum(amount) OVER (PARTITION BY customer_id ORDER BY id) AS balance
FROM wallet
ORDER BY customer_id, at, id;
```

```sql wrong | Loses the partition, so one customer's balance runs on into the next
SELECT id, customer_id, amount,
       sum(amount) OVER (ORDER BY at, id) AS balance
FROM wallet
ORDER BY customer_id, at, id;
```

```sql wrong | Breaks the tie with the amount, which adds the lines in another order than the statement shows
SELECT id, customer_id, amount,
       sum(amount) OVER (PARTITION BY customer_id ORDER BY at, amount) AS balance
FROM wallet
ORDER BY customer_id, at, id;
```

hint: Two rows with the same `at` are peers. The default frame runs to the last peer, so both lines include both amounts.
hint: What could you add to the `ORDER BY` inside `OVER` so that no two rows are equal?
why: Adding `id` alone is enough here, because without peers the default frame and `ROWS` agree. Writing the frame out as well tells the next reader that one line at a time is what you meant.

## code | engine | Build ranks and running totals
see: ranking

Write `over(rows, spec, fn)`. It returns one number for each row, **in the order in which the rows were given**, as a window function would compute it.

- `spec.partitionBy` is a column name. Without it, all rows are one partition.
- `spec.orderBy` is a list of `[column, 'ASC' | 'DESC']`. Without it, all rows of a partition are peers.
- `fn` is `'row_number'`, `'rank'`, `'dense_rank'`, or `{ sum: column, frame }`. The frame `'ROWS'` stops at the current row. The frame `'RANGE'` is PostgreSQL's default and stops at the last peer of the current row.

`compareBy(a, b, orderBy)` is given. It returns 0 when two rows are peers.

```ts setup
type Row = Record<string, string | number>;
type Order = [column: string, direction: 'ASC' | 'DESC'][];
type Spec = { partitionBy?: string; orderBy?: Order };
type Fn = 'row_number' | 'rank' | 'dense_rank' | { sum: string; frame: 'RANGE' | 'ROWS' };
function compareBy(a: Row, b: Row, orderBy: Order = []): number {
  for (const [column, direction] of orderBy) {
    if (a[column] === b[column]) continue;
    return (a[column] < b[column] ? -1 : 1) * (direction === 'DESC' ? -1 : 1);
  }
  return 0;
}
const sold: Row[] = [
  { product: 'Rice cooker', category: 'Cookware', units: 3 }, { product: 'Panjabi', category: 'Clothing', units: 4 },
  { product: 'Charger', category: 'Phones', units: 5 }, { product: 'Frying pan', category: 'Cookware', units: 3 },
  { product: 'Dictionary', category: 'Books', units: 4 }, { product: 'Speaker', category: 'Audio', units: 3 },
];
```

```ts starter
function over(rows: Row[], spec: Spec, fn: Fn): number[] {
  // 1. put the row numbers 0, 1, 2 ... into partitions
  // 2. sort each partition with compareBy
  // 3. walk along it, and write each answer at the row's original place
  return rows.map(() => 0);
}
```

```ts tests
const best: Spec = { orderBy: [['units', 'DESC']] };
const named = (rows: Row[], spec: Spec, fn: Fn) => Object.fromEntries(over(rows, spec, fn).map((n, i) => [String(rows[i].product), n]));
test('row_number gives every row its own number', () => {
  assert.deepEqual(named(sold, { orderBy: [['units', 'DESC'], ['product', 'ASC']] }, 'row_number'),
    { Charger: 1, Dictionary: 2, Panjabi: 3, 'Frying pan': 4, 'Rice cooker': 5, Speaker: 6 });
});
test('rank leaves a gap after a tie', () => {
  assert.deepEqual(named(sold, best, 'rank'), { Charger: 1, Dictionary: 2, Panjabi: 2, 'Frying pan': 4, 'Rice cooker': 4, Speaker: 4 });
});
test('dense_rank leaves none', () => {
  assert.deepEqual(named(sold, best, 'dense_rank'), { Charger: 1, Dictionary: 2, Panjabi: 2, 'Frying pan': 3, 'Rice cooker': 3, Speaker: 3 });
});
test('the default frame gives peers the same running total', () => {
  assert.deepEqual(named(sold, best, { sum: 'units', frame: 'RANGE' }), { Charger: 5, Dictionary: 13, Panjabi: 13, 'Frying pan': 22, 'Rice cooker': 22, Speaker: 22 });
});
test('ROWS adds one row at a time', () => {
  assert.deepEqual(named(sold, { orderBy: [['units', 'DESC'], ['product', 'ASC']] }, { sum: 'units', frame: 'ROWS' }),
    { Charger: 5, Dictionary: 9, Panjabi: 13, 'Frying pan': 16, 'Rice cooker': 19, Speaker: 22 });
});
test('without ORDER BY, every row gets the total of its partition', () => {
  assert.deepEqual(named(sold, { partitionBy: 'category' }, { sum: 'units', frame: 'RANGE' }),
    { 'Rice cooker': 6, 'Frying pan': 6, Panjabi: 4, Charger: 5, Dictionary: 4, Speaker: 3 });
  assert.deepEqual(over(sold, {}, { sum: 'units', frame: 'RANGE' }), [22, 22, 22, 22, 22, 22]);
});
test('ranks start again in each partition', () => {
  assert.deepEqual(named(sold, { partitionBy: 'category', orderBy: [['product', 'ASC']] }, 'row_number'),
    { 'Frying pan': 1, 'Rice cooker': 2, Panjabi: 1, Charger: 1, Dictionary: 1, Speaker: 1 });
  assert.deepEqual(named(sold, { partitionBy: 'category', orderBy: [['units', 'DESC']] }, 'dense_rank'),
    { 'Frying pan': 1, 'Rice cooker': 1, Panjabi: 1, Charger: 1, Dictionary: 1, Speaker: 1 }, 'dense_rank starts at 1 again too');
});
test('peers are equal in every ORDER BY column, not only in the first', () => {
  assert.deepEqual(named(sold, { orderBy: [['units', 'DESC'], ['category', 'ASC']] }, 'rank'),
    { Charger: 1, Dictionary: 2, Panjabi: 3, Speaker: 4, 'Frying pan': 5, 'Rice cooker': 5 });
});
test('the input keeps its order', () => {
  over(sold, best, 'rank');
  assert.equal(sold[0].product, 'Rice cooker', 'sort a list of positions, not the rows you were given');
});
test('with ROWS, peers get different running totals', () => {
  assert.deepEqual(over(sold, best, { sum: 'units', frame: 'ROWS' }).sort((a, b) => a - b), [5, 9, 13, 16, 19, 22]);
});
```

```ts solution
function over(rows: Row[], spec: Spec, fn: Fn): number[] {
  const out: number[] = rows.map(() => 0);
  const partitions = new Map<string | number, number[]>();
  rows.forEach((row, i) => {
    const key = spec.partitionBy ? row[spec.partitionBy] : '';
    partitions.set(key, [...(partitions.get(key) ?? []), i]);
  });
  for (const part of partitions.values()) {
    part.sort((a, b) => compareBy(rows[a], rows[b], spec.orderBy));
    const peers = (i: number, j: number) => compareBy(rows[part[i]], rows[part[j]], spec.orderBy) === 0;
    let rank = 0; let dense = 0; let sum = 0;
    part.forEach((at, i) => {
      if (i === 0 || !peers(i - 1, i)) { rank = i + 1; dense += 1; }
      if (typeof fn === 'object') sum += Number(rows[at][fn.sum]);
      out[at] = fn === 'row_number' ? i + 1 : fn === 'rank' ? rank : fn === 'dense_rank' ? dense : sum;
    });
    if (typeof fn === 'object' && fn.frame === 'RANGE') {
      for (let i = part.length - 2; i >= 0; i -= 1) if (peers(i, i + 1)) out[part[i]] = out[part[i + 1]];
    }
  }
  return out;
}
```

```ts wrong | Ignores peers, so the default frame behaves like ROWS and nobody ever ties
function over(rows: Row[], spec: Spec, fn: Fn): number[] {
  const out: number[] = rows.map(() => 0);
  const keys = [...new Set(rows.map((r) => (spec.partitionBy ? r[spec.partitionBy] : '')))];
  for (const key of keys) {
    const part = rows.map((_, i) => i).filter((i) => (spec.partitionBy ? rows[i][spec.partitionBy] : '') === key);
    part.sort((a, b) => compareBy(rows[a], rows[b], spec.orderBy));
    let sum = 0;
    part.forEach((at, i) => { if (typeof fn === 'object') { sum += Number(rows[at][fn.sum]); out[at] = sum; } else out[at] = i + 1; });
  }
  return out;
}
```

```ts wrong | Returns the answers in sorted order, next to the wrong rows
function over(rows: Row[], spec: Spec, fn: Fn): number[] {
  const sorted = [...rows].sort((a, b) => compareBy(a, b, spec.orderBy));
  return sorted.map((row, i) => {
    const same = sorted.filter((r) => !spec.partitionBy || r[spec.partitionBy] === row[spec.partitionBy]);
    const before = same.filter((r) => compareBy(r, row, spec.orderBy) < 0);
    if (fn === 'row_number') return same.indexOf(row) + 1;
    if (fn === 'rank') return before.length + 1;
    if (fn === 'dense_rank') return new Set(before.map((r) => JSON.stringify((spec.orderBy ?? []).map(([c]) => r[c])))).size + 1;
    const frame = fn.frame === 'ROWS' ? sorted.slice(0, i + 1).filter((r) => same.includes(r)) : same.filter((r) => compareBy(r, row, spec.orderBy) <= 0);
    return frame.reduce((t, r) => t + Number(r[fn.sum]), 0);
  });
}
```

```ts wrong | Calls two rows peers when only the first ORDER BY column is equal
function over(rows: Row[], spec: Spec, fn: Fn): number[] {
  const out: number[] = rows.map(() => 0);
  const parts = new Map<string | number, number[]>();
  rows.forEach((r, i) => { const k = spec.partitionBy ? r[spec.partitionBy] : ''; parts.set(k, [...(parts.get(k) ?? []), i]); });
  const first = spec.orderBy?.[0]?.[0];
  const peers = (a: number, b: number) => first === undefined || rows[a][first] === rows[b][first];
  for (const part of parts.values()) {
    part.sort((a, b) => compareBy(rows[a], rows[b], spec.orderBy));
    let rank = 0; let dense = 0; let total = 0;
    part.forEach((at, i) => {
      if (i === 0 || !peers(part[i - 1], at)) { rank = i + 1; dense += 1; }
      if (typeof fn === 'object') { total += Number(rows[at][fn.sum]); out[at] = total; }
      else out[at] = fn === 'row_number' ? i + 1 : fn === 'rank' ? rank : dense;
    });
    if (typeof fn === 'object' && fn.frame === 'RANGE') for (let i = part.length - 2; i >= 0; i -= 1) if (peers(part[i], part[i + 1])) out[part[i]] = out[part[i + 1]];
  }
  return out;
}
```

hint: Work with positions. Sort the list `[0, 1, 2, …]` of each partition, and write to `out[position]`.
hint: `rank` changes only when a row is not a peer of the row before it, and it then jumps to the row's own number. `dense_rank` goes up by one at the same moment.
hint: For `'RANGE'`, compute the `ROWS` totals first. Then walk backwards and copy each total to the peer in front of it.
why: One sort and one walk per partition is close to how PostgreSQL runs a window too, which is why an index that already has the rows in that order can save it the sort.

## sql | top-two | Two best sellers per category
see: top-n
ordered: yes

The category page has two slots. For each category that has sold anything, find the two products with the most units (cancelled orders excluded). When units tie, the product with more revenue comes first, and if that ties too, the lower product id. Return the category name, the place (1 or 2), the product name and the units, sorted by category name and place.

The attempt below asks for the first two rows of the whole result.

```sql starter
SELECT c.name AS category, 1 AS place, p.name AS product, sum(oi.quantity) AS units
FROM order_items AS oi
JOIN orders AS o ON o.id = oi.order_id
JOIN products AS p ON p.id = oi.product_id
JOIN categories AS c ON c.id = p.category_id
WHERE o.status <> 'cancelled'
GROUP BY c.name, p.id, p.name
ORDER BY units DESC
LIMIT 2;
```

```sql solution
WITH sold AS (
  SELECT p.category_id, p.id AS product_id, p.name AS product,
         sum(oi.quantity) AS units, sum(oi.quantity * oi.unit_price) AS revenue
  FROM order_items AS oi
  JOIN orders AS o ON o.id = oi.order_id
  JOIN products AS p ON p.id = oi.product_id
  WHERE o.status <> 'cancelled'
  GROUP BY p.category_id, p.id, p.name
), numbered AS (
  SELECT category_id, product, units,
         row_number() OVER (PARTITION BY category_id ORDER BY units DESC, revenue DESC, product_id) AS place
  FROM sold
)
SELECT c.name AS category, n.place, n.product, n.units
FROM numbered AS n
JOIN categories AS c ON c.id = n.category_id
WHERE n.place <= 2
ORDER BY c.name, n.place;
```

```sql variant
INSERT INTO products (id, sku, name, category_id, price, stock, active) VALUES (17, 'LAB-04', 'Lab torch', 9, 500, 5, true), (18, 'LAB-02', 'Lab anchor', 9, 700, 5, true), (19, 'LAB-03', 'Lab wok', 5, 5000, 5, true);
INSERT INTO orders (id, customer_id, status, placed_at, ship_city) VALUES (2001, 11, 'placed', '2026-10-28 10:00+06', 'Dhaka');
INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (2001, 17, 2, 700), (2001, 18, 2, 700), (2001, 19, 3, 5000);
INSERT INTO products (id, sku, name, category_id, price, stock, active) VALUES (20, 'LAB-01', 'Lab candle', 9, 100, 5, true);
INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (2001, 20, 2, 100);
```

```sql wrong | Uses rank(), which gives two products the same place when units tie
WITH sold AS (
  SELECT p.category_id, p.id AS product_id, p.name AS product, sum(oi.quantity) AS units
  FROM order_items AS oi JOIN orders AS o ON o.id = oi.order_id JOIN products AS p ON p.id = oi.product_id
  WHERE o.status <> 'cancelled' GROUP BY p.category_id, p.id, p.name
), numbered AS (
  SELECT *, rank() OVER (PARTITION BY category_id ORDER BY units DESC) AS place FROM sold
)
SELECT c.name AS category, n.place, n.product, n.units
FROM numbered AS n JOIN categories AS c ON c.id = n.category_id
WHERE n.place <= 2 ORDER BY c.name, n.place;
```

```sql wrong | Breaks ties by product id at once and never looks at revenue
WITH sold AS (
  SELECT p.category_id, p.id AS product_id, p.name AS product, sum(oi.quantity) AS units
  FROM order_items AS oi JOIN orders AS o ON o.id = oi.order_id JOIN products AS p ON p.id = oi.product_id
  WHERE o.status <> 'cancelled' GROUP BY p.category_id, p.id, p.name
), numbered AS (
  SELECT *, row_number() OVER (PARTITION BY category_id ORDER BY units DESC, product_id) AS place FROM sold
)
SELECT c.name AS category, n.place, n.product, n.units
FROM numbered AS n JOIN categories AS c ON c.id = n.category_id
WHERE n.place <= 2 ORDER BY c.name, n.place;
```

```sql wrong | Works out revenue from today's price, not from what was paid
WITH sold AS (
  SELECT p.category_id, p.id AS product_id, p.name AS product,
         sum(oi.quantity) AS units, sum(oi.quantity * p.price) AS revenue
  FROM order_items AS oi JOIN orders AS o ON o.id = oi.order_id JOIN products AS p ON p.id = oi.product_id
  WHERE o.status <> 'cancelled' GROUP BY p.category_id, p.id, p.name
), numbered AS (
  SELECT *, row_number() OVER (PARTITION BY category_id ORDER BY units DESC, revenue DESC, product_id) AS place FROM sold
)
SELECT c.name AS category, n.place, n.product, n.units
FROM numbered AS n JOIN categories AS c ON c.id = n.category_id
WHERE n.place <= 2 ORDER BY c.name, n.place;
```

hint: Three steps, one CTE each: units and revenue per product, a number inside each category, then the filter.
hint: `WHERE` cannot see a window function in its own query. Filter one level further out.
hint: The whole tie rule goes into the `ORDER BY` inside `OVER`: units, then revenue, then id.
why: `LIMIT` cuts the whole result and a window numbers each group, so every "top N per something" ends up in this shape. Because the last sort key is unique, the page shows the same two products on every load.

## sql | longest-wait | How long do customers stay away
see: neighbors
ordered: yes

Marketing wants to know when to send a reminder. For each customer with at least two orders that were not cancelled, find the **longest** gap between one order and the next, in whole days (compare the dates, not the times). Return `customer_id` and `longest_wait`, longest first, then by customer id.

The query below has two faults. PostgreSQL reports one of them. The other gives wrong numbers once the first is fixed.

```sql starter
SELECT customer_id,
       max(placed_at::date - lag(placed_at::date) OVER (ORDER BY placed_at)) AS longest_wait
FROM orders
WHERE status <> 'cancelled'
GROUP BY customer_id
ORDER BY longest_wait DESC, customer_id;
```

```sql solution
WITH gaps AS (
  SELECT customer_id,
         placed_at::date - lag(placed_at::date) OVER (PARTITION BY customer_id ORDER BY placed_at, id) AS wait
  FROM orders
  WHERE status <> 'cancelled'
)
SELECT customer_id, max(wait) AS longest_wait
FROM gaps
WHERE wait IS NOT NULL
GROUP BY customer_id
ORDER BY longest_wait DESC, customer_id;
```

```sql variant
INSERT INTO orders (customer_id, status, placed_at, ship_city) VALUES (11, 'delivered', '2026-07-01 10:00+06', 'Dhaka'), (11, 'placed', '2026-10-28 09:00+06', 'Dhaka'), (12, 'cancelled', '2026-08-01 09:00+06', 'Chattogram'), (12, 'placed', '2026-10-20 09:00+06', 'Chattogram');
-- An old order typed in late, so its id is higher than its date suggests
INSERT INTO orders (id, customer_id, status, placed_at, ship_city) VALUES (2001, 10, 'delivered', '2026-05-01 10:00+06', 'Sylhet');
```

```sql wrong | Has no partition, so a customer's first order is compared with a stranger's
WITH gaps AS (
  SELECT customer_id, placed_at::date - lag(placed_at::date) OVER (ORDER BY placed_at, id) AS wait
  FROM orders WHERE status <> 'cancelled'
)
SELECT customer_id, max(wait) AS longest_wait
FROM gaps WHERE wait IS NOT NULL
GROUP BY customer_id
ORDER BY longest_wait DESC, customer_id;
```

```sql wrong | Leaves in the customers with a single order, who have no gap at all
WITH gaps AS (
  SELECT customer_id, placed_at::date - lag(placed_at::date) OVER (PARTITION BY customer_id ORDER BY placed_at, id) AS wait
  FROM orders WHERE status <> 'cancelled'
)
SELECT customer_id, max(wait) AS longest_wait
FROM gaps
GROUP BY customer_id
ORDER BY longest_wait DESC, customer_id;
```

```sql wrong | Takes the orders in id order, which is not always the order of time
WITH gaps AS (
  SELECT customer_id, placed_at::date - lag(placed_at::date) OVER (PARTITION BY customer_id ORDER BY id) AS wait
  FROM orders WHERE status <> 'cancelled'
)
SELECT customer_id, max(wait) AS longest_wait
FROM gaps WHERE wait IS NOT NULL
GROUP BY customer_id
ORDER BY longest_wait DESC, customer_id;
```

hint: Aggregates run before window functions, so `max` cannot contain a `lag`. Compute the gaps in a CTE and take the maximum outside it.
hint: Whose previous order should `lag` look at? That is what `PARTITION BY` says.
hint: The first order of each customer has no previous one, so its gap is `NULL`. A customer with one order has nothing else.
why: The gap that marketing cannot see here is the one still running: the days since each customer's latest order. It has no next row, so no `lag` finds it, and a real reminder job has to compare the latest order with today as well.
