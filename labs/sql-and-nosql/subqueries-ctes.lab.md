---
title: Ask questions inside questions
minutes: 40
goal: Compare each row with its own group, fix an anti-join that returns nothing, write the loop behind WITH RECURSIVE, and use it to add up a tree of any depth.
---
Four jobs from Jhuri's back office. Each needs the answer to a smaller question first, and each has an obvious version that runs without an error and is wrong.

## sql | own-average | Expensive for its category
see: correlated
ordered: yes

The buyer wants the products that cost more than the average product **of their own category**. The query below compares everything with one average for the whole shop, so it lists phones and sarees and never an expensive tea. Fix it. Return `id`, `name` and `price`, sorted by `id`.

```sql starter
SELECT p.id, p.name, p.price
FROM products AS p
WHERE p.price > (SELECT avg(price) FROM products)
ORDER BY p.id;
```

```sql solution
SELECT p.id, p.name, p.price
FROM products AS p
WHERE p.price > (
  SELECT avg(q.price)
  FROM products AS q
  WHERE q.category_id = p.category_id
)
ORDER BY p.id;
```

```sql variant
INSERT INTO products (sku, name, category_id, price, stock, active) VALUES
  ('LAB-01', 'Lab lantern', 9, 1500, 5, true), ('LAB-02', 'Lab pen', 8, 30, 5, true), ('LAB-03', 'Lab radio', 3, 9000, 5, true),
  ('LAB-04', 'Lab old lamp', 9, 400, 0, false);
```

```sql wrong | Forgets the aliases, so the inner query compares category_id with itself
SELECT p.id, p.name, p.price
FROM products AS p
WHERE p.price > (
  SELECT avg(price)
  FROM products
  WHERE category_id = category_id
)
ORDER BY p.id;
```

```sql wrong | Uses >=, which lets in every product that is alone in its category
SELECT p.id, p.name, p.price
FROM products AS p
WHERE p.price >= (SELECT avg(q.price) FROM products AS q WHERE q.category_id = p.category_id)
ORDER BY p.id;
```

```sql wrong | Leaves products that are off sale out of the average, which nobody asked for
SELECT p.id, p.name, p.price
FROM products AS p
WHERE p.price > (SELECT avg(q.price) FROM products AS q WHERE q.category_id = p.category_id AND q.active)
ORDER BY p.id;
```

hint: The inner query has to know which product it is working for. Give the inner copy of `products` its own alias.
hint: Inside the subquery, compare the inner row's `category_id` with the outer row's.
why: A name without an alias belongs to the nearest query, so `category_id = category_id` is quietly true for every row. In a correlated subquery, write every column as `alias.column`.

## sql | leaf-categories | The list that came back empty
see: not-in
ordered: yes

The product form should offer only the categories at the bottom of the tree: those that are nobody's parent. This query returns no rows at all. Fix it. Return `id` and `name`, sorted by `id`.

```sql starter
SELECT id, name
FROM categories
WHERE id NOT IN (SELECT parent_id FROM categories)
ORDER BY id;
```

```sql solution
SELECT c.id, c.name
FROM categories AS c
WHERE NOT EXISTS (
  SELECT 1
  FROM categories AS child
  WHERE child.parent_id = c.id
)
ORDER BY c.id;
```

```sql variant
INSERT INTO categories (id, name, parent_id) VALUES (10, 'Earphones', 3), (11, 'Toys', NULL);
```

```sql wrong | Keeps the categories that have a parent, which loses Clothing, Groceries and Books
SELECT id, name
FROM categories
WHERE parent_id IS NOT NULL
ORDER BY id;
```

```sql wrong | Tests the wrong way round: "my parent is missing" and not "I am nobody's parent"
SELECT c.id, c.name
FROM categories AS c
WHERE NOT EXISTS (SELECT 1 FROM categories AS parent WHERE parent.id = c.parent_id)
ORDER BY c.id;
```

hint: Run `SELECT parent_id FROM categories` on its own. What is in the list besides numbers?
hint: Say it as "there is no category whose parent is this one", and write that with `NOT EXISTS`.
why: `id <> NULL` is unknown, and one unknown in a chain of `AND` is enough to stop the whole test from being true. The query was correct until the first top-level category was stored.

## code | recursion | Write the loop behind WITH RECURSIVE
see: recursive

Write `recursive(anchor, term, union)`. It does what PostgreSQL does:

1. The anchor rows go into the result and become the **working table**.
2. While the working table is not empty, call `term(working)`. The rows it returns go into the result and become the next working table.

With `union` set to `'ALL'`, every row is kept. With `'DISTINCT'`, a row that is equal to one already in the result is dropped, and does not go into the working table either. That holds for the anchor rows too.

Then write `referrals(customers, start)` on top of it. It returns `{ id, depth }` for the start customer (depth 1) and everybody below them, each person once, and it must end even when the data contains a loop.

```ts setup
type Customer = { id: number; name: string; referred_by: number | null };
const make = (id: number, name: string, referred_by: number | null): Customer => ({ id, name, referred_by });
const jhuri: Customer[] = [
  make(1, 'Ayesha', null), make(2, 'Tanvir', null), make(3, 'Nusrat', 1), make(4, 'Rafiq', null), make(5, 'Farhana', 1), make(6, 'Imran', 2),
  make(7, 'Sadia', 3), make(8, 'Kamal', null), make(9, 'Mitu', 5), make(10, 'Arif', 4), make(11, 'Shirin', null), make(12, 'Joy', 7),
];
// Somebody edits the data: Ayesha was referred by Joy. Now 1 -> 3 -> 7 -> 12 -> 1.
const looped: Customer[] = jhuri.map((c) => (c.id === 1 ? { ...c, referred_by: 12 } : c));
```

```ts starter
function recursive<T>(anchor: T[], term: (working: T[]) => T[], union: 'ALL' | 'DISTINCT'): T[] {
  return [...anchor, ...term(anchor)]; // one round only
}

function referrals(customers: Customer[], start: number): { id: number; depth: number }[] {
  return recursive([{ id: start, depth: 1 }], () => [], 'ALL');
}
```

```ts tests
// Stops a runaway loop, so that you get a message and not a frozen check.
function guarded<T>(term: (working: T[]) => T[], calls: T[][] = []) {
  return (working: T[]) => { calls.push([...working]); if (calls.length > 50) throw new Error('still running after 50 rounds: this query would never end'); return term(working); };
}
const children = (rows: number[]) => jhuri.filter((c) => c.referred_by !== null && rows.includes(c.referred_by)).map((c) => c.id);
const byDepth = (rows: { id: number; depth: number }[]) => rows.map((r) => `${r.depth}:${r.id}`).sort();

test('the chain below Ayesha is found round by round', () => {
  assert.deepEqual(recursive([1], guarded(children), 'ALL'), [1, 3, 5, 7, 9, 12]);
});
test('each round sees only the rows of the round before', () => {
  const calls: number[][] = [];
  recursive([1], guarded(children, calls), 'ALL');
  assert.deepEqual(calls, [[1], [3, 5], [7, 9], [12]], 'the working table is replaced each round, it does not grow');
});
test('an empty anchor gives an empty result and never runs the term', () => {
  const calls: number[][] = [];
  assert.deepEqual(recursive([], guarded(children, calls), 'ALL'), []);
  assert.equal(calls.length, 0);
});
test('ALL keeps equal rows', () => {
  assert.deepEqual(recursive([{ n: 1 }], (w) => (w[0].n === 1 ? [{ n: 2 }, { n: 2 }] : []), 'ALL'), [{ n: 1 }, { n: 2 }, { n: 2 }]);
});
test('DISTINCT drops rows that are already in the result, and so ends in a loop', () => {
  const next = (w: { n: number }[]) => w.map(({ n }) => ({ n: (n + 1) % 3 }));
  assert.deepEqual(recursive([{ n: 0 }], guarded(next), 'DISTINCT'), [{ n: 0 }, { n: 1 }, { n: 2 }]);
  assert.deepEqual(recursive([{ n: 5 }], (w) => (w[0].n === 5 ? [{ n: 6 }, { n: 6 }] : []), 'DISTINCT'), [{ n: 5 }, { n: 6 }], 'two equal rows in one round count once');
  assert.deepEqual(recursive([{ n: 8 }, { n: 8 }], () => [], 'DISTINCT'), [{ n: 8 }], 'two equal anchor rows count once');
});
test('referrals gives the chapter\'s depths', () => {
  assert.deepEqual(byDepth(referrals(jhuri, 1)), ['1:1', '2:3', '2:5', '3:7', '3:9', '4:12']);
  assert.deepEqual(byDepth(referrals(jhuri, 11)), ['1:11'], 'Shirin has referred nobody');
});
test('referrals ends when Ayesha is her own descendant', () => {
  assert.deepEqual(byDepth(referrals(looped, 1)), ['1:1', '2:3', '2:5', '3:7', '3:9', '4:12']);
});
```

```ts solution
function recursive<T>(anchor: T[], term: (working: T[]) => T[], union: 'ALL' | 'DISTINCT'): T[] {
  const result: T[] = [];
  const seen = new Set<string>();
  const add = (rows: T[]) => {
    const fresh = rows.filter((row) => {
      const key = JSON.stringify(row);
      if (union === 'DISTINCT' && seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    result.push(...fresh);
    return fresh;
  };
  let working = add(anchor);
  while (working.length > 0) working = add(term(working));
  return result;
}

function referrals(customers: Customer[], start: number): { id: number; depth: number }[] {
  const rows = recursive(
    [{ id: start, depth: 1, path: [start] }],
    (working) => working.flatMap((p) => customers
      .filter((c) => c.referred_by === p.id && !p.path.includes(c.id))
      .map((c) => ({ id: c.id, depth: p.depth + 1, path: [...p.path, c.id] }))),
    'ALL',
  );
  return rows.map(({ id, depth }) => ({ id, depth }));
}
```

```ts wrong | Hands the whole result to the term each round, so old rows are found again and again
function recursive<T>(anchor: T[], term: (working: T[]) => T[], union: 'ALL' | 'DISTINCT'): T[] {
  let result = [...anchor];
  for (let round = 0; round < 60 && anchor.length; round += 1) {
    const found = term(result).filter((row) => !result.some((r) => JSON.stringify(r) === JSON.stringify(row)));
    if (!found.length) break;
    result = [...result, ...found];
  }
  return result;
}
function referrals(customers: Customer[], start: number): { id: number; depth: number }[] {
  const ids = recursive([start], (w) => customers.filter((c) => c.referred_by !== null && w.includes(c.referred_by)).map((c) => c.id), 'DISTINCT');
  return ids.map((id) => ({ id, depth: 1 }));
}
```

```ts wrong | Trusts UNION to stop the loop, but the depth makes every lap look new
function recursive<T>(anchor: T[], term: (working: T[]) => T[], union: 'ALL' | 'DISTINCT'): T[] {
  const result: T[] = [];
  let working = anchor;
  for (let round = 0; working.length && round < 60; round += 1) {
    const kept: T[] = [];
    for (const row of working) if (union === 'ALL' || ![...result, ...kept].some((r) => JSON.stringify(r) === JSON.stringify(row))) kept.push(row);
    result.push(...kept);
    working = kept.length ? term(kept) : [];
  }
  return result;
}
function referrals(customers: Customer[], start: number): { id: number; depth: number }[] {
  return recursive([{ id: start, depth: 1 }], (w) => w.flatMap((p) => customers.filter((c) => c.referred_by === p.id).map((c) => ({ id: c.id, depth: p.depth + 1 }))), 'DISTINCT');
}
```

```ts wrong | Checks the new rows for duplicates and forgets the anchor
function recursive<T>(anchor: T[], term: (working: T[]) => T[], union: 'ALL' | 'DISTINCT'): T[] {
  const result: T[] = [...anchor];
  const seen = new Set(anchor.map((row) => JSON.stringify(row)));
  let working = anchor;
  while (working.length) {
    working = term(working).filter((row) => {
      const key = JSON.stringify(row);
      if (union === 'DISTINCT' && seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    result.push(...working);
  }
  return result;
}
function referrals(customers: Customer[], start: number): { id: number; depth: number }[] {
  const visited = new Set([start]);
  return recursive([{ id: start, depth: 1 }], (w) => w.flatMap((p) => customers
    .filter((c) => c.referred_by === p.id && !visited.has(c.id))
    .map((c) => { visited.add(c.id); return { id: c.id, depth: p.depth + 1 }; })), 'ALL');
}
```

hint: Two lists: the result, which only grows, and the working table, which is replaced each round.
hint: For `'DISTINCT'`, keep a `Set` of `JSON.stringify(row)` for everything already in the result, and check the rows of one round against each other too.
hint: In `referrals`, carry the ids visited so far in each row, and skip a customer who is already in that list.
why: The visited list is what the chapter calls a cycle guard, and PostgreSQL's `CYCLE` clause keeps the same kind of list for you. Trees in real tables get loops from a careless edit or an import, so a recursive query without a guard is a query that may one day never return.

## sql | category-tree | Count a whole branch
see: recursive
ordered: yes

The menu shows each **top-level** category with the number of products in it **or in any category below it**, at any depth. The version below looks at one level only and says that Home and kitchen is empty. Return `name` and `products` for every top-level category, 0 included, sorted by `name`.

```sql starter
SELECT c.name, count(p.id) AS products
FROM categories AS c
LEFT JOIN products AS p ON p.category_id = c.id
WHERE c.parent_id IS NULL
GROUP BY c.id, c.name
ORDER BY c.name;
```

```sql solution
WITH RECURSIVE tree AS (
  SELECT id, name AS top
  FROM categories
  WHERE parent_id IS NULL
  UNION ALL
  SELECT c.id, t.top
  FROM categories AS c
  JOIN tree AS t ON c.parent_id = t.id
)
SELECT t.top AS name, count(p.id) AS products
FROM tree AS t
LEFT JOIN products AS p ON p.category_id = t.id
GROUP BY t.top
ORDER BY t.top;
```

```sql variant
INSERT INTO categories (id, name, parent_id) VALUES (10, 'Earphones', 3), (11, 'Wired earphones', 10), (12, 'Toys', NULL);
INSERT INTO products (sku, name, category_id, price, stock, active) VALUES ('LAB-01', 'Lab earphones', 11, 300, 5, true), ('LAB-02', 'Lab earbuds', 10, 500, 5, true);
```

```sql wrong | Joins one extra level by hand, which is right until the tree grows a third
SELECT c.name, count(p.id) AS products
FROM categories AS c
LEFT JOIN categories AS k ON k.parent_id = c.id OR k.id = c.id
LEFT JOIN products AS p ON p.category_id = k.id
WHERE c.parent_id IS NULL
GROUP BY c.id, c.name
ORDER BY c.name;
```

```sql wrong | Counts rows with count(*), so an empty category shows 1
WITH RECURSIVE tree AS (
  SELECT id, name AS top FROM categories WHERE parent_id IS NULL
  UNION ALL
  SELECT c.id, t.top FROM categories AS c JOIN tree AS t ON c.parent_id = t.id
)
SELECT t.top AS name, count(*) AS products
FROM tree AS t
LEFT JOIN products AS p ON p.category_id = t.id
GROUP BY t.top
ORDER BY t.top;
```

hint: The chapter's `tree` builds a path on the way down. Here, carry something else: the name of the top-level category each row started from.
hint: After the recursion you have one row per category, labelled with its top. Join the products to that, and group by the label.
why: Carrying the root down the recursion turns "any depth" into an ordinary `GROUP BY`. The same shape totals the cost of a department with all its teams, or the size of a folder with everything in it.
