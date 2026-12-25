---
title: Get the Monday report right
minutes: 40
goal: Write three summaries whose totals survive NULLs, cancelled orders and joins, and build the aggregates that sit underneath them.
---
The owner of Jhuri reads three numbers on Monday and orders stock by them. Each broken query here returns numbers that look plausible. You will repair them, and in between you will write `count`, `sum` and `avg` yourself, so that their odd rules stop being odd.

## sql | delivered-share | How much of each month has arrived
see: filter
ordered: yes

For each month, show the month as `YYYY-MM`, the number of orders placed, and the percentage of them that have been delivered, rounded to a whole number. Sort by month. The query below shows 0 percent for every month.

```sql starter
SELECT to_char(placed_at, 'YYYY-MM') AS month,
       count(*) AS orders,
       count(*) FILTER (WHERE status = 'delivered') / count(*) * 100 AS delivered_pct
FROM orders
GROUP BY to_char(placed_at, 'YYYY-MM')
ORDER BY month;
```

```sql solution
SELECT to_char(placed_at, 'YYYY-MM') AS month,
       count(*) AS orders,
       round(100.0 * count(*) FILTER (WHERE status = 'delivered') / count(*)) AS delivered_pct
FROM orders
GROUP BY to_char(placed_at, 'YYYY-MM')
ORDER BY month;
```

```sql variant
INSERT INTO orders (customer_id, status, placed_at, delivered_at, ship_city) VALUES
  (1, 'delivered', '2026-06-10 10:00+06', '2026-06-12 10:00+06', 'Dhaka'), (2, 'cancelled', '2026-06-11 10:00+06', NULL, 'Dhaka'), (3, 'cancelled', '2026-06-12 10:00+06', NULL, 'Dhaka');
```

```sql wrong | Multiplies first and still divides whole numbers, so 85.7 becomes 85
SELECT to_char(placed_at, 'YYYY-MM') AS month,
       count(*) AS orders,
       100 * count(*) FILTER (WHERE status = 'delivered') / count(*) AS delivered_pct
FROM orders
GROUP BY to_char(placed_at, 'YYYY-MM')
ORDER BY month;
```

```sql wrong | Moves the status to WHERE, so every month is 100 percent delivered
SELECT to_char(placed_at, 'YYYY-MM') AS month,
       count(*) AS orders,
       round(100.0 * count(*) / count(*)) AS delivered_pct
FROM orders
WHERE status = 'delivered'
GROUP BY to_char(placed_at, 'YYYY-MM')
ORDER BY month;
```

hint: 6 divided by 7 in whole numbers is 0. Make one side a decimal **before** you divide, for example by starting with `100.0 *`.
hint: `round(x)` gives the nearest whole number.
why: `FILTER` narrows one aggregate and leaves the others alone, which is what a percentage needs: a part and a whole from the same pass over the same rows. Two separate queries could each see a different moment of the day.

## sql | big-spenders | Two filters, two places
see: having
ordered: yes

The owner wants to thank the customers who have spent more than 10,000 taka. Cancelled orders do not count. Show the customer id, the number of their orders that count, and the amount spent, largest amount first.

This version does not even run. Find out why, and put each condition where it belongs.

```sql starter
SELECT o.customer_id,
       count(DISTINCT o.id) AS orders,
       sum(oi.quantity * oi.unit_price) AS spend
FROM orders AS o
JOIN order_items AS oi ON oi.order_id = o.id
GROUP BY o.customer_id
HAVING o.status <> 'cancelled'
   AND sum(oi.quantity * oi.unit_price) > 10000
ORDER BY spend DESC, o.customer_id;
```

```sql solution
SELECT o.customer_id,
       count(DISTINCT o.id) AS orders,
       sum(oi.quantity * oi.unit_price) AS spend
FROM orders AS o
JOIN order_items AS oi ON oi.order_id = o.id
WHERE o.status <> 'cancelled'
GROUP BY o.customer_id
HAVING sum(oi.quantity * oi.unit_price) > 10000
ORDER BY spend DESC, o.customer_id;
```

```sql variant
INSERT INTO orders (id, customer_id, status, placed_at, ship_city) VALUES (2001, 11, 'cancelled', '2026-10-28 10:00+06', 'Dhaka'), (2002, 12, 'placed', '2026-10-28 11:00+06', 'Chattogram');
INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (2001, 3, 1, 21500), (2002, 8, 2, 4200), (2002, 7, 1, 1600);
```

```sql wrong | Drops the status condition to make the error go away, so cancelled orders count as spending
SELECT o.customer_id,
       count(DISTINCT o.id) AS orders,
       sum(oi.quantity * oi.unit_price) AS spend
FROM orders AS o
JOIN order_items AS oi ON oi.order_id = o.id
GROUP BY o.customer_id
HAVING sum(oi.quantity * oi.unit_price) > 10000
ORDER BY spend DESC, o.customer_id;
```

```sql wrong | Adds the status to GROUP BY, which splits one customer into several groups
SELECT o.customer_id,
       count(DISTINCT o.id) AS orders,
       sum(oi.quantity * oi.unit_price) AS spend
FROM orders AS o
JOIN order_items AS oi ON oi.order_id = o.id
GROUP BY o.customer_id, o.status
HAVING o.status <> 'cancelled' AND sum(oi.quantity * oi.unit_price) > 10000
ORDER BY spend DESC, o.customer_id;
```

```sql wrong | Counts order lines and calls them orders
SELECT o.customer_id,
       count(*) AS orders,
       sum(oi.quantity * oi.unit_price) AS spend
FROM orders AS o
JOIN order_items AS oi ON oi.order_id = o.id
WHERE o.status <> 'cancelled'
GROUP BY o.customer_id
HAVING sum(oi.quantity * oi.unit_price) > 10000
ORDER BY spend DESC, o.customer_id;
```

hint: Ask of each condition: can I test it on a single row, before any group exists?
hint: One of the two conditions contains an aggregate and one does not.
why: With the cancelled order left in, Farhana's total is 53,950 taka and not 32,450. She stays on the list either way, so nobody would have noticed anything except a number that finance cannot match.

## code | aggregates | Write count, sum and avg
see: counting

Write the two functions that a `GROUP BY` is made of. A missing value is `null`.

`aggregate(rows, agg)` gives one value for one group, by the chapter's rules:

- `{ fn: 'count' }` is `count(*)`: it counts rows. With `of: 'phone'` it counts the rows where `phone` is not null.
- `sum` and `avg` always have `of`. They skip nulls, and they are `null` when there is nothing to add.
- `distinct: true` uses each different non-null value once. It works for all three.

`groupBy(rows, key, columns)` returns one row per group, in the order in which the groups first appear. Rows whose key is `null` form one group together, as in PostgreSQL. Each result row holds the grouping column and one property per entry in `columns`.

```ts setup
type Row = Record<string, string | number | null>;
type Agg = { fn: 'count' | 'sum' | 'avg'; of?: string; distinct?: boolean };
```

```ts starter
function aggregate(rows: Row[], agg: Agg): number | null {
  const values = rows.map((row) => Number(row[agg.of ?? ''] ?? 0));
  if (agg.fn === 'count') return rows.length;
  const sum = values.reduce((a, b) => a + b, 0);
  return agg.fn === 'sum' ? sum : sum / values.length;
}

function groupBy(rows: Row[], key: string, columns: Record<string, Agg>): Row[] {
  return [];
}
```

```ts tests
const ratings: Row[] = [{ x: 5 }, { x: 4 }, { x: null }, { x: null }];
const orders: Row[] = [
  { id: 1001, ship_city: 'Dhaka', total: 990 }, { id: 1002, ship_city: 'Chattogram', total: 1650 }, { id: 1003, ship_city: 'Sylhet', total: 4650 },
  { id: 1004, ship_city: 'Dhaka', total: 720 }, { id: 1005, ship_city: 'Dhaka', total: 3200 }, { id: 1010, ship_city: 'Chattogram', total: 4200 },
];
test('count(*) counts rows, count(x) counts values', () => {
  assert.equal(aggregate(ratings, { fn: 'count' }), 4, 'count(*)');
  assert.equal(aggregate(ratings, { fn: 'count', of: 'x' }), 2, 'count(x) skips NULL');
});
test('avg divides by the values that exist', () => {
  assert.equal(aggregate(ratings, { fn: 'avg', of: 'x' }), 4.5, 'two people rated, so 9 is divided by 2');
});
test('a value of 0 is a value', () => {
  assert.equal(aggregate([{ x: 0 }, { x: 10 }, { x: null }], { fn: 'avg', of: 'x' }), 5);
  assert.equal(aggregate([{ x: 0 }], { fn: 'count', of: 'x' }), 1);
});
test('counting nothing gives 0, adding nothing gives NULL', () => {
  for (const rows of [[], [{ x: null }]] as Row[][]) {
    assert.equal(aggregate(rows, { fn: 'count', of: 'x' }), 0);
    assert.equal(aggregate(rows, { fn: 'sum', of: 'x' }), null, `sum over ${rows.length} rows with no value`);
    assert.equal(aggregate(rows, { fn: 'avg', of: 'x' }), null, `avg over ${rows.length} rows with no value`);
  }
});
test('DISTINCT uses each different value once', () => {
  const pays: Row[] = [{ amount: 3200 }, { amount: 4650 }, { amount: 3200 }, { amount: null }];
  assert.equal(aggregate(pays, { fn: 'count', of: 'amount', distinct: true }), 2);
  assert.equal(aggregate(pays, { fn: 'sum', of: 'amount', distinct: true }), 7850, 'this is why sum(DISTINCT amount) loses real money');
  assert.equal(aggregate(pays, { fn: 'sum', of: 'amount' }), 11050);
  assert.equal(aggregate(pays, { fn: 'avg', of: 'amount', distinct: true }), 3925, 'avg(DISTINCT amount) adds 3200 and 4650 and divides by 2');
});
test('the chapter\'s six orders make three groups', () => {
  assert.deepEqual(groupBy(orders, 'ship_city', { count: { fn: 'count' }, sum: { fn: 'sum', of: 'total' } }), [
    { ship_city: 'Dhaka', count: 3, sum: 4910 }, { ship_city: 'Chattogram', count: 2, sum: 5850 }, { ship_city: 'Sylhet', count: 1, sum: 4650 },
  ]);
});
test('customers without a referrer form one group, and the groups keep their first-seen order', () => {
  const people: Row[] = [{ id: 12, referred_by: 7 }, { id: 1, referred_by: null }, { id: 6, referred_by: 2 }, { id: 2, referred_by: null }];
  assert.deepEqual(groupBy(people, 'referred_by', { people: { fn: 'count' } }), [
    { referred_by: 7, people: 1 }, { referred_by: null, people: 2 }, { referred_by: 2, people: 1 },
  ]);
});
test('a customer whose left join found no order has 0 orders and no spend', () => {
  const joined: Row[] = [{ name: 'Arif', order_id: 1022, total: 3600 }, { name: 'Shirin', order_id: null, total: null }];
  assert.deepEqual(groupBy(joined, 'name', { rows: { fn: 'count' }, orders: { fn: 'count', of: 'order_id' }, spend: { fn: 'sum', of: 'total' } }), [
    { name: 'Arif', rows: 1, orders: 1, spend: 3600 }, { name: 'Shirin', rows: 1, orders: 0, spend: null },
  ]);
});
```

```ts solution
function aggregate(rows: Row[], agg: Agg): number | null {
  const { fn, of, distinct } = agg;
  if (of === undefined) return rows.length;
  let values = rows.map((row) => row[of]).filter((v) => v !== null);
  if (distinct) values = [...new Set(values)];
  if (fn === 'count') return values.length;
  if (values.length === 0) return null;
  const sum = values.reduce<number>((total, v) => total + Number(v), 0);
  return fn === 'sum' ? sum : sum / values.length;
}

function groupBy(rows: Row[], key: string, columns: Record<string, Agg>): Row[] {
  const groups = new Map<string | number | null, Row[]>();
  for (const row of rows) groups.set(row[key], [...(groups.get(row[key]) ?? []), row]);
  return [...groups].map(([value, group]) => {
    const out: Row = { [key]: value };
    for (const [name, agg] of Object.entries(columns)) out[name] = aggregate(group, agg);
    return out;
  });
}
```

```ts wrong | Skips every falsy value, so a real 0 disappears with the nulls
function aggregate(rows: Row[], agg: Agg): number | null {
  if (agg.of === undefined) return rows.length;
  let values = rows.map((row) => row[agg.of!]).filter(Boolean);
  if (agg.distinct) values = [...new Set(values)];
  if (agg.fn === 'count') return values.length;
  if (!values.length) return null;
  const sum = values.reduce<number>((t, v) => t + Number(v), 0);
  return agg.fn === 'sum' ? sum : sum / values.length;
}
function groupBy(rows: Row[], key: string, columns: Record<string, Agg>): Row[] {
  return [...new Set(rows.map((r) => r[key]))].map((value) => {
    const group = rows.filter((r) => r[key] === value);
    return { [key]: value, ...Object.fromEntries(Object.entries(columns).map(([n, a]) => [n, aggregate(group, a)])) } as Row;
  });
}
```

```ts wrong | Reports 0 for a sum of nothing, which PostgreSQL does not
function aggregate(rows: Row[], agg: Agg): number | null {
  if (agg.of === undefined) return rows.length;
  let values = rows.map((row) => row[agg.of!]).filter((v) => v !== null);
  if (agg.distinct) values = [...new Set(values)];
  if (agg.fn === 'count') return values.length;
  const sum = values.reduce<number>((t, v) => t + Number(v), 0);
  return agg.fn === 'sum' ? sum : sum / (values.length || 1);
}
function groupBy(rows: Row[], key: string, columns: Record<string, Agg>): Row[] {
  return [...new Set(rows.map((r) => r[key]))].map((value) => {
    const group = rows.filter((r) => r[key] === value);
    return { [key]: value, ...Object.fromEntries(Object.entries(columns).map(([n, a]) => [n, aggregate(group, a)])) } as Row;
  });
}
```

```ts wrong | Keeps the groups in a plain object, which sorts number keys and turns NULL into the text "null"
function aggregate(rows: Row[], agg: Agg): number | null {
  if (agg.of === undefined) return rows.length;
  let values = rows.map((row) => row[agg.of!]).filter((v) => v !== null);
  if (agg.distinct) values = [...new Set(values)];
  if (agg.fn === 'count') return values.length;
  if (!values.length) return null;
  const sum = values.reduce<number>((t, v) => t + Number(v), 0);
  return agg.fn === 'sum' ? sum : sum / values.length;
}
function groupBy(rows: Row[], key: string, columns: Record<string, Agg>): Row[] {
  const groups: Record<string, Row[]> = {};
  for (const row of rows) (groups[String(row[key])] ||= []).push(row);
  return Object.values(groups).map((group) => (
    { [key]: group[0][key], ...Object.fromEntries(Object.entries(columns).map(([n, a]) => [n, aggregate(group, a)])) } as Row
  ));
}
```

```ts wrong | Divides avg(DISTINCT x) by the count of all values, not of the different ones
function aggregate(rows: Row[], agg: Agg): number | null {
  if (agg.of === undefined) return rows.length;
  const all = rows.map((row) => row[agg.of!]).filter((v) => v !== null);
  const values = agg.distinct ? [...new Set(all)] : all;
  if (agg.fn === 'count') return values.length;
  if (!values.length) return null;
  const sum = values.reduce<number>((t, v) => t + Number(v), 0);
  return agg.fn === 'sum' ? sum : sum / all.length;
}
function groupBy(rows: Row[], key: string, columns: Record<string, Agg>): Row[] {
  return [...new Set(rows.map((r) => r[key]))].map((value) => {
    const group = rows.filter((r) => r[key] === value);
    return { [key]: value, ...Object.fromEntries(Object.entries(columns).map(([n, a]) => [n, aggregate(group, a)])) } as Row;
  });
}
```

hint: Handle `count(*)` first, because it is the only one that never looks at a value.
hint: Collect the non-null values into one list. Every other rule becomes a question about that list and its length.
hint: For `groupBy`, a `Map` from the key's value to its list of rows keeps the groups in the order they first appeared.
why: Every total on every dashboard goes through these few lines. The two that surprise people are the ones you had to special-case: `sum` of nothing is `NULL`, and `count(*)` counts a placeholder row that a left join made up.

## sql | product-report | Units and ratings side by side
see: fan-out
ordered: yes

The buyer wants one row for **every** product: `id`, `name`, units sold (cancelled orders excluded, 0 if none), number of reviews (0 if none) and the average rating rounded to one decimal (`NULL` if there are no reviews). Sort by `id`.

The version below is what somebody shipped. It says that 51 packets of tea were sold, and the shop sold 17.

```sql starter
SELECT p.id, p.name,
       sum(oi.quantity) AS units,
       count(r.id) AS reviews,
       round(avg(r.rating), 1) AS rating
FROM products AS p
JOIN order_items AS oi ON oi.product_id = p.id
JOIN reviews AS r ON r.product_id = p.id
GROUP BY p.id, p.name
ORDER BY p.id;
```

```sql solution
SELECT p.id, p.name,
       coalesce(s.units, 0) AS units,
       coalesce(v.reviews, 0) AS reviews,
       v.rating
FROM products AS p
LEFT JOIN (
  SELECT oi.product_id, sum(oi.quantity) AS units
  FROM order_items AS oi
  JOIN orders AS o ON o.id = oi.order_id
  WHERE o.status <> 'cancelled'
  GROUP BY oi.product_id
) AS s ON s.product_id = p.id
LEFT JOIN (
  SELECT product_id, count(*) AS reviews, round(avg(rating), 1) AS rating
  FROM reviews
  GROUP BY product_id
) AS v ON v.product_id = p.id
ORDER BY p.id;
```

```sql variant
INSERT INTO reviews (product_id, customer_id, rating, created_at) VALUES (9, 2, 1, '2026-10-20 10:00+06'), (4, 1, 3, '2026-10-20 11:00+06'), (4, 2, 4, '2026-10-20 12:00+06');
INSERT INTO products (sku, name, category_id, price, stock, active) VALUES ('LAB-01', 'Lab lantern', 9, 700, 3, true);
```

```sql wrong | Patches the sum with DISTINCT, which merges orders of equal size
SELECT p.id, p.name,
       coalesce(sum(DISTINCT oi.quantity), 0) AS units,
       count(DISTINCT r.id) AS reviews,
       round(avg(r.rating), 1) AS rating
FROM products AS p
LEFT JOIN (SELECT i.* FROM order_items AS i JOIN orders AS o ON o.id = i.order_id WHERE o.status <> 'cancelled') AS oi ON oi.product_id = p.id
LEFT JOIN reviews AS r ON r.product_id = p.id
GROUP BY p.id, p.name
ORDER BY p.id;
```

```sql wrong | Summarizes both sides but joins them with inner joins, so unsold and unreviewed products are gone
SELECT p.id, p.name, s.units, v.reviews, v.rating
FROM products AS p
JOIN (SELECT oi.product_id, sum(oi.quantity) AS units FROM order_items AS oi JOIN orders AS o ON o.id = oi.order_id
      WHERE o.status <> 'cancelled' GROUP BY oi.product_id) AS s ON s.product_id = p.id
JOIN (SELECT product_id, count(*) AS reviews, round(avg(rating), 1) AS rating FROM reviews GROUP BY product_id) AS v ON v.product_id = p.id
ORDER BY p.id;
```

```sql wrong | Forgets that cancelled orders sold nothing
SELECT p.id, p.name, coalesce(s.units, 0) AS units, coalesce(v.reviews, 0) AS reviews, v.rating
FROM products AS p
LEFT JOIN (SELECT product_id, sum(quantity) AS units FROM order_items GROUP BY product_id) AS s ON s.product_id = p.id
LEFT JOIN (SELECT product_id, count(*) AS reviews, round(avg(rating), 1) AS rating FROM reviews GROUP BY product_id) AS v ON v.product_id = p.id
ORDER BY p.id;
```

hint: Order lines and reviews are both children of the product and have nothing to do with each other. Joined directly, every line meets every review.
hint: Shrink each child to one row per product in its own derived table, and only then join to `products`.
hint: Which kind of join keeps the desk lamp, which nobody has ordered and nobody has reviewed?
why: 17 times 3 reviews is 51. The average rating came out right all along, because repeating every review the same number of times does not change an average. A report with one wrong column and one right column is the kind people believe.
