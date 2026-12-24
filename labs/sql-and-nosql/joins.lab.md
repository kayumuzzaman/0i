---
title: Answer four questions the shop asks
minutes: 30
goal: Pick the right join for each question, keep the rows that have no partner, and catch a total that a join has quietly multiplied.
---
Every task runs on the Jhuri data in a real PostgreSQL inside this page. Your rows are compared with the right ones, and then once more on data with extra rows, so an answer that only fits today's data will not pass.

## sql | basket | Who bought what
see: three
ordered: yes

The packing team wants the lines of order 1002: the customer's name, the product's name and the quantity, sorted by product name.

```sql starter
SELECT c.name, p.name, oi.quantity
FROM orders AS o
-- join the other three tables here
WHERE o.id = 1002
ORDER BY p.name;
```

```sql solution
SELECT c.name, p.name, oi.quantity
FROM orders AS o
JOIN customers AS c ON c.id = o.customer_id
JOIN order_items AS oi ON oi.order_id = o.id
JOIN products AS p ON p.id = oi.product_id
WHERE o.id = 1002
ORDER BY p.name;
```

```sql variant
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT 1002, p.id, 7, p.price FROM products AS p
WHERE NOT EXISTS (SELECT 1 FROM order_items AS oi WHERE oi.order_id = 1002 AND oi.product_id = p.id)
ORDER BY p.id LIMIT 2;
```

```sql wrong | Joins products on the order id, which pairs unrelated rows
SELECT c.name, p.name, oi.quantity
FROM orders AS o
JOIN customers AS c ON c.id = o.customer_id
JOIN order_items AS oi ON oi.order_id = o.id
JOIN products AS p ON p.id = oi.order_id
WHERE o.id = 1002
ORDER BY p.name;
```

hint: Follow the pointers one at a time: `orders.customer_id` to `customers.id`, then `order_items.order_id` to `orders.id`, then `order_items.product_id` to `products.id`.
why: Each join crosses one boundary between tables. When a query with four tables looks hard, write the joins in the order you would follow the ids by hand.

## sql | never-reviewed | Find what is missing
see: left

Marketing wants to ask for reviews. List the `id` and `name` of every active product that nobody has reviewed.

```sql starter
SELECT p.id, p.name
FROM products AS p
JOIN reviews AS r ON r.product_id = p.id
WHERE p.active;
```

```sql solution
SELECT p.id, p.name
FROM products AS p
LEFT JOIN reviews AS r ON r.product_id = p.id
WHERE p.active AND r.id IS NULL;
```

```sql variant
INSERT INTO products (sku, name, category_id, price, stock, active) VALUES
  ('LAB-01', 'Lab mug', 5, 300, 5, true), ('LAB-02', 'Lab poster', 8, 100, 5, false);
```

```sql wrong | Forgets that products taken off sale should not be listed
SELECT p.id, p.name
FROM products AS p
LEFT JOIN reviews AS r ON r.product_id = p.id
WHERE r.id IS NULL;
```

```sql wrong | Puts the missing-row test in ON, where it matches nothing and removes nothing
SELECT p.id, p.name
FROM products AS p
LEFT JOIN reviews AS r ON r.product_id = p.id AND r.id IS NULL
WHERE p.active;
```

hint: An inner join can only show products that do have a review. Which join keeps the ones that do not?
hint: After a left join, a product with no review has `NULL` in every column that came from `reviews`.
why: A left join followed by `IS NULL` on the other table's key is how SQL asks "which of these have no partner?". The same shape finds customers who never ordered and invoices nobody paid.

## sql | on-or-where | Keep everyone on the list
see: on-where
ordered: yes

For customers 9 to 12, show the name and the number of orders placed on or after 1 October 2026, with 0 for customers who placed none. Sort by customer id.

```sql starter
SELECT c.name, count(o.id) AS october_orders
FROM customers AS c
LEFT JOIN orders AS o ON o.customer_id = c.id
WHERE c.id BETWEEN 9 AND 12
  AND o.placed_at >= '2026-10-01'
GROUP BY c.id, c.name
ORDER BY c.id;
```

```sql solution
SELECT c.name, count(o.id) AS october_orders
FROM customers AS c
LEFT JOIN orders AS o ON o.customer_id = c.id
  AND o.placed_at >= '2026-10-01'
WHERE c.id BETWEEN 9 AND 12
GROUP BY c.id, c.name
ORDER BY c.id;
```

```sql variant
INSERT INTO orders (customer_id, status, placed_at, ship_city) VALUES (11, 'placed', '2026-10-28 10:00+06', 'Dhaka'), (12, 'placed', '2026-09-30 10:00+06', 'Chattogram'), (10, 'placed', '2026-10-01 00:00+06', 'Sylhet');
```

```sql wrong | Counts rows with count(*), so a customer with no orders shows 1
SELECT c.name, count(*) AS october_orders
FROM customers AS c
LEFT JOIN orders AS o ON o.customer_id = c.id
  AND o.placed_at >= '2026-10-01'
WHERE c.id BETWEEN 9 AND 12
GROUP BY c.id, c.name
ORDER BY c.id;
```

```sql wrong | Starts after the first moment of October, not at it
SELECT c.name, count(o.id) AS october_orders
FROM customers AS c
LEFT JOIN orders AS o ON o.customer_id = c.id
  AND o.placed_at > '2026-10-01'
WHERE c.id BETWEEN 9 AND 12
GROUP BY c.id, c.name
ORDER BY c.id;
```

hint: The date describes which orders count as a match. Where does a rule about matching belong?
hint: `count(o.id)` skips `NULL`, and `count(*)` counts the row whatever is in it.
why: A filter on the right-hand table in `WHERE` turns a left join back into an inner join, because `NULL >= '2026-10-01'` is not true. This is among the most common wrong reports in real systems, and nothing about it raises an error.

## sql | fan-out | Fix a total that is too big
see: fan-out
ordered: yes

This query should show, for each customer who has ordered, the number of orders and the total quantity of items bought. The order counts are too high. Fix it. Return the customer id, the number of orders and the total quantity, sorted by customer id.

```sql starter
SELECT o.customer_id, count(o.id) AS orders, sum(oi.quantity) AS items
FROM orders AS o
JOIN order_items AS oi ON oi.order_id = o.id
GROUP BY o.customer_id
ORDER BY o.customer_id;
```

```sql solution
SELECT o.customer_id, count(DISTINCT o.id) AS orders, sum(oi.quantity) AS items
FROM orders AS o
JOIN order_items AS oi ON oi.order_id = o.id
GROUP BY o.customer_id
ORDER BY o.customer_id;
```

```sql variant
INSERT INTO orders (id, customer_id, status, placed_at, ship_city) VALUES (2001, 11, 'placed', '2026-10-28 10:00+06', 'Dhaka');
INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (2001, 1, 2, 3200), (2001, 2, 2, 1800), (2001, 3, 1, 900);
```

```sql wrong | Adds DISTINCT to the sum too, which drops lines with equal quantities
SELECT o.customer_id, count(DISTINCT o.id) AS orders, sum(DISTINCT oi.quantity) AS items
FROM orders AS o
JOIN order_items AS oi ON oi.order_id = o.id
GROUP BY o.customer_id
ORDER BY o.customer_id;
```

hint: After the join there is one row per order line, not one per order. What is `count(o.id)` counting?
hint: You want each order counted once, however many lines it has.
why: A join to the "many" side repeats every row of the "one" side. Anything you count or add from the repeated side is multiplied, and the result still looks like a plausible number.
