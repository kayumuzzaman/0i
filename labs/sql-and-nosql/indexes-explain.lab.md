---
title: Make four slow screens fast
minutes: 35
goal: Design an index from the query, rewrite a filter that hides its column, index only the rows a screen reads, and drop the indexes nobody needs.
---
You work on `big_orders`, the 200,000 rows from the chapter, in a real PostgreSQL inside this page. After your SQL has run, a small function called `plan_report` runs the screen's query, counts the pages PostgreSQL really read, and tells you whether it had to sort. A scan of the whole table is 1,633 pages. Every screen here can be served with a few dozen at most.

Each check loads the big tables again from the start, so give it a few seconds.

## number | grow | Predict the shop in ten years
see: index

Today `big_orders` has 200,000 rows in 1,633 pages, and its primary key index holds 200,000 entries in 551 pages, so about 363 entries fit in one index page. Say every page of the tree, at every level, holds 363 entries, and the table has grown to 200 million rows of the same size.

field: Table pages a sequential scan reads || 1633000 || 2% || pages
field: Index pages one lookup reads, from the root to the leaf || 4 || 0 || pages

hint: The table is 1,000 times bigger. What happens to the number of pages that a scan reads?
hint: One level reaches 363 rows, two levels reach 363 × 363. Keep multiplying until you pass 200 million.
why: The scan grew a thousand times, and the lookup grew by one or two page reads. That is why a missing index stays invisible in the first months and then takes the page down, and why an index that fits today still fits in ten years.

## sql | one-index | One index, two screens
see: composite

The support team opens a customer and sees two boxes:

1. the customer's three largest orders: `WHERE customer_id = 4242 ORDER BY total DESC LIMIT 3`,
2. the customer's orders above 20,000 taka: `WHERE customer_id = 4242 AND total > 20000`.

Create **one** index that serves both boxes, for every customer. Each query may read at most 10 pages, and neither may sort.

```sql before
CREATE FUNCTION plan_report(query text, page_budget integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE plan jsonb; pages integer; sorts boolean;
BEGIN
  EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY OFF, FORMAT JSON) ' || query INTO plan;
  plan := plan -> 0 -> 'Plan';
  pages := (plan ->> 'Shared Hit Blocks')::integer + (plan ->> 'Shared Read Blocks')::integer;
  sorts := EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.**."Node Type"', '{}', true) AS t(n) WHERE n #>> '{}' LIKE '%Sort');
  RETURN CASE WHEN pages <= page_budget THEN 'at most ' || page_budget ELSE pages::text END || ' pages'
      || CASE WHEN sorts THEN ', then a sort' ELSE ', no sort' END;
END $$;
```

```sql starter
CREATE INDEX support_idx ON big_orders (total);
```

```sql verify
-- The three largest orders of customer 4242
SELECT plan_report('SELECT id, total FROM big_orders WHERE customer_id = 4242 ORDER BY total DESC LIMIT 3', 10);
-- The orders of customer 4242 above 20,000 taka
SELECT plan_report('SELECT id, total FROM big_orders WHERE customer_id = 4242 AND total > 20000', 10);
-- The three largest orders of another customer, 77
SELECT plan_report('SELECT id, total FROM big_orders WHERE customer_id = 77 ORDER BY total DESC LIMIT 3', 10);
-- One new index, and no more
SELECT count(*) AS new_indexes FROM pg_index WHERE indrelid = 'big_orders'::regclass AND NOT indisprimary;
```

```sql solution
CREATE INDEX support_idx ON big_orders (customer_id, total);
```

```sql wrong | The right columns in the wrong order
CREATE INDEX support_idx ON big_orders (total, customer_id);
```

```sql wrong | A partial index for the customer in the example, which helps nobody else
CREATE INDEX support_idx ON big_orders (total) WHERE customer_id = 4242;
```

```sql wrong | The right index and a second one that neither box needs
CREATE INDEX support_idx ON big_orders (customer_id, total);
CREATE INDEX support_total_idx ON big_orders (total);
```

```sql wrong | One index per column, which are not one index on both
CREATE INDEX support_customer_idx ON big_orders (customer_id);
CREATE INDEX support_total_idx ON big_orders (total);
```

hint: Both queries test one column with `=`. The other column is a range in one of them and the sort order in the other.
hint: Equality columns first, then the column you sort by or range over. A B-tree can be read in both directions, so `DESC` is up to you.
why: Inside one customer the entries are already in `total` order, so the first query reads three of them and stops, and the second starts at 20,000 and walks to the end. With the columns the other way round, one customer's entries are spread over the whole index.

db: big

## sql | hidden-column | Rewrite the filter, keep the index
see: function

Accounting reads the orders of one day through a view. There is already an index on `placed_at`, and the view does not use it: every read is a scan of 1,633 pages. Do not add an index. Rewrite the view so that it returns the same rows and reads at most 20 pages.

The session's time zone is Asia/Dhaka, so `'2026-07-01'` means midnight in Dhaka.

```sql before
CREATE INDEX big_orders_placed_idx ON big_orders (placed_at);
CREATE FUNCTION plan_report(query text, page_budget integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE plan jsonb; pages integer; sorts boolean;
BEGIN
  EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY OFF, FORMAT JSON) ' || query INTO plan;
  plan := plan -> 0 -> 'Plan';
  pages := (plan ->> 'Shared Hit Blocks')::integer + (plan ->> 'Shared Read Blocks')::integer;
  sorts := EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.**."Node Type"', '{}', true) AS t(n) WHERE n #>> '{}' LIKE '%Sort');
  RETURN CASE WHEN pages <= page_budget THEN 'at most ' || page_budget ELSE pages::text END || ' pages'
      || CASE WHEN sorts THEN ', then a sort' ELSE ', no sort' END;
END $$;
```

```sql starter
CREATE VIEW orders_of_1_july AS
SELECT id, placed_at, total
FROM big_orders
WHERE date(placed_at) = '2026-07-01';
```

```sql variant
INSERT INTO big_orders VALUES (200001, 1, 'paid', '2026-07-01 23:59:59.5+06', 500);
```

```sql verify
-- The view returns every order of 1 July and no other
SELECT count(*) AS orders, min(placed_at) AS first, max(placed_at) AS last, sum(total) AS taka FROM orders_of_1_july;
-- Reading the view uses the index
SELECT plan_report('SELECT id, placed_at, total FROM orders_of_1_july', 20);
```

```sql solution
CREATE VIEW orders_of_1_july AS
SELECT id, placed_at, total
FROM big_orders
WHERE placed_at >= '2026-07-01'
  AND placed_at < '2026-07-02';
```

```sql wrong | BETWEEN includes both ends, so an order at midnight on 2 July is counted too
CREATE VIEW orders_of_1_july AS
SELECT id, placed_at, total
FROM big_orders
WHERE placed_at BETWEEN '2026-07-01' AND '2026-07-02';
```

```sql wrong | A different way to wrap the column is still a wrapped column
CREATE VIEW orders_of_1_july AS
SELECT id, placed_at, total
FROM big_orders
WHERE placed_at::date = '2026-07-01';
```

```sql wrong | Ends the day at 23:59:59, which misses the last second
CREATE VIEW orders_of_1_july AS
SELECT id, placed_at, total
FROM big_orders
WHERE placed_at BETWEEN '2026-07-01' AND '2026-07-01 23:59:59';
```

hint: The index is sorted by `placed_at`. It knows nothing about the order of `date(placed_at)`.
hint: One day is a range: from its first moment up to, and not including, the first moment of the next day.
why: The usual other fix, an expression index on `date(placed_at)`, is refused here: "functions in index expression must be marked IMMUTABLE". Which day a `timestamptz` falls on depends on the session's time zone, so PostgreSQL will not store the answer. An index on `((placed_at AT TIME ZONE 'Asia/Dhaka')::date)` is accepted, but it is a new index, which the task rules out. A half-open range works for every date column and uses the index you have.

db: big

## sql | small-index | An index with a size limit
see: partial

The returns desk works through large cancelled orders, oldest first: `WHERE status = 'cancelled' AND total > 20000 ORDER BY placed_at LIMIT 20`. The page may read at most 30 pages and may not sort.

The disk is nearly full, so the index must stay under 200 kB. An index on all 200,000 rows takes several megabytes. Create one that fits.

```sql before
CREATE FUNCTION plan_report(query text, page_budget integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE plan jsonb; pages integer; sorts boolean;
BEGIN
  EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY OFF, FORMAT JSON) ' || query INTO plan;
  plan := plan -> 0 -> 'Plan';
  pages := (plan ->> 'Shared Hit Blocks')::integer + (plan ->> 'Shared Read Blocks')::integer;
  sorts := EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.**."Node Type"', '{}', true) AS t(n) WHERE n #>> '{}' LIKE '%Sort');
  RETURN CASE WHEN pages <= page_budget THEN 'at most ' || page_budget ELSE pages::text END || ' pages'
      || CASE WHEN sorts THEN ', then a sort' ELSE ', no sort' END;
END $$;
```

```sql starter
CREATE INDEX returns_idx ON big_orders (status, placed_at);
```

```sql verify
-- The returns desk page
SELECT plan_report('SELECT id, placed_at, total FROM big_orders WHERE status = ''cancelled'' AND total > 20000 ORDER BY placed_at LIMIT 20', 30);
-- The new index stays under 200 kB
SELECT CASE WHEN sum(pg_relation_size(indexrelid)) < 200 * 1024 THEN 'under 200 kB' ELSE pg_size_pretty(sum(pg_relation_size(indexrelid))) END AS index_size
FROM pg_index WHERE indrelid = 'big_orders'::regclass AND NOT indisprimary;
```

```sql solution
CREATE INDEX returns_idx ON big_orders (placed_at)
WHERE status = 'cancelled' AND total > 20000;
```

```sql wrong | Small, but it still holds every cancelled order
CREATE INDEX returns_idx ON big_orders (placed_at) WHERE status = 'cancelled';
```

```sql wrong | Has the right rows but is sorted by the wrong column
CREATE INDEX returns_idx ON big_orders (total) WHERE status = 'cancelled' AND total > 20000;
```

hint: The page only ever looks at rows that pass two tests. The index does not need entries for the others.
hint: `CREATE INDEX … ON big_orders (…) WHERE …`. The `WHERE` decides which rows get an entry. The column in brackets decides their order.
why: 4,160 of 200,000 orders pass both tests, so the index holds 2% of the entries, and an order that is delivered never touches it. The price is that it serves this one question: ask for totals above 15,000 and PostgreSQL can no longer prove that every row you want is in the index.

db: big

## sql | clean-up | Drop what nobody needs
see: cost

Over the years people added five indexes to `big_orders`. Each one slows down every insert. The shop runs exactly these queries against the table:

- the order page: `WHERE id = 1500`
- the history page: `WHERE customer_id = 4242 ORDER BY placed_at DESC LIMIT 5`
- the customer export: `WHERE customer_id = 4242`
- the packing screen: `WHERE status = 'paid' ORDER BY placed_at LIMIT 20`
- the monthly report: `sum(total) WHERE status = 'delivered'`

Drop every index that these queries can do without. The first four must stay within 20 pages without a sort, and the extra indexes together must fit in 7 MB.

```sql before
CREATE INDEX by_id ON big_orders (id);
CREATE INDEX by_customer ON big_orders (customer_id);
CREATE INDEX by_customer_date ON big_orders (customer_id, placed_at DESC);
CREATE INDEX by_status ON big_orders (status);
CREATE INDEX paid_queue ON big_orders (placed_at) WHERE status = 'paid';
CREATE FUNCTION plan_report(query text, page_budget integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE plan jsonb; pages integer; sorts boolean;
BEGIN
  EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, SUMMARY OFF, FORMAT JSON) ' || query INTO plan;
  plan := plan -> 0 -> 'Plan';
  pages := (plan ->> 'Shared Hit Blocks')::integer + (plan ->> 'Shared Read Blocks')::integer;
  sorts := EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.**."Node Type"', '{}', true) AS t(n) WHERE n #>> '{}' LIKE '%Sort');
  RETURN CASE WHEN pages <= page_budget THEN 'at most ' || page_budget ELSE pages::text END || ' pages'
      || CASE WHEN sorts THEN ', then a sort' ELSE ', no sort' END;
END $$;
```

```sql starter
-- by_id             (id)
-- by_customer       (customer_id)
-- by_customer_date  (customer_id, placed_at DESC)
-- by_status         (status)
-- paid_queue        (placed_at) WHERE status = 'paid'
DROP INDEX by_id;
```

```sql verify
-- The order page
SELECT plan_report('SELECT * FROM big_orders WHERE id = 1500', 20);
-- The history page
SELECT plan_report('SELECT * FROM big_orders WHERE customer_id = 4242 ORDER BY placed_at DESC LIMIT 5', 20);
-- The customer export
SELECT plan_report('SELECT * FROM big_orders WHERE customer_id = 4242', 20);
-- The packing screen
SELECT plan_report('SELECT * FROM big_orders WHERE status = ''paid'' ORDER BY placed_at LIMIT 20', 20);
-- The indexes beside the primary key fit in 7 MB
SELECT CASE WHEN sum(pg_relation_size(indexrelid)) <= 7 * 1024 * 1024 THEN 'at most 7 MB' ELSE pg_size_pretty(sum(pg_relation_size(indexrelid))) END AS index_size
FROM pg_index WHERE indrelid = 'big_orders'::regclass AND NOT indisprimary;
```

```sql solution
DROP INDEX by_id;       -- the primary key already has an index on id
DROP INDEX by_customer; -- by_customer_date starts with customer_id
DROP INDEX by_status;   -- 70% of rows are delivered, so the report scans anyway
```

```sql wrong | Keeps by_customer because the export filters on that column alone
DROP INDEX by_id;
DROP INDEX by_status;
```

```sql wrong | Keeps the narrow index and drops the one that saves the sort
DROP INDEX by_id;
DROP INDEX by_status;
DROP INDEX by_customer_date;
```

```sql wrong | Keeps by_status for the packing screen, which then has to sort 20,000 rows
DROP INDEX by_id;
DROP INDEX by_customer;
DROP INDEX paid_queue;
```

hint: Which index does a primary key bring with it?
hint: An index on `(a, b)` can answer everything an index on `(a)` can. That is the leftmost-prefix rule.
hint: `status` has four values and one of them is 70% of the table. Which of the two status queries would use `by_status`, and is there a better index for it?
why: Three of the five indexes did no work for any query, and every new order paid for all of them. On a live server, look for the unused ones with the `idx_scan` counter in `pg_stat_user_indexes` before you drop anything, and watch it for a full month so that the monthly jobs are included.

db: big
