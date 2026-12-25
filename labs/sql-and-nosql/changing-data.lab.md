---
title: Write to the shop without breaking it
minutes: 40
goal: Copy an order at today's prices, apply a messy price list safely, build an upsert with its sequence gaps, and put rules on a table that already holds bad rows.
---
In this lab you change data, and the checks look at the tables afterwards. Every check starts from a fresh copy of Jhuri, so nothing you do here can do harm. In a real shop there is no fresh copy, which is why each task asks what else your statement touched.

## sql | reorder | Buy it again, at today's price
see: insert-many

Imran wants everything from order 1007 again. His new order, 1031, already exists and has no lines yet. Write one statement that adds them:

- the same products and quantities as order 1007,
- each at **today's** price,
- without products that are off sale (`active` is false), and without products that have less stock than the quantity he wants.

```sql before
INSERT INTO orders (id, customer_id, status, placed_at, ship_city) VALUES (1031, 6, 'placed', '2026-10-29 09:30+06', 'Khulna');
```

```sql starter
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT 1031, oi.product_id, oi.quantity, oi.unit_price
FROM order_items AS oi
WHERE oi.order_id = 1007;
```

```sql solution
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT 1031, oi.product_id, oi.quantity, p.price
FROM order_items AS oi
JOIN products AS p ON p.id = oi.product_id
WHERE oi.order_id = 1007
  AND p.active
  AND p.stock >= oi.quantity;
```

```sql variant
INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (1007, 2, 1, 1650), (1007, 6, 1, 1250), (1007, 8, 2, 4200), (1007, 14, 11, 2600), (1007, 16, 1, 900);
UPDATE products SET active = false WHERE id = 16; -- off sale, with 15 still on the shelf
```

```sql verify
-- The lines of the new order
SELECT product_id, quantity, unit_price FROM order_items WHERE order_id = 1031 ORDER BY product_id;
-- The old order keeps the prices it was sold at
SELECT product_id, quantity, unit_price FROM order_items WHERE order_id = 1007 ORDER BY product_id;
-- The products are untouched: you were asked for the lines only
SELECT id, price, stock, active FROM products ORDER BY id;
```

```sql wrong | Uses today's price and still sells a discontinued product
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT 1031, oi.product_id, oi.quantity, p.price
FROM order_items AS oi
JOIN products AS p ON p.id = oi.product_id
WHERE oi.order_id = 1007;
```

```sql wrong | Checks that there is any stock, not that there is enough
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT 1031, oi.product_id, oi.quantity, p.price
FROM order_items AS oi
JOIN products AS p ON p.id = oi.product_id
WHERE oi.order_id = 1007 AND p.active AND p.stock > 0;
```

```sql wrong | Checks the stock and forgets that a product can be off sale while some is left
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT 1031, oi.product_id, oi.quantity, p.price
FROM order_items AS oi
JOIN products AS p ON p.id = oi.product_id
WHERE oi.order_id = 1007 AND p.stock >= oi.quantity;
```

hint: The old line knows what he bought. Which table knows what it costs today, and whether it can be sold?
hint: The `SELECT` part is an ordinary query. Run it without the `INSERT` first and look at its rows.
why: One statement did the whole job, so there is no moment at which half the lines exist. Somebody should also tell Imran that the pressure cooker was left out: add `RETURNING product_id` and the application can compare the two lists.

## sql | price-list | A supplier's list with repeats
see: update

A supplier sent new prices. They are in `price_list (sku, price, valid_from)`, with several rows for some products and prices that start in the future. Today is 29 October 2026.

Set `products.price` to the price that is valid today: for each `sku`, the row with the latest `valid_from` that is not after `2026-10-29`. Products that are not on the list keep their price.

The first attempt runs, reports a plausible row count, and picks an arbitrary row where there are several.

```sql before
CREATE TABLE price_list (sku text NOT NULL, price integer NOT NULL, valid_from date NOT NULL, PRIMARY KEY (sku, valid_from));
INSERT INTO price_list VALUES
  ('GR-TEA-01', 390, '2026-09-01'), ('GR-TEA-01', 450, '2026-12-01'), ('GR-TEA-01', 410, '2026-10-15'),
  ('GR-OIL-01', 320, '2026-09-01'), ('GR-OIL-01', 300, '2026-10-10'), ('XX-NEW-01', 999, '2026-10-01');
```

```sql starter
UPDATE products AS p
SET price = l.price
FROM price_list AS l
WHERE l.sku = p.sku;
```

```sql solution
UPDATE products AS p
SET price = l.price
FROM (
  SELECT DISTINCT ON (sku) sku, price
  FROM price_list
  WHERE valid_from <= '2026-10-29'
  ORDER BY sku, valid_from DESC
) AS l
WHERE l.sku = p.sku;
```

```sql variant
INSERT INTO price_list VALUES ('BK-NTB-01', 250, '2026-10-29'), ('BK-NTB-01', 260, '2026-10-30'), ('BK-NTB-01', 230, '2026-01-01'), ('CL-SCF-01', 950, '2026-11-01');
```

```sql verify
-- Every product and its price
SELECT sku, price FROM products ORDER BY id;
-- Old order lines still show what was paid
SELECT order_id, unit_price FROM order_items WHERE product_id = 9 ORDER BY order_id;
```

```sql wrong | Takes the highest price, which is not the newest one
UPDATE products AS p
SET price = l.price
FROM (SELECT sku, max(price) AS price FROM price_list WHERE valid_from <= '2026-10-29' GROUP BY sku) AS l
WHERE l.sku = p.sku;
```

```sql wrong | Takes the newest row even when it starts in December
UPDATE products AS p
SET price = l.price
FROM (SELECT DISTINCT ON (sku) sku, price FROM price_list ORDER BY sku, valid_from DESC) AS l
WHERE l.sku = p.sku;
```

```sql wrong | Uses a subquery with no WHERE outside, so products missing from the list would get NULL
UPDATE products AS p
SET price = (SELECT l.price FROM price_list AS l WHERE l.sku = p.sku AND l.valid_from <= '2026-10-29' ORDER BY l.valid_from DESC LIMIT 1);
```

hint: `UPDATE … FROM` is safe only when each product joins to at most one row. Shrink the list to one row per `sku` first.
hint: "The latest row per sku" is a job for `DISTINCT ON (sku)` or for `row_number()` in a derived table.
why: PostgreSQL gives no warning when a target row matches twice. Before you run an `UPDATE … FROM`, count the source rows per key: one `GROUP BY sku HAVING count(*) > 1` would have found this list's problem.

## code | upsert | Build INSERT … ON CONFLICT
see: upsert

Finish `insert(proposed, onConflict)` for a table of reviews with one rule: one review per product and customer. It returns the rows it wrote, as `RETURNING` does. Follow PostgreSQL:

- **Every** proposed row takes the next id from the sequence before the conflict is looked for. An id that is not used is never given back.
- `'error'`: a conflict throws an error with the words `duplicate key`, and the whole statement changes no row.
- `'nothing'`: the existing row stays as it is, and the proposed row is not returned.
- `'update'`: the existing row keeps its `id`, takes the proposed `rating`, and is returned.

```ts setup
type Proposed = { product_id: number; customer_id: number; rating: number };
type Review = Proposed & { id: number };
type OnConflict = 'error' | 'nothing' | 'update';
class Sequence {
  constructor(private last: number) {}
  next(): number { this.last += 1; return this.last; } // it only ever goes up
}
```

```ts starter
class ReviewTable {
  rows: Review[] = [{ id: 1, product_id: 9, customer_id: 1, rating: 5 }, { id: 13, product_id: 9, customer_id: 4, rating: 4 }];
  private ids = new Sequence(16);

  insert(proposed: Proposed[], onConflict: OnConflict): Review[] {
    const written = proposed.map((p) => ({ id: this.ids.next(), ...p }));
    this.rows.push(...written);
    return written;
  }
}
```

```ts tests
const byId = (t: ReviewTable, id: number) => t.rows.find((r) => r.id === id);
test('a new pair is stored with the next id', () => {
  const t = new ReviewTable();
  assert.deepEqual(t.insert([{ product_id: 9, customer_id: 11, rating: 5 }], 'error'), [{ id: 17, product_id: 9, customer_id: 11, rating: 5 }]);
  assert.equal(t.rows.length, 3);
});
test('DO UPDATE changes the existing review and keeps its id', () => {
  const t = new ReviewTable();
  assert.deepEqual(t.insert([{ product_id: 9, customer_id: 1, rating: 4 }], 'update'), [{ id: 1, product_id: 9, customer_id: 1, rating: 4 }]);
  assert.equal(byId(t, 1)?.rating, 4);
  assert.equal(t.rows.length, 2, 'there must still be one review for this pair');
});
test('the chapter\'s upsert: Ayesha keeps id 1, and Shirin gets 18 and not 17', () => {
  const t = new ReviewTable();
  const out = t.insert([{ product_id: 9, customer_id: 1, rating: 4 }, { product_id: 9, customer_id: 11, rating: 5 }], 'update');
  assert.deepEqual(out.map((r) => r.id), [1, 18], 'the first row took id 17 before its conflict was found');
});
test('DO NOTHING returns only what it wrote, and leaves the old review alone', () => {
  const t = new ReviewTable();
  const out = t.insert([{ product_id: 9, customer_id: 4, rating: 1 }, { product_id: 2, customer_id: 4, rating: 3 }], 'nothing');
  assert.deepEqual(out, [{ id: 18, product_id: 2, customer_id: 4, rating: 3 }]);
  assert.equal(byId(t, 13)?.rating, 4);
});
test('a plain INSERT that collides changes nothing, not even the rows before the collision', () => {
  const t = new ReviewTable();
  assert.throws(() => t.insert([{ product_id: 2, customer_id: 4, rating: 3 }, { product_id: 9, customer_id: 4, rating: 1 }], 'error'), /duplicate key/);
  assert.equal(t.rows.length, 2, 'the first row of a failed statement must not stay behind');
  assert.equal(t.insert([{ product_id: 3, customer_id: 4, rating: 5 }], 'error')[0].id, 19, 'the failed statement used up 17 and 18');
});
test('two new rows for the same pair collide with each other', () => {
  const t = new ReviewTable();
  const out = t.insert([{ product_id: 5, customer_id: 2, rating: 3 }, { product_id: 5, customer_id: 2, rating: 4 }], 'nothing');
  assert.deepEqual(out.map((r) => r.rating), [3], 'the first one wins, and the second finds it already there');
});
```

```ts solution
class ReviewTable {
  rows: Review[] = [{ id: 1, product_id: 9, customer_id: 1, rating: 5 }, { id: 13, product_id: 9, customer_id: 4, rating: 4 }];
  private ids = new Sequence(16);

  insert(proposed: Proposed[], onConflict: OnConflict): Review[] {
    const draft = this.rows.map((r) => ({ ...r })); // work on a copy, and keep it only if all goes well
    const written: Review[] = [];
    for (const p of proposed) {
      const id = this.ids.next();
      const old = draft.find((r) => r.product_id === p.product_id && r.customer_id === p.customer_id);
      if (!old) {
        const row = { id, ...p };
        draft.push(row);
        written.push(row);
      } else if (onConflict === 'error') {
        throw new Error('duplicate key value violates unique constraint');
      } else if (onConflict === 'update') {
        old.rating = p.rating;
        written.push(old);
      }
    }
    this.rows = draft;
    return written;
  }
}
```

```ts wrong | Looks first and takes an id only when it needs one, which gives a tidy sequence that PostgreSQL does not have
class ReviewTable {
  rows: Review[] = [{ id: 1, product_id: 9, customer_id: 1, rating: 5 }, { id: 13, product_id: 9, customer_id: 4, rating: 4 }];
  private ids = new Sequence(16);
  insert(proposed: Proposed[], onConflict: OnConflict): Review[] {
    const draft = this.rows.map((r) => ({ ...r }));
    const written: Review[] = [];
    for (const p of proposed) {
      const old = draft.find((r) => r.product_id === p.product_id && r.customer_id === p.customer_id);
      if (!old) { const row = { id: this.ids.next(), ...p }; draft.push(row); written.push(row); }
      else if (onConflict === 'error') throw new Error('duplicate key');
      else if (onConflict === 'update') { old.rating = p.rating; written.push(old); }
    }
    this.rows = draft;
    return written;
  }
}
```

```ts wrong | Stores each row at once, so a failed statement leaves half of itself behind
class ReviewTable {
  rows: Review[] = [{ id: 1, product_id: 9, customer_id: 1, rating: 5 }, { id: 13, product_id: 9, customer_id: 4, rating: 4 }];
  private ids = new Sequence(16);
  insert(proposed: Proposed[], onConflict: OnConflict): Review[] {
    const written: Review[] = [];
    for (const p of proposed) {
      const id = this.ids.next();
      const old = this.rows.find((r) => r.product_id === p.product_id && r.customer_id === p.customer_id);
      if (!old) { const row = { id, ...p }; this.rows.push(row); written.push(row); }
      else if (onConflict === 'error') throw new Error('duplicate key');
      else if (onConflict === 'update') { old.rating = p.rating; written.push(old); }
    }
    return written;
  }
}
```

hint: Take the id on the first line of the loop, before you look for an existing row.
hint: Make all changes on a copy of the rows, and replace `this.rows` only when the loop has finished. Then an error needs no clean-up.
why: Two things you just built surprise people in production: ids have holes, and a failed statement leaves no trace except those holes. One real rule is missing here: PostgreSQL refuses a `DO UPDATE` statement that would change the same row twice.

## sql | coupons | Rules for a table that is already dirty
see: add-constraint

The table `coupons (id, code, percent)` was filled by hand and has no rules. One coupon gives 150 percent off, and one has no percentage at all. The shop has decided:

- A discount above 90 becomes 90. A missing discount becomes 5.
- From now on the database refuses a percentage outside 1 to 90, a missing percentage, and a second coupon with the same `code`.

Repair the rows, then add the rules. You may use as many statements as you like. The checks then try to insert good and bad coupons.

```sql before
CREATE TABLE coupons (id integer PRIMARY KEY, code text NOT NULL, percent integer);
INSERT INTO coupons VALUES (1, 'EID10', 10), (2, 'OOPS', 150), (3, 'WELCOME', NULL), (4, 'PUJA25', 25);
```

```sql starter
ALTER TABLE coupons ADD CONSTRAINT coupons_percent_range CHECK (percent BETWEEN 1 AND 90);
```

```sql solution
UPDATE coupons SET percent = 90 WHERE percent > 90;
UPDATE coupons SET percent = 5 WHERE percent IS NULL;
ALTER TABLE coupons
  ALTER COLUMN percent SET NOT NULL,
  ADD CONSTRAINT coupons_percent_range CHECK (percent BETWEEN 1 AND 90),
  ADD CONSTRAINT coupons_code_key UNIQUE (code);
```

```sql variant
INSERT INTO coupons VALUES (5, 'STAFF', 95), (6, 'BLANK', NULL), (7, 'MAX', 90);
```

```sql verify
-- The old coupons, repaired
SELECT id, code, percent FROM coupons ORDER BY id;
-- A good coupon is accepted
INSERT INTO coupons VALUES (101, 'NEWYEAR', 15);
-- 95 percent is refused
INSERT INTO coupons VALUES (102, 'TOOMUCH', 95);
-- 0 percent is refused
INSERT INTO coupons VALUES (103, 'NOTHING', 0);
-- A coupon without a percentage is refused
INSERT INTO coupons VALUES (104, 'EMPTY', NULL);
-- A second EID10 is refused
INSERT INTO coupons VALUES (105, 'EID10', 20);
-- Only the good coupon was added
SELECT id, code FROM coupons WHERE id > 100 ORDER BY id;
```

```sql wrong | Forgets NOT NULL, and a CHECK lets NULL through
UPDATE coupons SET percent = 90 WHERE percent > 90;
UPDATE coupons SET percent = 5 WHERE percent IS NULL;
ALTER TABLE coupons
  ADD CONSTRAINT coupons_percent_range CHECK (percent BETWEEN 1 AND 90),
  ADD CONSTRAINT coupons_code_key UNIQUE (code);
```

```sql wrong | Adds the rules as NOT VALID and leaves the bad coupons in use
ALTER TABLE coupons
  ADD CONSTRAINT coupons_percent_range CHECK (percent BETWEEN 1 AND 90) NOT VALID,
  ADD CONSTRAINT coupons_code_key UNIQUE (code);
```

```sql wrong | Has no WHERE on the repair, so every coupon becomes 90 percent off
UPDATE coupons SET percent = 90;
ALTER TABLE coupons
  ALTER COLUMN percent SET NOT NULL,
  ADD CONSTRAINT coupons_percent_range CHECK (percent BETWEEN 1 AND 90),
  ADD CONSTRAINT coupons_code_key UNIQUE (code);
```

hint: Run the starter and read the error: a rule cannot be added while a row breaks it. Repair first.
hint: `percent > 90` does not find the row where `percent` is `NULL`. It needs its own `UPDATE`.
hint: `CHECK` passes when its condition is true **or unknown**. Which other rule closes that hole?
why: The order "find, repair, then add the rule" is the same for a table of four rows and for one of forty million. On the large one you would add the rule as `NOT VALID` first, so that no new bad row arrives while you repair the old ones.
