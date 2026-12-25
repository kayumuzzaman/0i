---
title: Shape a schema, then change it while people use it
minutes: 50
goal: Split a table that repeats its facts, add a rule and repair a counter in PostgreSQL, and rename a column during live deployments without one wrong answer.
---
The print shop of the photo app started with one wide table. You will take it apart, protect it and repair it. The first three tasks run on a real PostgreSQL in this page. Then you rename a column while old and new code are both running, which is where most schema changes go wrong.

## sql | split | Store each fact once
see: normalization

`wide_orders` repeats Ana's email on three rows. Create four tables and fill them from it:

- `buyers (id, name, email)`: one row per customer. `email` is unique.
- `prints (id, name, price)`: one row per product, with its current price. `name` is unique.
- `print_orders (id, buyer_id)`: one row per order. Keep the order numbers, such as 1001, as the `id`.
- `print_lines (order_id, print_id, qty, paid)`: one row per product in an order. `paid` is what the customer paid for one piece. The key is the pair of IDs.

`id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY` numbers the buyers and prints for you.

```sql before
CREATE TABLE wide_orders (order_id bigint, customer text, email text, product text, price numeric, qty int);
INSERT INTO wide_orders VALUES
  (1001, 'Ana', 'ana@example.com', 'A4 print', 12, 2), (1001, 'Ana', 'ana@example.com', 'Frame', 30, 1),
  (1002, 'Ana', 'ana@example.com', 'A4 print', 12, 1), (1003, 'Ben', 'ben@example.com', 'Frame', 30, 2);
```

```sql starter
CREATE TABLE buyers (
  id    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name  TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE
);
INSERT INTO buyers (name, email)
SELECT DISTINCT customer, email FROM wide_orders;

-- prints, print_orders and print_lines are up to you
```

```sql solution
CREATE TABLE buyers (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE);
INSERT INTO buyers (name, email) SELECT DISTINCT customer, email FROM wide_orders;

CREATE TABLE prints (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name TEXT NOT NULL UNIQUE, price NUMERIC NOT NULL);
INSERT INTO prints (name, price) SELECT DISTINCT product, price FROM wide_orders;

CREATE TABLE print_orders (id BIGINT PRIMARY KEY, buyer_id BIGINT NOT NULL REFERENCES buyers (id));
INSERT INTO print_orders SELECT DISTINCT w.order_id, b.id FROM wide_orders w JOIN buyers b ON b.email = w.email;

CREATE TABLE print_lines (
  order_id BIGINT NOT NULL REFERENCES print_orders (id),
  print_id BIGINT NOT NULL REFERENCES prints (id),
  qty INT NOT NULL CHECK (qty > 0),
  paid NUMERIC NOT NULL,
  PRIMARY KEY (order_id, print_id));
INSERT INTO print_lines SELECT w.order_id, p.id, w.qty, w.price FROM wide_orders w JOIN prints p ON p.name = w.product;
```

```sql variant
INSERT INTO wide_orders VALUES (1004, 'Ana', 'ana.k@example.com', 'Poster', 20, 1), (1004, 'Ana', 'ana.k@example.com', 'Frame', 30, 3);
```

```sql verify
-- Each customer, product and order is stored once
SELECT (SELECT count(*) FROM buyers), (SELECT count(*) FROM prints), (SELECT count(*) FROM print_orders), (SELECT count(*) FROM print_lines);
-- The names and prices are in the right rows
SELECT name, price::numeric(12,2) FROM prints UNION ALL SELECT name || ' ' || email, NULL FROM buyers ORDER BY 1;
-- Joined back together, nothing is lost
SELECT o.id, b.email, p.name, l.qty, l.paid::numeric(12,2) FROM print_lines l JOIN print_orders o ON o.id = l.order_id JOIN buyers b ON b.id = o.buyer_id JOIN prints p ON p.id = l.print_id ORDER BY 1, 3;
-- A new price does not change what was paid
WITH raised AS (UPDATE prints SET price = 15 WHERE name = 'A4 print' RETURNING id) SELECT sum(l.qty * l.paid)::numeric(12,2) FROM print_lines l JOIN prints p ON p.id = l.print_id WHERE p.name = 'A4 print';
-- The same product twice in one order is refused
INSERT INTO print_lines (order_id, print_id, qty, paid) SELECT order_id, print_id, 1, 12 FROM print_lines LIMIT 1;
-- An order of a customer who does not exist is refused
INSERT INTO print_orders (id, buyer_id) VALUES (2000, 999);
-- A second customer with the same email is refused
INSERT INTO buyers (name, email) VALUES ('Ana again', 'ana@example.com');
-- A second product with the same name is refused
INSERT INTO prints (name, price) VALUES ('Frame', 31);
```

```sql wrong | Leaves out the foreign key from orders to customers
CREATE TABLE buyers (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE);
INSERT INTO buyers (name, email) SELECT DISTINCT customer, email FROM wide_orders;
CREATE TABLE prints (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name TEXT NOT NULL UNIQUE, price NUMERIC NOT NULL);
INSERT INTO prints (name, price) SELECT DISTINCT product, price FROM wide_orders;
CREATE TABLE print_orders (id BIGINT PRIMARY KEY, buyer_id BIGINT NOT NULL);
INSERT INTO print_orders SELECT DISTINCT w.order_id, b.id FROM wide_orders w JOIN buyers b ON b.email = w.email;
CREATE TABLE print_lines (order_id BIGINT, print_id BIGINT, qty INT, paid NUMERIC, PRIMARY KEY (order_id, print_id));
INSERT INTO print_lines SELECT w.order_id, p.id, w.qty, w.price FROM wide_orders w JOIN prints p ON p.name = w.product;
```

```sql wrong | Matches customers by name, which mixes up two people called Ana
CREATE TABLE buyers (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE);
INSERT INTO buyers (name, email) SELECT customer, min(email) FROM wide_orders GROUP BY customer;
CREATE TABLE prints (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name TEXT NOT NULL UNIQUE, price NUMERIC NOT NULL);
INSERT INTO prints (name, price) SELECT DISTINCT product, price FROM wide_orders;
CREATE TABLE print_orders (id BIGINT PRIMARY KEY, buyer_id BIGINT NOT NULL REFERENCES buyers (id));
INSERT INTO print_orders SELECT DISTINCT w.order_id, b.id FROM wide_orders w JOIN buyers b ON b.name = w.customer;
CREATE TABLE print_lines (order_id BIGINT, print_id BIGINT, qty INT, paid NUMERIC, PRIMARY KEY (order_id, print_id));
INSERT INTO print_lines SELECT w.order_id, p.id, w.qty, w.price FROM wide_orders w JOIN prints p ON p.name = w.product;
```

```sql wrong | Leaves out the unique email and the unique product name
CREATE TABLE buyers (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL);
CREATE TABLE prints (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name TEXT NOT NULL, price NUMERIC NOT NULL);
CREATE TABLE print_orders (id BIGINT PRIMARY KEY, buyer_id BIGINT NOT NULL REFERENCES buyers);
CREATE TABLE print_lines (order_id BIGINT REFERENCES print_orders, print_id BIGINT REFERENCES prints, qty INT NOT NULL, paid NUMERIC NOT NULL, PRIMARY KEY (order_id, print_id));
INSERT INTO buyers (name, email) SELECT DISTINCT customer, email FROM wide_orders;
INSERT INTO prints (name, price) SELECT DISTINCT product, price FROM wide_orders;
INSERT INTO print_orders SELECT DISTINCT w.order_id, b.id FROM wide_orders w JOIN buyers b USING (email);
INSERT INTO print_lines SELECT w.order_id, p.id, w.qty, w.price FROM wide_orders w JOIN prints p ON p.name = w.product;
```

hint: Fill the tables in the order of their references: buyers and prints first, then orders, then lines.
hint: `INSERT INTO … SELECT DISTINCT …` copies each customer once. To find the new ID of a customer, join on the email.
why: `price` and `paid` start out equal and are two facts: what a print costs today, and what this customer was charged. If the line only pointed at the product, next month's price change would rewrite every old invoice.

## sql | one-target | A comment belongs to one thing
see: patterns

Comments can now be on a photo **or** on a video. Create the table `comments_v2` with the columns `id` (primary key), `photo_id` (refers to `photo_items`), `video_id` (refers to `video_items`) and `body` (never null). Make the database refuse a comment with no target and a comment with two.

```sql before
CREATE TABLE photo_items (id bigint PRIMARY KEY);
CREATE TABLE video_items (id bigint PRIMARY KEY);
INSERT INTO photo_items VALUES (871), (872);
INSERT INTO video_items VALUES (31);
```

```sql starter
CREATE TABLE comments_v2 (
  id          BIGINT PRIMARY KEY,
  target_type TEXT NOT NULL,   -- 'photo' or 'video'
  target_id   BIGINT NOT NULL, -- no foreign key is possible here
  body        TEXT NOT NULL
);
```

```sql solution
CREATE TABLE comments_v2 (
  id       BIGINT PRIMARY KEY,
  photo_id BIGINT REFERENCES photo_items (id),
  video_id BIGINT REFERENCES video_items (id),
  body     TEXT NOT NULL,
  CHECK (num_nonnulls(photo_id, video_id) = 1)
);
```

```sql verify
-- A comment on a photo is accepted
INSERT INTO comments_v2 (id, photo_id, body) VALUES (1, 871, 'Great shot') RETURNING id;
-- A comment on a video is accepted
INSERT INTO comments_v2 (id, video_id, body) VALUES (2, 31, 'Nice clip') RETURNING id;
-- A comment on nothing is refused
INSERT INTO comments_v2 (id, body) VALUES (3, 'Where am I?') RETURNING id;
-- A comment on a photo and a video at once is refused
INSERT INTO comments_v2 (id, photo_id, video_id, body) VALUES (4, 871, 31, 'Both') RETURNING id;
-- A comment on a photo that does not exist is refused
INSERT INTO comments_v2 (id, photo_id, body) VALUES (5, 999, 'Lost') RETURNING id;
-- A comment on a video that does not exist is refused
INSERT INTO comments_v2 (id, video_id, body) VALUES (6, 999, 'Lost') RETURNING id;
-- A comment without a body is refused
INSERT INTO comments_v2 (id, photo_id) VALUES (7, 872) RETURNING id;
-- An id can be used once
INSERT INTO comments_v2 (id, photo_id, body) VALUES (1, 872, 'Second number 1') RETURNING id;
```

```sql wrong | Asks for at least one target and forgets that two are possible
CREATE TABLE comments_v2 (
  id       BIGINT PRIMARY KEY,
  photo_id BIGINT REFERENCES photo_items (id),
  video_id BIGINT REFERENCES video_items (id),
  body     TEXT NOT NULL,
  CHECK (photo_id IS NOT NULL OR video_id IS NOT NULL)
);
```

```sql wrong | Forgets the reference to the videos
CREATE TABLE comments_v2 (id BIGINT PRIMARY KEY, photo_id BIGINT REFERENCES photo_items, video_id BIGINT, body TEXT NOT NULL, CHECK (num_nonnulls(photo_id, video_id) = 1));
```

```sql wrong | Allows a comment without a body
CREATE TABLE comments_v2 (id BIGINT PRIMARY KEY, photo_id BIGINT REFERENCES photo_items, video_id BIGINT REFERENCES video_items, body TEXT, CHECK (num_nonnulls(photo_id, video_id) = 1));
```

```sql wrong | Forgets the primary key
CREATE TABLE comments_v2 (id BIGINT, photo_id BIGINT REFERENCES photo_items, video_id BIGINT REFERENCES video_items, body TEXT NOT NULL, CHECK (num_nonnulls(photo_id, video_id) = 1));
```

hint: Two nullable columns, each with its own `REFERENCES`, and one `CHECK` over both.
hint: `num_nonnulls(a, b)` counts the values that are not null. `(a IS NULL) <> (b IS NULL)` says the same thing.
why: With `target_type` and `target_id`, deleting a photo leaves its comments pointing at nothing, and no error tells you. The two columns look clumsier and cannot drift.

## sql | repair | Bring drifted counters back
see: denormalization

`gallery.like_count` is a copy. The truth is the table `gallery_likes`. Some counters have drifted. Write the repair job: one `UPDATE` that makes every counter right and changes **only** the rows that are wrong. End it with `RETURNING id, like_count`, so that the job can report what it fixed.

```sql before
CREATE TABLE gallery (id bigint PRIMARY KEY, caption text, like_count int NOT NULL DEFAULT 0);
CREATE TABLE gallery_likes (user_id bigint, photo_id bigint REFERENCES gallery (id), PRIMARY KEY (user_id, photo_id));
INSERT INTO gallery VALUES (871, 'Sunset', 4), (872, 'Harbor', 2), (873, 'Rain', 5), (874, 'Ferry', 0);
INSERT INTO gallery_likes VALUES (42, 871), (57, 871), (63, 871), (42, 872), (57, 872);
```

```sql starter
UPDATE gallery
SET like_count = (SELECT count(*) FROM gallery_likes)
RETURNING id, like_count;
```

```sql solution
UPDATE gallery AS g
SET like_count = t.likes
FROM (
  SELECT p.id, count(l.user_id) AS likes
  FROM gallery p LEFT JOIN gallery_likes l ON l.photo_id = p.id
  GROUP BY p.id
) AS t
WHERE t.id = g.id AND g.like_count <> t.likes
RETURNING g.id, g.like_count;
```

```sql variant
INSERT INTO gallery VALUES (880, 'Market', 1), (881, 'Bridge', 7);
INSERT INTO gallery_likes VALUES (42, 880), (42, 881);
```

```sql wrong | Counts with an inner join, so a photo without likes keeps its wrong number
UPDATE gallery AS g
SET like_count = t.likes
FROM (SELECT photo_id, count(*) AS likes FROM gallery_likes GROUP BY photo_id) AS t
WHERE t.photo_id = g.id AND g.like_count <> t.likes
RETURNING g.id, g.like_count;
```

```sql wrong | Rewrites every row, also the ones that were right
UPDATE gallery AS g
SET like_count = (SELECT count(*) FROM gallery_likes l WHERE l.photo_id = g.id)
RETURNING g.id, g.like_count;
```

hint: Photo 873 has no likes at all and a counter of 5. Which kind of count gives 0 for it?
hint: A subquery in both `SET` and `WHERE` works too: `(SELECT count(*) FROM gallery_likes l WHERE l.photo_id = g.id)`.
why: Rows that did not change still cost a new version, a log record and work on every replica if you write them. On ten million photos with a hundred wrong counters, the `WHERE` is the difference between a quiet job and an incident. The number of repaired rows is worth an alert: it tells you how fast the copy drifts.

## code | rename | Rename a column under live traffic
see: migrations

Rename `name` to `display_name` in `users`. You write the `plan`: a list of steps that run one after the other.

- `{ add: 'display_name' }` and `{ drop: 'name' }` change the table.
- `{ backfill: (row) => ({ … }) }` runs over all existing rows and merges what you return into each.
- `{ deploy: { write, read } }` puts a new version of the app live. `write(name)` returns the columns it saves, and `read(row)` returns the name it shows.

During a deployment the previous and the new version both serve users, and each reads what the other wrote. The checks try all four combinations after every step. Nobody may see an old name, and no code may touch a column that does not exist. At the end the column `name` is gone.

```ts setup
type Row = Record<string, string | null>;
interface App { write: (name: string) => Row; read: (row: Row) => unknown }
type Step = { add: string } | { drop: string } | { backfill: (row: Row) => Row } | { deploy: App };
const FIRST: App = { write: (n) => ({ name: n }), read: (r) => r.name };

function execute(plan: Step[]) {
  const columns = new Set(['name']);
  const rows: Row[] = Array.from({ length: 6 }, (_, i) => ({ name: `user ${i}` }));
  const names = rows.map((_, i) => `user ${i}`);
  let live: App[] = [FIRST];
  let counter = 0;
  const version = (app: App) => (live.length > 1 && app === live[0] ? 'previous' : 'current');
  const strict = (row: Row) => new Proxy(row, { get: (r, c) => { if (typeof c === 'string' && !columns.has(c)) throw new Error(`reads the column "${c}", which does not exist`); return r[c as string]; } });
  const save = (i: number, values: Row) => {
    for (const c of Object.keys(values)) if (!columns.has(c)) throw new Error(`writes the column "${c}", which does not exist`);
    rows[i] = { ...(rows[i] ?? Object.fromEntries([...columns].map((c) => [c, null]))), ...values };
  };
  const traffic = (when: string) => {
    for (const app of live) rows.forEach((row, i) => { const got = app.read(strict(row)); if (got !== names[i]) throw new Error(`${when}: a user called "${names[i]}" is shown as ${JSON.stringify(got)}`); });
    live.forEach((writer, w) => {
      const i = w % 2 ? rows.length : counter % 3; // change an old user, or add a new one
      names[i] = `name ${(counter += 1)}`;
      save(i, writer.write(names[i]));
      for (const reader of live) { const got = reader.read(strict(rows[i])); if (got !== names[i]) throw new Error(`${when}: the ${version(writer)} version saved "${names[i]}", and the ${version(reader)} version shows ${JSON.stringify(got)}`); }
    });
  };
  plan.forEach((step, n) => {
    const at = `step ${n + 1} (${Object.keys(step)[0]})`;
    try {
      if ('add' in step) { columns.add(step.add); for (const r of rows) r[step.add] ??= null; }
      else if ('drop' in step) { columns.delete(step.drop); for (const r of rows) delete r[step.drop]; }
      else if ('backfill' in step) rows.forEach((r, i) => save(i, step.backfill(strict({ ...r }))));
      else live = [live[live.length - 1], step.deploy];
      traffic(at);
      live = [live[live.length - 1]]; // the previous version is shut down
      traffic(`${at}, after the rollout`);
    } catch (e) { throw new Error((e as Error).message.startsWith('step') ? (e as Error).message : `${at}: the app ${(e as Error).message}`); }
  });
  return { columns: [...columns], rows, names };
}
```

```ts starter
const plan: Step[] = [
  { add: 'display_name' },
  { backfill: (row) => ({ display_name: row.name }) },
  { deploy: { write: (name) => ({ display_name: name }), read: (row) => row.display_name } },
  { drop: 'name' },
];
```

```ts tests
test('no user ever sees a wrong name, and no version touches a missing column', () => {
  execute(plan);
});
test('at the end only display_name is left', () => {
  assert.deepEqual(execute(plan).columns, ['display_name']);
});
test('at the end every user has the latest name in the new column', () => {
  const { rows, names } = execute(plan);
  assert.deepEqual(rows.map((r) => r.display_name), names);
});
```

```ts solution
const both = (name: string): Row => ({ name, display_name: name });
const plan: Step[] = [
  { add: 'display_name' },
  { deploy: { write: both, read: (row) => row.name } },
  { backfill: (row) => ({ display_name: row.name }) },
  { deploy: { write: both, read: (row) => row.display_name } },
  { deploy: { write: (name) => ({ display_name: name }), read: (row) => row.display_name } },
  { drop: 'name' },
];
```

```ts wrong | Backfills before the app writes both columns, so later changes are missed
const both = (name: string): Row => ({ name, display_name: name });
const plan: Step[] = [
  { add: 'display_name' },
  { backfill: (row) => ({ display_name: row.name }) },
  { deploy: { write: both, read: (row) => row.name } },
  { deploy: { write: both, read: (row) => row.display_name } },
  { deploy: { write: (name) => ({ display_name: name }), read: (row) => row.display_name } },
  { drop: 'name' },
];
```

```ts wrong | Drops the old column while the running app still writes it
const both = (name: string): Row => ({ name, display_name: name });
const plan: Step[] = [
  { add: 'display_name' },
  { deploy: { write: both, read: (row) => row.name } },
  { backfill: (row) => ({ display_name: row.name }) },
  { deploy: { write: both, read: (row) => row.display_name } },
  { drop: 'name' },
];
```

hint: Every deployment changes one thing only: first write both, then read the new column, then stop writing the old one.
hint: The version before a deployment still reads the old column. So the new version has to keep writing it for one more release.
hint: The backfill can only finish the job if, from that moment on, every write already fills the new column.
why: Three deployments and three changes to the table for one rename. The reward is that after each step you can roll the app back one version and nothing breaks. If a rename is not worth that much work, that is a good reason not to rename.

## number | queue | How long is the line behind a migration?
see: locks

A report on the photos table will run for another 10 minutes. You start an `ALTER TABLE photos …` that needs an exclusive lock for one millisecond. The app sends 200 queries per second to this table.

field: Queries waiting when the report ends, with no lock timeout || 120000 || 1% || queries
field: Queries waiting at most, with `lock_timeout = '3s'` || 600 || 1% || queries
field: Time until the waiting queries use up a pool of 100 connections || 0.5 || 1% || seconds

hint: The `ALTER TABLE` waits for the report, and every later query waits for the `ALTER TABLE`.
hint: With the timeout, the migration gives up after 3 seconds and the line behind it clears.
why: The pool is empty after half a second, so pages that never touch the photos table fail too. A migration that gives up and tries again a minute later does its millisecond of work without anyone noticing.
