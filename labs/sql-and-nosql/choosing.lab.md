---
title: Give every fact one home
minutes: 40
goal: Sort Jhuri's data into source and copy, search a JSONB corner without a text trap, pay out loyalty points in one transaction, and replace a dual write with an outbox that survives a crash at any point.
---
The question of this chapter is not which database is best. It is where each fact lives, who may be wrong about it for a moment, and what happens when a program dies halfway. You work on the real PostgreSQL for two tasks and on a small two-store shop, which you can crash, for the last one.

## sort | one-home | Source, copy, or fine to lose
see: together

Jhuri runs PostgreSQL and one Redis without persistence. Decide where each of these lives.

item: The captured payment of order 1017 || PostgreSQL is the source || Money must add up and survive a crash.
item: The loyalty points a customer can spend at checkout || PostgreSQL is the source || They behave like money and change in the same moment as an order.
item: The name on an order from September || PostgreSQL is the source || No other store can give it back when it is gone.
item: The best sellers of October || A copy in Redis, rebuilt from PostgreSQL || Every unit in it is also a row in `order_items`, so it can be counted again.
item: The JSON of the tea page || A copy in Redis, rebuilt from PostgreSQL || The next miss builds it from the row.
item: The stock counter at the gate of a flash sale || A copy in Redis, rebuilt from PostgreSQL || It is seeded from `products.stock`, and the guarded UPDATE has the final say.
item: How many requests customer 1 has sent in this minute || Only in Redis, and losing it is fine || After a restart the count begins again, and the worst case is a few requests too many.
item: Which customer a login token belongs to || Only in Redis, and losing it is fine || A restart logs people out. That is annoying, and nothing is lost for good.

why: The test for the middle group is a sentence you can finish: "if this store is empty tomorrow, we fill it again with this query". If nobody can finish the sentence, the data is in the wrong place or it is a source.

## sql | specs | Search the flexible corner
see: jsonb
ordered: yes

Every product now has its specifications in `attrs`, a `jsonb` column. The travel page lists **active** products that have a `water_resistance` and a battery of **at least 8 hours**. Return `id`, `name` and `hours`, the battery hours as a number, sorted by `id`. Hours can have decimals.

The query below returns nothing, although the Bluetooth speaker has 10 hours and IPX5.

```sql before
ALTER TABLE products ADD COLUMN attrs jsonb;
UPDATE products SET attrs = v.attrs::jsonb FROM (VALUES
  (1, '{"bands": ["2.4 GHz", "5 GHz"], "battery_mah": 3000}'), (2, '{"color": "black", "battery_hours": 6, "water_resistance": "IPX4"}'),
  (3, '{"storage_gb": 128, "ram_gb": 8, "screen_in": 6.5, "colors": ["black", "blue"]}'), (4, '{"watts": 30, "ports": ["USB-C"]}'),
  (5, '{"capacity_l": 1.8, "watts": 700}'), (6, '{"diameter_cm": 26, "material": "stainless steel", "induction": true}'),
  (7, '{"sizes": ["M", "L", "XL"], "fabric": "cotton", "color": "white"}'), (8, '{"fabric": "handloom cotton", "length_m": 5.5, "color": "red"}'),
  (9, '{"weight_g": 400, "origin": "Sylhet"}'), (10, '{"volume_ml": 1000}'), (11, '{"pages": 120, "pack_of": 5, "ruled": true}'),
  (12, '{"pages": 980, "languages": ["bn", "en"]}'), (13, '{"watts": 9, "color_temp_k": 4000}'),
  (14, '{"battery_hours": 10, "watts": 10, "water_resistance": "IPX5"}'), (15, '{"capacity_l": 5, "material": "aluminium"}'), (16, '{"fabric": "silk", "length_cm": 180, "color": "green"}')
) AS v (id, attrs) WHERE v.id = products.id;
```

```sql starter
SELECT id, name, attrs ->> 'battery_hours' AS hours
FROM products
WHERE active
  AND attrs ? 'water_resistance'
  AND attrs ->> 'battery_hours' >= '8'
ORDER BY id;
```

```sql solution
SELECT id, name, (attrs ->> 'battery_hours')::numeric AS hours
FROM products
WHERE active
  AND attrs ? 'water_resistance'
  AND (attrs ->> 'battery_hours')::numeric >= 8
ORDER BY id;
```

```sql variant
INSERT INTO products (sku, name, category_id, price, stock, active, attrs) VALUES
  ('LAB-01', 'Lab torch', 9, 700, 5, true, '{"battery_hours": 24, "water_resistance": "IPX7"}'),
  ('LAB-02', 'Lab headlamp', 9, 900, 5, true, '{"battery_hours": 8.5, "water_resistance": "IPX4"}'),
  ('LAB-03', 'Lab radio', 3, 900, 5, true, '{"battery_hours": 12}'),
  ('LAB-04', 'Lab lantern', 9, 900, 0, false, '{"battery_hours": 40, "water_resistance": "IPX4"}'),
  ('LAB-05', 'Lab dry bag', 6, 500, 5, true, '{"water_resistance": "IPX8"}'),
  ('LAB-06', 'Lab mystery box', 1, 500, 5, true, NULL),
  ('LAB-07', 'Lab clip light', 9, 500, 5, true, '{"battery_hours": 8, "water_resistance": "IPX4"}');
```

```sql wrong | Casts to integer, which stops the page at the first product with 8.5 hours
SELECT id, name, (attrs ->> 'battery_hours')::int AS hours
FROM products
WHERE active AND attrs ? 'water_resistance' AND (attrs ->> 'battery_hours')::int >= 8
ORDER BY id;
```

```sql wrong | Forgets the products that are off sale
SELECT id, name, (attrs ->> 'battery_hours')::numeric AS hours
FROM products
WHERE attrs ? 'water_resistance' AND (attrs ->> 'battery_hours')::numeric >= 8
ORDER BY id;
```

```sql wrong | Says more than 8 where the page says at least 8
SELECT id, name, (attrs ->> 'battery_hours')::numeric AS hours
FROM products
WHERE active
  AND attrs ? 'water_resistance'
  AND (attrs ->> 'battery_hours')::numeric > 8
ORDER BY id;
```

hint: `->>` gives text. In text, `'10'` comes before `'8'`, because the first character decides.
hint: Put the extraction in brackets and cast it: `(attrs ->> '…')::numeric`.
why: Nothing here failed loudly. In a real column `battery_hours numeric`, the wrong comparison would have been the right one, because the type is part of the table. That is the price of the flexible corner, and the reason why identity, money and relationships stay in columns.

## sql | points | Points that cannot be paid twice
see: decide

Loyalty points live in `customers.points`, which has `CHECK (points >= 0)`, and in `points_ledger (customer_id, order_id, points)`, where each order may appear once.

The rider's app reports that order 1026 has arrived. Write the SQL that sets the order to `delivered` at `2026-10-29 10:00+06`, writes one ledger row, and adds the points to the customer: one point for every full 100 taka of the order's total, the sum of its lines. In this lab, order 1026 has three more lines than in the chapters. Everything must happen together or not at all.

The app repeats the report when the connection is bad. If the order is no longer `shipped`, your SQL must change **nothing** and raise no error.

```sql before
ALTER TABLE customers ADD COLUMN points integer NOT NULL DEFAULT 0 CHECK (points >= 0);
UPDATE customers SET points = 40 WHERE id = 5;
INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (1026, 9, 1, 380), (1026, 10, 1, 290), (1026, 11, 1, 240);
CREATE TABLE points_ledger (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id integer NOT NULL REFERENCES customers (id),
  order_id    integer NOT NULL UNIQUE REFERENCES orders (id),
  points      integer NOT NULL
);
```

```sql starter
UPDATE orders SET status = 'delivered', delivered_at = '2026-10-29 10:00+06' WHERE id = 1026;
UPDATE customers SET points = points + 55 WHERE id = 5;
```

```sql verify
-- Order 1026 is delivered, at the time of the first report
SELECT id, status, delivered_at FROM orders WHERE id = 1026;
-- The ledger has one row for the order
SELECT customer_id, order_id, points FROM points_ledger ORDER BY id;
-- Farhana's balance matches it
SELECT id, points FROM customers WHERE id = 5;
-- No other order or customer was touched
SELECT (SELECT count(*) FROM orders WHERE status = 'delivered') AS delivered, (SELECT sum(points) FROM customers) AS all_points;
```

```sql variant
UPDATE orders SET status = 'delivered', delivered_at = '2026-10-29 09:58+06' WHERE id = 1026;
INSERT INTO points_ledger (customer_id, order_id, points) VALUES (5, 1026, 55);
UPDATE customers SET points = points + 55 WHERE id = 5;
```

```sql solution
WITH delivered AS (
  UPDATE orders
  SET status = 'delivered', delivered_at = '2026-10-29 10:00+06'
  WHERE id = 1026 AND status = 'shipped'
  RETURNING id, customer_id
), earned AS (
  INSERT INTO points_ledger (customer_id, order_id, points)
  SELECT d.customer_id, d.id, sum(oi.quantity * oi.unit_price) / 100
  FROM delivered AS d
  JOIN order_items AS oi ON oi.order_id = d.id
  GROUP BY d.customer_id, d.id
  RETURNING customer_id, points
)
UPDATE customers AS c
SET points = c.points + e.points
FROM earned AS e
WHERE c.id = e.customer_id;
```

```sql wrong | One transaction, but the second report runs into the UNIQUE constraint and raises an error
BEGIN;
UPDATE orders SET status = 'delivered', delivered_at = '2026-10-29 10:00+06' WHERE id = 1026 AND status = 'shipped';
INSERT INTO points_ledger (customer_id, order_id, points) VALUES (5, 1026, 55);
UPDATE customers SET points = points + 55 WHERE id = 5;
COMMIT;
```

```sql wrong | Guards the order and the ledger, and still pays the points again
BEGIN;
UPDATE orders SET status = 'delivered', delivered_at = '2026-10-29 10:00+06' WHERE id = 1026 AND status = 'shipped';
INSERT INTO points_ledger (customer_id, order_id, points) VALUES (5, 1026, 55) ON CONFLICT (order_id) DO NOTHING;
UPDATE customers SET points = points + 55 WHERE id = 5;
COMMIT;
```

```sql wrong | Rounds down line by line, which loses points that the whole order has earned
WITH delivered AS (
  UPDATE orders SET status = 'delivered', delivered_at = '2026-10-29 10:00+06'
  WHERE id = 1026 AND status = 'shipped'
  RETURNING id, customer_id
), earned AS (
  INSERT INTO points_ledger (customer_id, order_id, points)
  SELECT d.customer_id, d.id, sum(oi.quantity * oi.unit_price / 100)
  FROM delivered AS d JOIN order_items AS oi ON oi.order_id = d.id
  GROUP BY d.customer_id, d.id
  RETURNING customer_id, points
)
UPDATE customers AS c SET points = c.points + e.points FROM earned AS e WHERE c.id = e.customer_id;
```

hint: Only the first report finds the order in status `shipped`. Make everything else depend on the row that this `UPDATE` returns.
hint: `WITH a AS (UPDATE … RETURNING …), b AS (INSERT … SELECT … FROM a RETURNING …) UPDATE … FROM b` is one statement, so it is one transaction.
hint: `sum(quantity * unit_price) / 100` divides whole numbers and drops the rest, which is "every full 100 taka".
why: Three guarded statements in a row pass here too, but only because this page sends your whole text at once, and PostgreSQL treats one text as one transaction. An application that sends them one by one needs `BEGIN` and `COMMIT`, or the single statement of the hint. With points in MongoDB or Redis, no statement could do this, and you would be writing the next task by hand for every delivery. The ledger is not decoration either: when a customer asks why the balance is 95, it has the answer.

## code | outbox | Crash it anywhere
see: together

`placeOrder` saves an order in PostgreSQL and then sends it to the search index. When the server dies between the two, the order is in one store and not in the other, for ever.

Rewrite both functions:

- `placeOrder(pg, search, order)` may write to PostgreSQL only. `pg.transaction((tx) => { … })` applies `tx.insertOrder(order)` and `tx.insertOutbox(order)` together or not at all.
- `relay(pg, search)` runs again and again, also after a crash. `pg.unsent()` lists the outbox rows that are not marked, as `{ id, order }`, and `pg.markSent(id)` marks one.

The search index has `search.put(id, order)`, which stores under an id you give, and `search.post(order)`, which makes up a new id each time. The check crashes your code before **every** call it makes, one after the other, then restarts the relay and compares the two stores.

```ts setup
type Order = { id: number; product: number; quantity: number };
class Crash extends Error {}
// Counts the calls to both stores, and stops the program before call number `at`.
class Fuse { calls = 0; constructor(public at = Infinity) {} async pass() { await null; this.calls += 1; if (this.calls === this.at) throw new Crash('the server died'); } }
class Postgres {
  orders: Order[] = []; private outbox: { id: number; order: Order; sent: boolean }[] = [];
  constructor(private fuse: Fuse) {}
  async transaction(work: (tx: { insertOrder(o: Order): void; insertOutbox(o: Order): void }) => void) {
    await this.fuse.pass(); const orders: Order[] = []; const rows: Order[] = [];
    work({ insertOrder: (o) => { orders.push({ ...o }); }, insertOutbox: (o) => { rows.push({ ...o }); } });
    this.orders.push(...orders); for (const order of rows) this.outbox.push({ id: this.outbox.length + 1, order, sent: false });
  }
  async unsent(): Promise<{ id: number; order: Order }[]> { await this.fuse.pass(); return this.outbox.filter((r) => !r.sent).map(({ id, order }) => ({ id, order: { ...order } })); }
  async markSent(id: number) { await this.fuse.pass(); const row = this.outbox.find((r) => r.id === id); if (row) row.sent = true; }
}
class Search {
  docs = new Map<string, Order>(); down = false; private made = 0;
  constructor(private fuse: Fuse) {}
  private async reach() { await this.fuse.pass(); if (this.down) throw new Error('search index: timeout'); }
  async put(id: number | string, order: Order) { await this.reach(); this.docs.set(String(id), { ...order }); }
  async post(order: Order) { await this.reach(); this.made += 1; this.docs.set(`auto-${this.made}`, { ...order }); }
}
```

```ts starter
async function placeOrder(pg: Postgres, search: Search, order: Order): Promise<void> {
  await pg.transaction((tx) => tx.insertOrder(order));
  await search.post(order); // a second write, with no shared transaction
}

async function relay(pg: Postgres, search: Search): Promise<void> {
  // Nothing yet.
}
```

```ts tests
const orders: Order[] = [{ id: 1031, product: 9, quantity: 2 }, { id: 1032, product: 2, quantity: 1 }, { id: 1033, product: 9, quantity: 5 }];
const ids = (list: Iterable<Order>) => [...list].map((o) => o.id).sort();
// Runs the shop with a crash before call number `at`, restarts it, and returns both stores.
async function day(at: number) {
  const fuse = new Fuse(at); const pg = new Postgres(fuse); const search = new Search(fuse);
  const survive = (e: unknown) => { if (!(e instanceof Crash)) throw e; };
  for (const o of orders) { await placeOrder(pg, search, o).catch(survive); await relay(pg, search).catch(survive); }
  await relay(pg, search).catch(survive); await relay(pg, search).catch(survive);
  return { pg, search, calls: fuse.calls };
}
test('on a good day, both stores have the three orders', async () => {
  const { pg, search } = await day(Infinity);
  assert.deepEqual([ids(pg.orders), ids(search.docs.values())], [[1031, 1032, 1033], [1031, 1032, 1033]], '[PostgreSQL, search index]');
});
test('a crash before any call leaves the two stores equal in the end', async () => {
  const { calls } = await day(Infinity);
  for (let at = 1; at <= calls; at += 1) {
    const { pg, search } = await day(at);
    assert.deepEqual(ids(search.docs.values()), ids(pg.orders), `crash before call ${at} of ${calls}: "yours" is the search index, "expected" is PostgreSQL`);
  }
});
test('customers can order while the search index is down', async () => {
  const fuse = new Fuse(); const pg = new Postgres(fuse); const search = new Search(fuse); search.down = true;
  await placeOrder(pg, search, orders[0]); await relay(pg, search).catch(() => {});
  assert.equal(search.docs.size, 0); search.down = false; await relay(pg, search);
  assert.deepEqual(ids(search.docs.values()), [1031], 'the search index after it came back');
});
test('a relay with nothing to do sends nothing', async () => {
  const { pg, search } = await day(Infinity); search.docs.clear(); await relay(pg, search);
  assert.equal(search.docs.size, 0, 'orders sent again although they were marked');
});
```

```ts solution
async function placeOrder(pg: Postgres, search: Search, order: Order): Promise<void> {
  await pg.transaction((tx) => {
    tx.insertOrder(order);
    tx.insertOutbox(order);
  });
}

async function relay(pg: Postgres, search: Search): Promise<void> {
  for (const row of await pg.unsent()) {
    await search.put(row.order.id, row.order);
    await pg.markSent(row.id);
  }
}
```

```ts wrong | Marks the row before sending it, so a crash in between loses the order
async function placeOrder(pg: Postgres, search: Search, order: Order): Promise<void> {
  await pg.transaction((tx) => { tx.insertOrder(order); tx.insertOutbox(order); });
}
async function relay(pg: Postgres, search: Search): Promise<void> {
  for (const row of await pg.unsent()) { await pg.markSent(row.id); await search.put(row.order.id, row.order); }
}
```

```ts wrong | Uses post, so a row that is sent twice becomes two documents
async function placeOrder(pg: Postgres, search: Search, order: Order): Promise<void> {
  await pg.transaction((tx) => { tx.insertOrder(order); tx.insertOutbox(order); });
}
async function relay(pg: Postgres, search: Search): Promise<void> {
  for (const row of await pg.unsent()) { await search.post(row.order); await pg.markSent(row.id); }
}
```

```ts wrong | Saves the order and the outbox row in two transactions, which is a dual write again
async function placeOrder(pg: Postgres, search: Search, order: Order): Promise<void> {
  await pg.transaction((tx) => tx.insertOrder(order));
  await pg.transaction((tx) => tx.insertOutbox(order));
}
async function relay(pg: Postgres, search: Search): Promise<void> {
  for (const row of await pg.unsent()) { await search.put(row.order.id, row.order); await pg.markSent(row.id); }
}
```

hint: One transaction can hold two inserts. That is the only step in the whole design that is atomic.
hint: In `relay`, ask for each order of the two calls: what is left behind if the server dies in between? Late is fine, lost is not.
hint: A row can be sent twice. What must the receiver do so that the second time changes nothing?
why: The search index is now late by the time between two runs of the relay, and never wrong for longer than that. This "at least once, and safe to repeat" pair is what the tools for change data capture give you too, so the receiving side has to be written this way whichever of them you choose.
