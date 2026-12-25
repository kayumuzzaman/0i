---
title: Read fewer pages
minutes: 45
goal: Walk a B-tree page by page, design two indexes that serve four queries, remove an N+1 loop and fetch the next page of a list without counting from the start.
---
Slow queries nearly always read far more than they return. In this lab every read is counted. You will answer the same questions with a handful of pages where a careless version reads thousands.

## code | btree | Walk the tree
see: btree

Write `range(read, root, low, high)`. It returns every key from `low` to `high`, both included, in order. `read(id)` fetches one page, and each call counts as a page read.

- An inner page has `keys` and `children`. With keys `[40, 80]` the first child holds keys **below 40**, the second holds 40 to 79, and the third holds 80 and above.
- A leaf page has `keys` and `next`, the ID of the leaf to its right, or `null`.

Go down once, then walk along the leaves, and stop as soon as a leaf has shown you a key above `high`.

```ts setup
type Page = { kind: 'inner'; keys: number[]; children: number[] } | { kind: 'leaf'; keys: number[]; next: number | null };

/** Packs sorted keys into leaves of `size`, then builds inner pages above them. */
function buildTree(sorted: number[], size: number) {
  const pages: Page[] = [];
  let level: { id: number; first: number }[] = [];
  for (let i = 0; i < sorted.length; i += size) {
    const keys = sorted.slice(i, i + size);
    pages.push({ kind: 'leaf', keys, next: i + size < sorted.length ? pages.length + 1 : null });
    level.push({ id: pages.length - 1, first: keys[0] });
  }
  let depth = 1;
  while (level.length > 1) {
    const above: { id: number; first: number }[] = [];
    for (let i = 0; i < level.length; i += size) {
      const group = level.slice(i, i + size);
      pages.push({ kind: 'inner', keys: group.slice(1).map((g) => g.first), children: group.map((g) => g.id) });
      above.push({ id: pages.length - 1, first: group[0].first });
    }
    level = above;
    depth += 1;
  }
  let reads = 0;
  return { root: level[0].id, depth, pages: pages.length, read: (id: number) => { reads += 1; return pages[id]; }, take: () => { const n = reads; reads = 0; return n; } };
}
```

```ts starter
function range(read: (id: number) => Page, root: number, low: number, high: number): number[] {
  let page = read(root);
  // 1. While this is an inner page, choose the child that can hold `low`.
  // 2. Then collect keys, leaf by leaf.
  return [];
}
```

```ts tests
const small = buildTree([5, 12, 27, 33, 40, 48, 59, 71, 80, 86, 92, 97], 4);
const evens = Array.from({ length: 200000 }, (_, i) => i * 2);
const big = buildTree(evens, 100);

test('key 59 from the figure is found', () => {
  assert.deepEqual(range(small.read, small.root, 59, 59), [59]);
});
test('a range can cross from one leaf to the next', () => {
  assert.deepEqual(range(small.read, small.root, 33, 80), [33, 40, 48, 59, 71, 80]);
  assert.deepEqual(range(small.read, small.root, 0, 200).length, 12, 'the whole tree, up to the last leaf');
});
test('a key that is not there gives an empty list', () => {
  assert.deepEqual(range(small.read, small.root, 60, 70), []);
});
test('a key equal to a separator is in the child on its right', () => {
  small.take();
  assert.deepEqual(range(small.read, small.root, 40, 45), [40]);
  assert.ok(small.take() <= 2, 'the root and one leaf are enough');
});
test('one key among 200,000 costs one page per level', () => {
  big.take();
  assert.deepEqual(range(big.read, big.root, 123456, 123456), [123456]);
  const reads = big.take();
  assert.ok(reads <= big.depth, `${reads} pages read; the tree has ${big.depth} levels, and a full scan reads 2,000 leaves`);
});
test('a range of 50 keys reads one or two leaves, not all that follow', () => {
  big.take();
  assert.equal(range(big.read, big.root, 100000, 100098).length, 50);
  assert.ok(big.take() <= big.depth + 1, 'stop when a key is above high');
});
```

```ts solution
function range(read: (id: number) => Page, root: number, low: number, high: number): number[] {
  let page = read(root);
  while (page.kind === 'inner') {
    const right = page.keys.findIndex((k) => low < k);
    page = read(page.children[right < 0 ? page.children.length - 1 : right]);
  }
  const found: number[] = [];
  while (true) {
    for (const key of page.keys) {
      if (key > high) return found;
      if (key >= low) found.push(key);
    }
    if (page.next === null) return found;
    const next = page.next;
    if (page.keys[page.keys.length - 1] === high) return found;
    const leaf = read(next);
    if (leaf.kind !== 'leaf') throw new Error('a leaf points to an inner page');
    page = leaf;
  }
}
```

```ts wrong | Goes left when the key equals a separator
function range(read: (id: number) => Page, root: number, low: number, high: number): number[] {
  let page = read(root);
  while (page.kind === 'inner') {
    const right = page.keys.findIndex((k) => low <= k);
    page = read(page.children[right < 0 ? page.children.length - 1 : right]);
  }
  const found: number[] = [];
  for (;;) {
    for (const key of page.keys) { if (key > high) return found; if (key >= low) found.push(key); }
    if (page.next === null) return found;
    page = read(page.next) as Extract<Page, { kind: 'leaf' }>;
  }
}
```

```ts wrong | Walks on to the last leaf instead of stopping
function range(read: (id: number) => Page, root: number, low: number, high: number): number[] {
  let page = read(root);
  while (page.kind === 'inner') {
    const right = page.keys.findIndex((k) => low < k);
    page = read(page.children[right < 0 ? page.children.length - 1 : right]);
  }
  const found: number[] = [];
  for (;;) {
    found.push(...page.keys.filter((k) => k >= low && k <= high));
    if (page.next === null) return found;
    page = read(page.next) as Extract<Page, { kind: 'leaf' }>;
  }
}
```

hint: In an inner page, find the first key that is greater than `low`. The child at that position is the one to read. If there is none, take the last child.
hint: The leaf you land on can start with keys below `low`. Skip them.
why: 200,000 keys, three pages. Multiply the table by a hundred and it is four. The range costs the same way down plus the leaves it touches, which is why a sorted structure answers `BETWEEN` and `ORDER BY` as well as `=`.

## code | design | Two indexes for four queries
see: composite

The photos table has 25,000 rows, and Ana (owner 42) has 2,000 of them. It takes many writes, so you may create **at most two indexes**. Fill in `indexes`: each one is a list of columns, in order.

The four queries are in `QUERIES`. The given `rowsRead` does what a planner does: it tries every index and the full scan, and reports the cheapest. It can use an index when conditions with `=` fill its first columns, then one range or the sort order.

```ts setup
interface Photo { id: number; owner_id: number; status: string; created_at: number }
type Column = keyof Photo;
interface Query { name: string; equal: Partial<Photo>; since?: number; sorted?: 'asc' | 'desc'; limit?: number; goal: number }

const random = seeded(42);
const PHOTOS: Photo[] = Array.from({ length: 25000 }, (_, i) => ({
  id: i, owner_id: i % 25 < 2 ? 42 : 100 + Math.floor(random() * 500), status: random() < 0.02 ? 'pending' : 'public', created_at: Math.floor(random() * 365000),
}));
const QUERIES: Query[] = [
  { name: "Ana's newest 20 photos", equal: { owner_id: 42 }, sorted: 'desc', limit: 20, goal: 20 },
  { name: "Ana's photos of the last 30 days", equal: { owner_id: 42 }, since: 335000, goal: 250 },
  { name: 'all photos of owner 107', equal: { owner_id: 107 }, goal: 100 },
  { name: 'the 50 photos that have waited longest for review', equal: { status: 'pending' }, sorted: 'asc', limit: 50, goal: 50 },
];
const matches = (p: Photo, q: Query) => (Object.keys(q.equal) as Column[]).every((c) => p[c] === q.equal[c]) && p.created_at >= (q.since ?? 0);

function rowsRead(indexes: Column[][], q: Query): number {
  let best = PHOTOS.length;
  for (const columns of indexes) {
    let used = 0;
    while (used < columns.length && columns[used] in q.equal) used += 1;
    const next = columns[used] as Column | undefined;
    let run = PHOTOS.filter((p) => columns.slice(0, used).every((c) => p[c] === q.equal[c]));
    if (next === 'created_at' && q.since !== undefined) run = run.filter((p) => p.created_at >= q.since!);
    if (q.sorted && q.limit && next === 'created_at') {
      run.sort((a, b) => (q.sorted === 'asc' ? 1 : -1) * (a.created_at - b.created_at));
      let found = 0;
      const stop = run.findIndex((p) => { if (matches(p, q)) found += 1; return found === q.limit; });
      best = Math.min(best, stop < 0 ? run.length : stop + 1);
    } else best = Math.min(best, run.length);
  }
  return best;
}
```

```ts starter
const indexes: Column[][] = [
  ['owner_id'],
  ['created_at'],
];

for (const q of QUERIES) console.log(`${rowsRead(indexes, q)} rows read for ${q.name}`);
```

```ts tests
test('there are at most two indexes', () => {
  assert.ok(indexes.length <= 2, `you made ${indexes.length}; every insert has to update all of them`);
});
for (const q of QUERIES) {
  test(q.name, () => {
    const read = rowsRead(indexes, q);
    assert.ok(read <= q.goal, `${read.toLocaleString('en-US')} rows read, and ${q.goal} are enough`);
  });
}
```

```ts solution
const indexes: Column[][] = [
  ['owner_id', 'created_at'],
  ['status', 'created_at'],
];
```

```ts wrong | Puts the time first, so each owner's photos are scattered
const indexes: Column[][] = [
  ['created_at', 'owner_id'],
  ['created_at', 'status'],
];
```

```ts wrong | One index per column of the WHERE clauses
const indexes: Column[][] = [
  ['owner_id'],
  ['status'],
];
```

hint: For each query, write down the columns compared with `=`, then the column used for a range or for sorting. That is the index it wants.
hint: Three of the four queries want the same index. The one on `owner_id` alone would be redundant beside it.
why: With `['owner_id']` alone the database reads all 2,000 of Ana's photos and sorts them to show 20. The second column removes both. Asking which two indexes serve all queries, instead of adding one for each, is what keeps inserts cheap.

## code | n-plus-one | Take the queries out of the loop
see: n-plus-one

`feed(db)` lists the newest 20 photos with their owner's name. It makes 21 round trips. Do it in **two**.

`db.users(ids)` answers `WHERE id = ANY(ids)`. Like the real thing, it returns each user once, in no useful order, and leaves out users that no longer exist. A photo whose owner is gone gets `owner: null`.

```ts setup
interface PhotoRow { id: number; caption: string; owner_id: number }
interface UserRow { id: number; username: string }
class Database {
  roundTrips = 0;
  constructor(private photoRows: PhotoRow[], private userRows: UserRow[]) {}
  async newestPhotos(limit: number): Promise<PhotoRow[]> { this.roundTrips += 1; return this.photoRows.slice(0, limit); }
  async user(id: number): Promise<UserRow | undefined> { this.roundTrips += 1; return this.userRows.find((u) => u.id === id); }
  async users(ids: number[]): Promise<UserRow[]> { this.roundTrips += 1; return this.userRows.filter((u) => ids.includes(u.id)); }
}
interface FeedItem { id: number; caption: string; owner: string | null }
```

```ts starter
async function feed(db: Database): Promise<FeedItem[]> {
  const items: FeedItem[] = [];
  for (const photo of await db.newestPhotos(20)) {
    const user = await db.user(photo.owner_id);
    items.push({ id: photo.id, caption: photo.caption, owner: user?.username ?? null });
  }
  return items;
}
```

```ts tests
const users: UserRow[] = [{ id: 57, username: 'ben' }, { id: 42, username: 'ana' }, { id: 63, username: 'chi' }];
const owners = [42, 57, 42, 99, 63, 42, 57];
const photos: PhotoRow[] = Array.from({ length: 40 }, (_, i) => ({ id: 900 - i, caption: `Photo ${i}`, owner_id: owners[i % owners.length] }));
const names: Record<number, string> = { 42: 'ana', 57: 'ben', 63: 'chi' };

test('every photo has its own owner, in the order of the list', async () => {
  const items = await feed(new Database(photos, users));
  assert.deepEqual(items, photos.slice(0, 20).map((p) => ({ id: p.id, caption: p.caption, owner: names[p.owner_id] ?? null })));
});
test('it takes two round trips for 20 photos', async () => {
  const db = new Database(photos, users);
  await feed(db);
  assert.ok(db.roundTrips <= 2, `${db.roundTrips} round trips, at about half a millisecond each inside a data center`);
});
test('an empty list is fine', async () => {
  assert.deepEqual(await feed(new Database([], users)), []);
});
```

```ts solution
async function feed(db: Database): Promise<FeedItem[]> {
  const photos = await db.newestPhotos(20);
  const users = await db.users([...new Set(photos.map((p) => p.owner_id))]);
  const byId = new Map(users.map((u) => [u.id, u.username]));
  return photos.map((p) => ({ id: p.id, caption: p.caption, owner: byId.get(p.owner_id) ?? null }));
}
```

```ts wrong | Pairs photos and users by position
async function feed(db: Database): Promise<FeedItem[]> {
  const photos = await db.newestPhotos(20);
  const users = await db.users(photos.map((p) => p.owner_id));
  return photos.map((p, i) => ({ id: p.id, caption: p.caption, owner: users[i]?.username ?? null }));
}
```

```ts wrong | Runs the same 20 queries at the same time
async function feed(db: Database): Promise<FeedItem[]> {
  const photos = await db.newestPhotos(20);
  return Promise.all(photos.map(async (p) => ({ id: p.id, caption: p.caption, owner: (await db.user(p.owner_id))?.username ?? null })));
}
```

hint: Collect the owner IDs first. A `Set` removes the duplicates.
hint: Put the users into a `Map` by ID, then look each photo's owner up in it.
why: Running the 20 queries in parallel hides the waiting and keeps the load: it borrows 20 connections from the pool for one page view. One batch with `ANY` is a single index lookup per user on one connection.

## sql | keyset | Fetch the next page of Ana's photos
see: pagination
ordered: yes

Ana (owner 42) scrolls through her photos, newest first. The last photo on the page she sees has `created_at = '2026-10-01 18:04:00+00'` and `id = 871`. Return the `id` and `caption` of the **next 4** photos.

Sort by `created_at` and then by `id`, both descending. A burst of photos can share one timestamp, and new photos may arrive while she scrolls.

```sql before
CREATE TABLE photos (id bigint PRIMARY KEY, owner_id bigint NOT NULL, caption text, created_at timestamptz NOT NULL);
CREATE INDEX photos_owner_created_idx ON photos (owner_id, created_at, id);
INSERT INTO photos VALUES
  (880, 42, 'Night market', '2026-10-03 20:00:00+00'), (875, 42, 'Ferry', '2026-10-02 09:30:00+00'),
  (873, 42, 'Burst 4', '2026-10-01 18:04:00+00'), (871, 42, 'Burst 3', '2026-10-01 18:04:00+00'),
  (869, 42, 'Burst 1', '2026-10-01 18:04:00+00'), (870, 42, 'Burst 2', '2026-10-01 18:04:00+00'),
  (872, 57, 'Not hers', '2026-10-01 12:00:00+00'), (890, 42, 'Old scan, uploaded late', '2026-09-20 08:00:00+00'),
  (860, 42, 'Harbor', '2026-09-18 17:20:00+00'), (851, 42, 'Rain', '2026-09-11 07:45:00+00');
```

```sql starter
SELECT id, caption
FROM photos
WHERE owner_id = 42
ORDER BY created_at DESC, id DESC
LIMIT 4 OFFSET 4;
```

```sql solution
SELECT id, caption
FROM photos
WHERE owner_id = 42
  AND (created_at, id) < ('2026-10-01 18:04:00+00', 871)
ORDER BY created_at DESC, id DESC
LIMIT 4;
```

```sql variant
INSERT INTO photos VALUES
  (901, 42, 'Just uploaded', '2026-10-05 10:00:00+00'), (902, 42, 'And another', '2026-10-05 10:01:00+00'), (868, 42, 'Burst 0', '2026-10-01 18:04:00+00');
```

```sql wrong | Compares only the time, so the rest of the burst is skipped
SELECT id, caption
FROM photos
WHERE owner_id = 42 AND created_at < '2026-10-01 18:04:00+00'
ORDER BY created_at DESC, id DESC
LIMIT 4;
```

```sql wrong | Asks for both values to be smaller, which loses photos with a higher id
SELECT id, caption
FROM photos
WHERE owner_id = 42 AND created_at <= '2026-10-01 18:04:00+00' AND id < 871
ORDER BY created_at DESC, id DESC
LIMIT 4;
```

```sql wrong | Sorts by time alone, so the burst comes in any order
SELECT id, caption FROM photos WHERE owner_id = 42 AND (created_at, id) < ('2026-10-01 18:04:00+00', 871) ORDER BY created_at DESC LIMIT 4;
```

hint: The page after a row holds the rows that come later in the sort order, so compare with that row and do not count.
hint: SQL compares pairs from left to right: `(a, b) < (x, y)` is true when `a < x`, or when `a = x` and `b < y`.
why: The starter gives the right rows only until someone uploads a photo. Then every row moves down by one and Ana sees one twice. Her place in the list is a pair of values, and the index on `(owner_id, created_at, id)` goes straight to it, on page 2 and on page 5,000.
