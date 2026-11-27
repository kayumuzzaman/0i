-- Extra tables for the index chapter: big enough that PostgreSQL has a real choice between
-- reading a whole table and using an index. Loaded on top of shop.sql. The rows are generated
-- with arithmetic, not random(), so every reader gets the same data and the same plans.

CREATE TABLE big_customers (
  id    integer PRIMARY KEY,
  email text NOT NULL,
  city  text NOT NULL
);

INSERT INTO big_customers
SELECT i,
       'user' || i || '@mail.example',
       (ARRAY['Dhaka', 'Dhaka', 'Dhaka', 'Dhaka', 'Chattogram', 'Chattogram', 'Sylhet', 'Khulna', 'Rajshahi', 'Barishal'])[1 + (i * 7) % 10]
FROM generate_series(1, 20000) AS i;

CREATE TABLE big_orders (
  id          integer PRIMARY KEY,
  customer_id integer NOT NULL,          -- 1 to 20,000; no index yet, on purpose
  status      text NOT NULL,
  placed_at   timestamptz NOT NULL,
  total       integer NOT NULL
);

INSERT INTO big_orders
SELECT i,
       1 + (i::bigint * 7919) % 20000,
       (ARRAY['delivered', 'delivered', 'delivered', 'delivered', 'delivered', 'delivered', 'delivered', 'shipped', 'paid', 'cancelled'])[1 + (i * 31) % 10],
       timestamptz '2025-01-01 00:00:00+06' + i * interval '4 minutes',
       200 + (i::bigint * 104729) % 25000
FROM generate_series(1, 200000) AS i;

-- Read every row when gathering statistics (the default samples at random), so that the planner's
-- row estimates, and therefore the plans in the book, are the same on every run.
SET default_statistics_target = 1000;
ANALYZE big_customers;
ANALYZE big_orders;
