---
title: Take a big sheet apart
minutes: 45
goal: Detect which facts depend on what, split a contradictory sheet into tables that cannot contradict themselves, and copy one value on purpose.
---
Jhuri's warehouse keeps its supplier deliveries in one wide sheet, as the shop once kept its orders. It has already gone wrong: the sheet holds two phone numbers for one supplier. You will find the cause with a few lines of code, and then rebuild the sheet as tables.

## code | dependencies | Which column decides which
see: normal-forms

Write two functions.

`determines(rows, left, right)` answers: do rows that agree on **all** columns in `left` always agree on `right`? That is the functional dependency `left → right`, tested on data.

`breaks(column, key, dependencies)` tells which rule a non-key column breaks, given the known dependencies:

- `'2NF'` if it depends on **part** of the key,
- otherwise `'3NF'` if it depends on something that includes a column outside the key,
- otherwise `'ok'`.

```ts setup
type Row = Record<string, string | number>;
type Dependency = { from: string[]; to: string };
const line = (order_id: number, product_id: number, customer_id: number, email: string, product: string, quantity: number, unit_price: number): Row =>
  ({ order_id, product_id, customer_id, email, product, quantity, unit_price });
const sheet: Row[] = [
  line(1001, 9, 1, 'ayesha@mail.example', 'Tea', 2, 350), line(1001, 10, 1, 'ayesha@mail.example', 'Mustard oil', 1, 290),
  line(1007, 9, 6, 'imran@mail.example', 'Tea', 1, 350), line(1014, 9, 4, 'rafiq@mail.example', 'Tea', 4, 380),
  line(1020, 9, 9, 'mitu@mail.example', 'Tea', 2, 380), line(1020, 10, 9, 'mitu@mail.example', 'Mustard oil', 3, 290),
];
```

```ts starter
function determines(rows: Row[], left: string[], right: string): boolean {
  return true;
}

function breaks(column: string, key: string[], dependencies: Dependency[]): '2NF' | '3NF' | 'ok' {
  return 'ok';
}
```

```ts tests
test('knowing the product tells you its name, and not its price', () => {
  assert.equal(determines(sheet, ['product_id'], 'product'), true);
  assert.equal(determines(sheet, ['product_id'], 'unit_price'), false, 'tea was sold at 350 and at 380, so the product alone does not decide the price paid');
});
test('the quantity needs both ids', () => {
  assert.equal(determines(sheet, ['order_id'], 'quantity'), false);
  assert.equal(determines(sheet, ['product_id'], 'quantity'), false);
  assert.equal(determines(sheet, ['order_id', 'product_id'], 'quantity'), true);
});
test('an update that misses some rows destroys a dependency', () => {
  const changed = [...sheet, line(1030, 4, 1, 'ayesha.r@mail.example', 'Charger', 1, 950)];
  assert.equal(determines(sheet, ['customer_id'], 'email'), true);
  assert.equal(determines(changed, ['customer_id'], 'email'), false, 'customer 1 now has two emails: this is the update anomaly');
});
test('two columns are compared as two columns', () => {
  const rows: Row[] = [{ a: 1, b: 11, x: 'first' }, { a: 11, b: 1, x: 'second' }];
  assert.equal(determines(rows, ['a', 'b'], 'x'), true, '(1, 11) and (11, 1) are different pairs, so nothing contradicts here');
});
const key = ['order_id', 'product_id'];
const known: Dependency[] = [
  { from: ['order_id', 'product_id'], to: 'quantity' }, { from: ['product_id'], to: 'product' }, { from: ['order_id'], to: 'customer_id' },
  { from: ['customer_id'], to: 'email' }, { from: ['order_id', 'product_id'], to: 'unit_price' },
];
test('a column that needs the whole key is fine', () => {
  assert.equal(breaks('quantity', key, known), 'ok');
  assert.equal(breaks('unit_price', key, known), 'ok');
});
test('a column that needs part of the key breaks 2NF', () => {
  assert.equal(breaks('product', key, known), '2NF');
  assert.equal(breaks('customer_id', key, known), '2NF', 'the order alone decides the customer');
});
test('a column that depends on a non-key column breaks 3NF', () => {
  assert.equal(breaks('email', ['order_id'], known), '3NF', 'in a table of orders, the email hangs on customer_id, which is not the key');
  assert.equal(breaks('category_name', ['id'], [{ from: ['id'], to: 'category_id' }, { from: ['category_id'], to: 'category_name' }]), '3NF');
  assert.equal(breaks('category_id', ['id'], [{ from: ['id'], to: 'category_id' }]), 'ok', 'which category a product has is a fact about the product');
});
test('one bad dependency is enough, wherever it stands in the list', () => {
  assert.equal(breaks('product', key, [{ from: ['order_id', 'product_id'], to: 'product' }, { from: ['product_id'], to: 'product' }]), '2NF', 'the whole key decides the product name too, and so does the product alone');
});
test('part of the key together with a non-key column is not "part of the key"', () => {
  assert.equal(breaks('loyalty_price', key, [{ from: ['product_id', 'customer_id'], to: 'loyalty_price' }]), '3NF', 'customer_id is outside the key, and the product alone does not decide this price');
});
```

```ts solution
function determines(rows: Row[], left: string[], right: string): boolean {
  const seen = new Map<string, string | number>();
  for (const row of rows) {
    const group = JSON.stringify(left.map((c) => row[c]));
    if (seen.has(group) && seen.get(group) !== row[right]) return false;
    seen.set(group, row[right]);
  }
  return true;
}

function breaks(column: string, key: string[], dependencies: Dependency[]): '2NF' | '3NF' | 'ok' {
  const sources = dependencies.filter((d) => d.to === column).map((d) => d.from);
  const inKey = (c: string) => key.includes(c);
  if (sources.some((from) => from.every(inKey) && from.length < key.length)) return '2NF';
  if (sources.some((from) => !from.every(inKey))) return '3NF';
  return 'ok';
}
```

```ts wrong | Glues the values together, so (1, 11) and (11, 1) look like the same pair
function determines(rows: Row[], left: string[], right: string): boolean {
  const seen = new Map<string, string | number>();
  for (const row of rows) {
    const group = left.map((c) => row[c]).join('');
    if (seen.has(group) && seen.get(group) !== row[right]) return false;
    seen.set(group, row[right]);
  }
  return true;
}
function breaks(column: string, key: string[], dependencies: Dependency[]): '2NF' | '3NF' | 'ok' {
  const from = dependencies.find((d) => d.to === column)?.from ?? key;
  if (!from.every((c) => key.includes(c))) return '3NF';
  return from.length < key.length ? '2NF' : 'ok';
}
```

```ts wrong | Calls every column that does not use the whole key a 2NF problem
function determines(rows: Row[], left: string[], right: string): boolean {
  return rows.every((a) => rows.every((b) => left.some((c) => a[c] !== b[c]) || a[right] === b[right]));
}
function breaks(column: string, key: string[], dependencies: Dependency[]): '2NF' | '3NF' | 'ok' {
  const from = dependencies.find((d) => d.to === column)?.from ?? key;
  return key.every((c) => from.includes(c)) ? 'ok' : '2NF';
}
```

```ts wrong | Reads only the first dependency of a column and never sees the second
function determines(rows: Row[], left: string[], right: string): boolean {
  return rows.every((a) => rows.every((b) => left.some((c) => a[c] !== b[c]) || a[right] === b[right]));
}
function breaks(column: string, key: string[], dependencies: Dependency[]): '2NF' | '3NF' | 'ok' {
  const from = dependencies.find((d) => d.to === column)?.from ?? key;
  if (!from.every((c) => key.includes(c))) return '3NF';
  return from.length < key.length ? '2NF' : 'ok';
}
```

hint: Remember the `right` value you saw first for each combination of `left` values. A second, different value disproves the dependency.
hint: In `breaks`, look only at the dependencies that lead **to** the column, and ask of each whether its `from` columns are all inside the key.
why: In the sheet itself, `email` breaks 2NF already: the order alone decides the customer, and the customer decides the email. Move the order's facts to a table of orders and what is left of the problem is 3NF. Data can disprove a dependency and can never prove one. If tea had not become more expensive, this sheet would claim that the product decides the price paid. Whether a rule holds is a question for the people who run the shop.

## sql | split | Rebuild the delivery sheet
see: nf2

The table `delivery_sheet` has one row per product per delivery:

`delivery_id, delivered_on, supplier_id, supplier_name, supplier_phone, product_id, cartons`

Create these three tables, with keys and foreign keys, and move the data into them:

- `suppliers (id, name, phone)`
- `deliveries (id, supplier_id, delivered_on)`
- `delivery_lines (delivery_id, product_id, cartons)`

Where the sheet gives two phone numbers for one supplier, the one on the **latest** delivery is right. `product_id` points at Jhuri's own `products`.

```sql before
CREATE TABLE delivery_sheet (delivery_id integer, delivered_on date, supplier_id integer, supplier_name text, supplier_phone text, product_id integer, cartons integer);
INSERT INTO delivery_sheet VALUES
  (503, '2026-10-20', 1, 'Surma Tea House', '01900-000203', 9, 6), (501, '2026-10-05', 1, 'Surma Tea House', '01700-000201', 9, 10),
  (501, '2026-10-05', 1, 'Surma Tea House', '01700-000201', 10, 4), (502, '2026-10-12', 2, 'Lab Paper Mill', '01800-000202', 11, 20),
  (504, '2026-10-22', 3, 'Kitchen Corner', '01600-000204', 5, 2), (504, '2026-10-22', 3, 'Kitchen Corner', '01600-000204', 6, 5);
```

```sql starter
CREATE TABLE suppliers AS
SELECT DISTINCT supplier_id AS id, supplier_name AS name, supplier_phone AS phone
FROM delivery_sheet;

-- keys, foreign keys and the other two tables are missing
```

```sql solution
CREATE TABLE suppliers (id integer PRIMARY KEY, name text NOT NULL, phone text NOT NULL);
CREATE TABLE deliveries (
  id integer PRIMARY KEY,
  supplier_id integer NOT NULL REFERENCES suppliers (id),
  delivered_on date NOT NULL
);
CREATE TABLE delivery_lines (
  delivery_id integer NOT NULL REFERENCES deliveries (id),
  product_id integer NOT NULL REFERENCES products (id),
  cartons integer NOT NULL,
  PRIMARY KEY (delivery_id, product_id)
);
INSERT INTO suppliers (id, name, phone)
SELECT DISTINCT ON (supplier_id) supplier_id, supplier_name, supplier_phone
FROM delivery_sheet
ORDER BY supplier_id, delivered_on DESC;
INSERT INTO deliveries (id, supplier_id, delivered_on)
SELECT DISTINCT delivery_id, supplier_id, delivered_on FROM delivery_sheet;
INSERT INTO delivery_lines (delivery_id, product_id, cartons)
SELECT delivery_id, product_id, cartons FROM delivery_sheet;
```

```sql variant
INSERT INTO delivery_sheet VALUES (505, '2026-10-25', 2, 'Lab Paper Mill', '01500-000205', 11, 8), (505, '2026-10-25', 2, 'Lab Paper Mill', '01500-000205', 12, 3);
```

```sql verify
-- One row per supplier, with the latest phone
SELECT id, name, phone FROM suppliers ORDER BY id;
-- One row per delivery
SELECT id, supplier_id, delivered_on FROM deliveries ORDER BY id;
-- Every line has moved
SELECT delivery_id, product_id, cartons FROM delivery_lines ORDER BY delivery_id, product_id;
-- A supplier who has not delivered yet has a place
INSERT INTO suppliers (id, name, phone) VALUES (9, 'New Supplier', '01700-000209');
-- A delivery from an unknown supplier is refused
INSERT INTO deliveries (id, supplier_id, delivered_on) VALUES (590, 77, '2026-10-29');
-- The same product twice in one delivery is refused
INSERT INTO delivery_lines (delivery_id, product_id, cartons) VALUES (501, 9, 1);
-- A line for an unknown delivery is refused
INSERT INTO delivery_lines (delivery_id, product_id, cartons) VALUES (599, 9, 1);
-- A line for an unknown product is refused
INSERT INTO delivery_lines (delivery_id, product_id, cartons) VALUES (501, 99, 1);
```

```sql wrong | Moves the data and declares no keys, so the new tables can go wrong in the same ways
CREATE TABLE suppliers AS SELECT DISTINCT ON (supplier_id) supplier_id AS id, supplier_name AS name, supplier_phone AS phone FROM delivery_sheet ORDER BY supplier_id, delivered_on DESC;
CREATE TABLE deliveries AS SELECT DISTINCT delivery_id AS id, supplier_id, delivered_on FROM delivery_sheet;
CREATE TABLE delivery_lines AS SELECT delivery_id, product_id, cartons FROM delivery_sheet;
```

```sql wrong | Picks a phone with max(), which is the highest number and not the latest one
CREATE TABLE suppliers (id integer PRIMARY KEY, name text NOT NULL, phone text NOT NULL);
CREATE TABLE deliveries (id integer PRIMARY KEY, supplier_id integer NOT NULL REFERENCES suppliers (id), delivered_on date NOT NULL);
CREATE TABLE delivery_lines (delivery_id integer NOT NULL REFERENCES deliveries (id), product_id integer NOT NULL REFERENCES products (id), cartons integer NOT NULL, PRIMARY KEY (delivery_id, product_id));
INSERT INTO suppliers SELECT supplier_id, max(supplier_name), max(supplier_phone) FROM delivery_sheet GROUP BY supplier_id;
INSERT INTO deliveries SELECT DISTINCT delivery_id, supplier_id, delivered_on FROM delivery_sheet;
INSERT INTO delivery_lines SELECT delivery_id, product_id, cartons FROM delivery_sheet;
```

hint: Create the tables in the order in which they are pointed at: suppliers, deliveries, lines. Fill them in the same order.
hint: `SELECT DISTINCT` leaves two rows for supplier 1, because the phones differ. `DISTINCT ON (supplier_id)` with a matching `ORDER BY` keeps one row, and you choose which.
hint: The key of `delivery_lines` is the pair, as in `order_items`.
why: The split forced a decision that the sheet had let everybody avoid: which phone is right? Cleaning up contradictions is most of the work in real migrations, and the new primary key is what stops them from coming back.

## sql | coupon | Freeze the discount
see: copy

Build the design the chapter recommends for coupons. The table `coupons (id, code, percent)` exists. Change `orders`:

1. Add `coupon_id`, which may be empty and otherwise must point at a real coupon.
2. Add `discount`, in whole taka: always filled in, 0 unless a coupon was used, never negative.
3. Apply the coupon with the code `EID10` to order 1030. Its discount is the coupon's percentage of the order's total, worked out by your statement from the order lines.

The checks then let marketing change the coupon to 50 percent. The discount already given must not move.

```sql before
CREATE TABLE coupons (id integer PRIMARY KEY, code text NOT NULL UNIQUE, percent integer NOT NULL CHECK (percent BETWEEN 1 AND 90));
INSERT INTO coupons VALUES (1, 'EID10', 10), (2, 'PUJA25', 25);
```

```sql starter
ALTER TABLE orders ADD COLUMN coupon_id integer;

UPDATE orders SET coupon_id = 1 WHERE id = 1030;
```

```sql solution
ALTER TABLE orders
  ADD COLUMN coupon_id integer REFERENCES coupons (id),
  ADD COLUMN discount integer NOT NULL DEFAULT 0 CHECK (discount >= 0);

UPDATE orders AS o
SET coupon_id = c.id,
    discount = round(t.total * c.percent / 100.0)
FROM coupons AS c,
     (SELECT order_id, sum(quantity * unit_price) AS total FROM order_items GROUP BY order_id) AS t
WHERE c.code = 'EID10' AND t.order_id = o.id AND o.id = 1030;
```

```sql variant
UPDATE coupons SET percent = 15 WHERE code = 'EID10';
INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (1030, 10, 3, 270); -- sold at 270, while the price list says 290
```

```sql verify
-- Order 1030 has its discount, and order 1029 has none
SELECT id, discount FROM orders WHERE id IN (1029, 1030) ORDER BY id;
-- Only order 1030 names a coupon
SELECT o.id, c.code FROM orders AS o JOIN coupons AS c ON c.id = o.coupon_id ORDER BY o.id;
-- Marketing raises the coupon to 50 percent
UPDATE coupons SET percent = 50 WHERE code = 'EID10';
-- The discount already given has not moved
SELECT id, discount FROM orders WHERE id = 1030;
-- A coupon that does not exist is refused
UPDATE orders SET coupon_id = 99 WHERE id = 1028;
-- A negative discount is refused
UPDATE orders SET discount = -5 WHERE id = 1028;
-- A missing discount is refused
UPDATE orders SET discount = NULL WHERE id = 1028;
-- Many orders can use the same coupon
UPDATE orders SET coupon_id = 1 WHERE id = 1029;
```

```sql wrong | Copies the percentage into the discount, which is 10 taka and not 10 percent
ALTER TABLE orders
  ADD COLUMN coupon_id integer REFERENCES coupons (id),
  ADD COLUMN discount integer NOT NULL DEFAULT 0 CHECK (discount >= 0);
UPDATE orders SET coupon_id = c.id, discount = c.percent
FROM coupons AS c WHERE c.code = 'EID10' AND orders.id = 1030;
```

```sql wrong | Types in today's number, which is right for one state of the order only
ALTER TABLE orders
  ADD COLUMN coupon_id integer REFERENCES coupons (id),
  ADD COLUMN discount integer NOT NULL DEFAULT 0 CHECK (discount >= 0);
UPDATE orders SET coupon_id = 1, discount = 275 WHERE id = 1030;
```

```sql wrong | Has no foreign key, so an order can name a coupon that was never issued
ALTER TABLE orders
  ADD COLUMN coupon_id integer,
  ADD COLUMN discount integer NOT NULL DEFAULT 0 CHECK (discount >= 0);
UPDATE orders SET coupon_id = c.id,
  discount = round((SELECT sum(quantity * unit_price) FROM order_items WHERE order_id = 1030) * c.percent / 100.0)
FROM coupons AS c WHERE c.code = 'EID10' AND orders.id = 1030;
```

```sql wrong | Gives the discount a default and still lets it be empty
ALTER TABLE orders
  ADD COLUMN coupon_id integer REFERENCES coupons (id),
  ADD COLUMN discount integer DEFAULT 0 CHECK (discount >= 0);
UPDATE orders SET coupon_id = c.id,
  discount = round((SELECT sum(quantity * unit_price) FROM order_items WHERE order_id = 1030) * c.percent / 100.0)
FROM coupons AS c WHERE c.code = 'EID10' AND orders.id = 1030;
```

```sql wrong | Works from today's price list, not from what the order lines say was paid
ALTER TABLE orders
  ADD COLUMN coupon_id integer REFERENCES coupons (id),
  ADD COLUMN discount integer NOT NULL DEFAULT 0 CHECK (discount >= 0);
UPDATE orders SET coupon_id = c.id,
  discount = round((SELECT sum(oi.quantity * p.price) FROM order_items AS oi JOIN products AS p ON p.id = oi.product_id WHERE oi.order_id = 1030) * c.percent / 100.0)
FROM coupons AS c WHERE c.code = 'EID10' AND orders.id = 1030;
```

```sql wrong | Makes coupon_id unique, so each coupon works for a single order
ALTER TABLE orders
  ADD COLUMN coupon_id integer UNIQUE REFERENCES coupons (id),
  ADD COLUMN discount integer NOT NULL DEFAULT 0 CHECK (discount >= 0);
UPDATE orders SET coupon_id = c.id,
  discount = round((SELECT sum(quantity * unit_price) FROM order_items WHERE order_id = 1030) * c.percent / 100.0)
FROM coupons AS c WHERE c.code = 'EID10' AND orders.id = 1030;
```

```sql wrong | Adds up unit prices and leaves out the quantities
ALTER TABLE orders
  ADD COLUMN coupon_id integer REFERENCES coupons (id),
  ADD COLUMN discount integer NOT NULL DEFAULT 0 CHECK (discount >= 0);
UPDATE orders SET coupon_id = c.id,
  discount = round((SELECT sum(unit_price) FROM order_items WHERE order_id = 1030) * c.percent / 100.0)
FROM coupons AS c WHERE c.code = 'EID10' AND orders.id = 1030;
```

hint: Both columns go in with `ALTER TABLE orders ADD COLUMN …`, and each can carry its constraints on the same line.
hint: The total of an order is `sum(quantity * unit_price)` over its lines. Put that in a subquery, and take the percentage from `coupons`.
why: The two columns do different jobs. `coupon_id` follows the coupon, so a corrected code shows up everywhere. `discount` remembers the moment of the sale, so last year's invoice still adds up.

## sort | follow-or-freeze | Follow the thing, or remember the moment
see: copy

For each value, decide what the design should do. "Look it up" means that it is stored once and joined when needed. "Keep a copy" means that the record stores its own value, and that value never changes afterwards.

item: The customer's email shown on the support screen || Look it up || Support has to reach the customer today, so an old address is of no use.
item: The unit price printed on last year's invoice || Keep a copy || An invoice must read the same whenever it is printed again.
item: The category name above the product list || Look it up || Renaming a category should change every page at once.
item: The city an order was shipped to || Keep a copy || The parcel went there. If the customer moves, that does not change.
item: The product name on the catalog page || Look it up || The catalog describes the product as it is now.
item: The amount charged to the card || Keep a copy || The charge happened. Editing an order line later must not rewrite it.
item: The tax rate applied to a sale || Keep a copy || Rates change by law, and a past sale keeps the rate of its own day.

why: The test is one question: "if the original changes tomorrow, should this change too?" Yes means a foreign key. No means a copied value, and somebody who knows why it was copied.
