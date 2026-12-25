---
title: Make the database say no
minutes: 40
goal: Count money without losing a paisa, build three-valued logic with your own hands, and declare a table that refuses every bad row you can think of.
---
Types, keys and `NULL` are where most application developers guess wrong, because the same words mean something softer in their own language. Here you write the strict versions yourself: first in code, then in a real PostgreSQL.

## code | paisa | Match the payment gateway to the last paisa
see: money

The payment gateway sends the day's charges as text with exactly two decimals, such as `"1499.99"`. Jhuri's code turns each one into paisa (100 paisa is 1 taka) and adds them up. Every evening the total is a few paisa short.

Fix `toPaisa(text)` so that it returns the exact whole number of paisa. Negative amounts are refunds. `total(list)` is already right.

```ts starter
function toPaisa(text: string): number {
  return Math.trunc(Number(text) * 100);
}

function total(list: string[]): number {
  return list.reduce((sum, text) => sum + toPaisa(text), 0);
}
```

```ts tests
test('19.99 taka is 1999 paisa', () => {
  assert.equal(toPaisa('19.99'), 1999, `Number('19.99') * 100 is ${19.99 * 100}, because 19.99 has no exact binary form`);
});
test('every amount from 0.00 to 99.99 comes out exact', () => {
  for (let p = 0; p < 10000; p += 1) {
    const text = `${Math.floor(p / 100)}.${String(p % 100).padStart(2, '0')}`;
    assert.equal(toPaisa(text), p, `toPaisa('${text}')`);
  }
});
test('refunds are negative, even one below a whole taka', () => {
  assert.equal(toPaisa('-4.35'), -435);
  assert.equal(toPaisa('-0.35'), -35, 'the minus sign belongs to the whole amount, not only to the taka part');
});
test('the day adds up to what the gateway says', () => {
  assert.equal(total(['1499.99', '19.99', '4.35', '1.10', '1.10', '1.10', '-0.35']), 152728);
});
```

```ts solution
function toPaisa(text: string): number {
  return Math.round(Number(text) * 100);
}

function total(list: string[]): number {
  return list.reduce((sum, text) => sum + toPaisa(text), 0);
}
```

```ts wrong | Always rounds up, which turns 1.10 into 111 paisa
function toPaisa(text: string): number {
  return Math.ceil(Number(text) * 100);
}
function total(list: string[]): number {
  return list.reduce((sum, text) => sum + toPaisa(text), 0);
}
```

```ts wrong | Reads taka and paisa apart, and loses the minus sign of -0.35
function toPaisa(text: string): number {
  const [taka, paisa] = text.split('.');
  return Number(taka) * 100 + (Number(taka) < 0 ? -1 : 1) * Number(paisa);
}
function total(list: string[]): number {
  return list.reduce((sum, text) => sum + toPaisa(text), 0);
}
```

hint: Print `19.99 * 100`. The product lands a hair below the whole number. What does cutting off the fraction do then?
hint: Rounding to the nearest whole number repairs an error that small. Taking the digits out of the text never makes the error at all.
why: Rounding is safe here because it happens once, at the door, before anything is added. Inside the database, `numeric` or an integer count of paisa means the question never comes up.

## code | three-valued | Build true, false and unknown
see: three-valued

Write the logic that a `WHERE` clause runs on. Unknown is written as `null`.

- `eq(a, b)`: unknown when either side is `null`, otherwise whether they are equal.
- `not(x)`, `and(x, y)`, `or(x, y)`: the chapter's rules for three values.
- `where(rows, test)`: the rows that a `WHERE` with that test keeps.

```ts setup
type Truth = true | false | null; // null means unknown
type Value = string | number | null;
type Customer = { id: number; name: string; phone: string | null };
const customers: Customer[] = [
  { id: 1, name: 'Ayesha', phone: '01700-000101' }, { id: 2, name: 'Tanvir', phone: '01800-000102' },
  { id: 3, name: 'Nusrat', phone: null }, { id: 4, name: 'Rafiq', phone: '01900-000104' },
  { id: 5, name: 'Farhana', phone: '01700-000105' }, { id: 6, name: 'Imran', phone: '01600-000106' },
  { id: 7, name: 'Sadia', phone: null }, { id: 8, name: 'Kamal', phone: '01500-000108' },
  { id: 9, name: 'Mitu', phone: '01700-000109' }, { id: 10, name: 'Arif', phone: '01800-000110' },
  { id: 11, name: 'Shirin', phone: '01900-000111' }, { id: 12, name: 'Joy', phone: null },
];
```

```ts starter
function eq(a: Value, b: Value): Truth {
  return a === b;
}
function not(x: Truth): Truth {
  return !x;
}
function and(x: Truth, y: Truth): Truth {
  return x && y;
}
function or(x: Truth, y: Truth): Truth {
  return x || y;
}
function where<T>(rows: T[], test: (row: T) => Truth): T[] {
  return rows.filter((row) => test(row));
}
```

```ts tests
const name = (t: Truth) => (t === null ? 'unknown' : String(t));
const all: Truth[] = [true, false, null];
test('a comparison with NULL is unknown, even NULL = NULL', () => {
  assert.equal(eq('a', null), null, `eq('a', NULL)`);
  assert.equal(eq(null, null), null, 'eq(NULL, NULL)');
  assert.equal(eq('a', 'a'), true);
  assert.equal(eq('a', 'b'), false);
});
test('0 and empty text are values, not NULL', () => {
  assert.equal(eq(0, 0), true, 'eq(0, 0)');
  assert.equal(eq('', 'a'), false, `eq('', 'a')`);
});
test('NOT unknown is still unknown', () => {
  assert.deepEqual(all.map(not), [false, true, null]);
});
test('AND: one false settles it, otherwise unknown wins over true', () => {
  const table = [[true, false, null], [false, false, false], [null, false, null]];
  all.forEach((x, i) => all.forEach((y, j) => assert.equal(and(x, y), table[i][j], `${name(x)} AND ${name(y)}`)));
});
test('OR: one true settles it, otherwise unknown wins over false', () => {
  const table = [[true, true, true], [true, false, null], [true, null, null]];
  all.forEach((x, i) => all.forEach((y, j) => assert.equal(or(x, y), table[i][j], `${name(x)} OR ${name(y)}`)));
});
test('WHERE phone = NULL finds nobody', () => {
  assert.equal(where(customers, (c) => eq(c.phone, null)).length, 0);
});
test('WHERE phone <> Ayesha\'s number keeps 8 of the 12 customers', () => {
  assert.equal(where(customers, (c) => not(eq(c.phone, '01700-000101'))).length, 8, 'the three customers without a phone are unknown, and WHERE keeps only true');
});
```

```ts solution
function eq(a: Value, b: Value): Truth {
  if (a === null || b === null) return null;
  return a === b;
}
function not(x: Truth): Truth {
  return x === null ? null : !x;
}
function and(x: Truth, y: Truth): Truth {
  if (x === false || y === false) return false;
  return x === null || y === null ? null : true;
}
function or(x: Truth, y: Truth): Truth {
  if (x === true || y === true) return true;
  return x === null || y === null ? null : false;
}
function where<T>(rows: T[], test: (row: T) => Truth): T[] {
  return rows.filter((row) => test(row) === true);
}
```

```ts wrong | Lets unknown swallow everything, so false AND unknown is unknown
function eq(a: Value, b: Value): Truth { return a === null || b === null ? null : a === b; }
function not(x: Truth): Truth { return x === null ? null : !x; }
function and(x: Truth, y: Truth): Truth { return x === null || y === null ? null : x && y; }
function or(x: Truth, y: Truth): Truth { return x === null || y === null ? null : x || y; }
function where<T>(rows: T[], test: (row: T) => Truth): T[] { return rows.filter((row) => test(row) === true); }
```

```ts wrong | WHERE drops only false, so unknown rows slip through
function eq(a: Value, b: Value): Truth { return a === null || b === null ? null : a === b; }
function not(x: Truth): Truth { return x === null ? null : !x; }
function and(x: Truth, y: Truth): Truth { return x === false || y === false ? false : x === null || y === null ? null : true; }
function or(x: Truth, y: Truth): Truth { return x === true || y === true ? true : x === null || y === null ? null : false; }
function where<T>(rows: T[], test: (row: T) => Truth): T[] { return rows.filter((row) => test(row) !== false); }
```

```ts wrong | Tests with !a, so 0 and empty text count as unknown too
function eq(a: Value, b: Value): Truth { return !a || !b ? null : a === b; }
function not(x: Truth): Truth { return x === null ? null : !x; }
function and(x: Truth, y: Truth): Truth { return x === false || y === false ? false : x === null || y === null ? null : true; }
function or(x: Truth, y: Truth): Truth { return x === true || y === true ? true : x === null || y === null ? null : false; }
function where<T>(rows: T[], test: (row: T) => Truth): T[] { return rows.filter((row) => test(row) === true); }
```

hint: Read `null` as "could be either". Would the answer be the same whichever it turned out to be? Then that is the answer, and otherwise it is unknown.
hint: In `and`, look for a `false` on either side before you look for a `null`.
hint: JavaScript's `&&` gives `null && false` as `null`. SQL says `false`.
why: You have now written the reason a filter such as `phone <> '…'` silently loses people. No row is ever reported as skipped, so the only defense is knowing which columns can be `NULL`.

## sql | everyone-else | Bring back the missing customers
see: three-valued

Support already called Ayesha on `01700-000101` and now wants a list of **everyone else**: `id`, `name` and a `phone` column that shows `no phone` where there is none. This query loses three people. Fix it, and sort by `id`.

ordered: yes

```sql starter
SELECT id, name, phone
FROM customers
WHERE phone <> '01700-000101'
ORDER BY id;
```

```sql solution
SELECT id, name, COALESCE(phone, 'no phone') AS phone
FROM customers
WHERE phone <> '01700-000101' OR phone IS NULL
ORDER BY id;
```

```sql variant
INSERT INTO customers (name, email, phone, city, joined_on) VALUES
  ('Lab One', 'one@mail.example', NULL, 'Khulna', '2026-10-01'), ('Lab Two', 'two@mail.example', '01700-000199', 'Dhaka', '2026-10-02');
```

```sql wrong | Fixes the label but not the filter, so there is nobody left to label
SELECT id, name, COALESCE(phone, 'no phone') AS phone
FROM customers
WHERE phone <> '01700-000101'
ORDER BY id;
```

```sql wrong | Tests with = NULL, which is never true
SELECT id, name, COALESCE(phone, 'no phone') AS phone
FROM customers
WHERE phone <> '01700-000101' OR phone = NULL
ORDER BY id;
```

hint: Three customers have a `NULL` phone. What does `NULL <> '01700-000101'` give, and what does `WHERE` do with it?
hint: Two separate repairs are needed: one in `WHERE`, and `COALESCE` in the `SELECT` list.
why: `phone IS DISTINCT FROM '01700-000101'` says the same in one test: it is `<>` with `NULL` treated as an ordinary value. Whichever you choose, a reader of the query can see that somebody thought about the gaps.

## sql | dhaka-day | Put a late order on the right day
see: time

The reporting server runs in UTC, and this session is set the same way. A customer ordered at 01:00 in the night of 29 October in Dhaka (order 1031, already added). The daily report for **29 October 2026, Dhaka time**, misses it. Fix the query so that it returns the `id` of every order placed on that Dhaka day, sorted by `id`.

ordered: yes

```sql before
SET TIME ZONE 'UTC';
INSERT INTO orders (id, customer_id, status, placed_at, ship_city) VALUES (1031, 3, 'placed', '2026-10-29 01:00+06', 'Dhaka');
```

```sql starter
SELECT id
FROM orders
WHERE placed_at::date = '2026-10-29'
ORDER BY id;
```

```sql solution
SELECT id
FROM orders
WHERE (placed_at AT TIME ZONE 'Asia/Dhaka')::date = '2026-10-29'
ORDER BY id;
```

```sql variant
INSERT INTO orders (id, customer_id, status, placed_at, ship_city) VALUES
  (1032, 4, 'placed', '2026-10-29 23:30+06', 'Sylhet'), (1033, 4, 'placed', '2026-10-30 02:00+06', 'Sylhet'), (1034, 5, 'placed', '2026-10-30 00:00+06', 'Dhaka');
```

```sql wrong | Shifts the wrong way, by taking six hours off
SELECT id
FROM orders
WHERE (placed_at - interval '6 hours')::date = '2026-10-29'
ORDER BY id;
```

```sql wrong | Widens the range by a day, which finds the order and also picks up others
SELECT id
FROM orders
WHERE placed_at >= '2026-10-28' AND placed_at < '2026-10-30'
ORDER BY id;
```

hint: 01:00 in Dhaka is 19:00 the day before in UTC. The cast to `date` uses the session's zone unless you say otherwise.
hint: `placed_at AT TIME ZONE 'Asia/Dhaka'` gives the Dhaka clock reading. Cut the date from that.
why: A range works too: `placed_at >= '2026-10-29 00:00+06' AND placed_at < '2026-10-30 00:00+06'`. Both versions name the zone, so the report gives the same answer on every server.

## sql | stock-alerts | Declare a table that refuses nonsense
see: keys

The frying pan is sold out, and customers want a message when it is back. Create the table `stock_alerts` with three columns: `customer_id` (integer), `product_id` (integer) and `asked_on` (date, always filled in). The database itself must guarantee that:

- the same customer cannot ask for the same product twice,
- every row names a customer and a product, and both exist.

The checks then try good rows and bad rows against your table.

```sql starter
CREATE TABLE stock_alerts (
  customer_id integer,
  product_id integer,
  asked_on date
);
```

```sql solution
CREATE TABLE stock_alerts (
  customer_id integer NOT NULL REFERENCES customers (id),
  product_id integer NOT NULL REFERENCES products (id),
  asked_on date NOT NULL,
  PRIMARY KEY (customer_id, product_id)
);
```

```sql verify
-- One customer may ask for several products
INSERT INTO stock_alerts (customer_id, product_id, asked_on) VALUES (1, 8, '2026-10-29'), (1, 13, '2026-10-29');
-- Several customers may ask for the same product
INSERT INTO stock_alerts (customer_id, product_id, asked_on) VALUES (2, 8, '2026-10-29');
-- The same pair a second time is refused
INSERT INTO stock_alerts (customer_id, product_id, asked_on) VALUES (1, 8, '2026-10-30');
-- A customer who does not exist is refused
INSERT INTO stock_alerts (customer_id, product_id, asked_on) VALUES (99, 8, '2026-10-29');
-- A product that does not exist is refused
INSERT INTO stock_alerts (customer_id, product_id, asked_on) VALUES (3, 99, '2026-10-29');
-- A row without a customer is refused
INSERT INTO stock_alerts (customer_id, product_id, asked_on) VALUES (NULL, 8, '2026-10-29');
-- A row without a product is refused
INSERT INTO stock_alerts (customer_id, product_id, asked_on) VALUES (4, NULL, '2026-10-29');
-- A row without a date is refused
INSERT INTO stock_alerts (customer_id, product_id, asked_on) VALUES (4, 8, NULL);
-- Only the three good rows are stored
SELECT customer_id, product_id FROM stock_alerts ORDER BY customer_id, product_id;
```

```sql wrong | Makes customer_id alone the key, so each customer can ask for one product only
CREATE TABLE stock_alerts (
  customer_id integer PRIMARY KEY REFERENCES customers (id),
  product_id integer NOT NULL REFERENCES products (id),
  asked_on date NOT NULL
);
```

```sql wrong | Has the key but no foreign keys, so a row can point at nothing
CREATE TABLE stock_alerts (
  customer_id integer,
  product_id integer,
  asked_on date NOT NULL,
  PRIMARY KEY (customer_id, product_id)
);
```

```sql wrong | Relies on UNIQUE and foreign keys, and both of them let NULL through
CREATE TABLE stock_alerts (
  customer_id integer REFERENCES customers (id),
  product_id integer REFERENCES products (id),
  asked_on date NOT NULL,
  UNIQUE (customer_id, product_id)
);
```

```sql wrong | Uses UNIQUE and remembers NOT NULL for the customer only
CREATE TABLE stock_alerts (
  customer_id integer NOT NULL REFERENCES customers (id),
  product_id integer REFERENCES products (id),
  asked_on date NOT NULL,
  UNIQUE (customer_id, product_id)
);
```

hint: `order_items` in the chapter has the same shape: two pointers, and a key made of both.
hint: A primary key gives you "unique" and "not null" in one line. A foreign key alone accepts `NULL`.
why: You tested the table by attacking it, which is the only test that counts for a constraint. Whatever program writes to this table next year, these six kinds of bad row cannot get in.
