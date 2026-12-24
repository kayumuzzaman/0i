---
title: Tune, filter and merge a help search
minutes: 35
goal: Pick an index setting from measured recall, make a filtered search return what it should, merge two rankings without leaking private text, and size the index.
---
The photo app's help assistant is only as good as the passages it is given. You will work on the search itself: how hard the vector index should try, what happens when a user may see only part of the collection, and how the keyword and vector lists become one.

## code | probes | Choose the number of clusters from a measurement
see: tradeoff

An IVF index over 2,000 vectors is given. `ivf(query, probes)` returns the ids of the 10 best vectors found in the `probes` nearest clusters, and `exact(query)` returns the true 10.

Write two functions. `recallAt10(queries, probes)` is the share of the true neighbors that the index found, averaged over the queries. `fewestProbes(queries, target)` is the smallest number of probes, from 1 to `CLUSTERS`, whose recall is at least `target`.

```ts setup
const CLUSTERS = 40;
type Vec = number[];
let state = 12345;
const rand = () => (state = (state * 48271) % 2147483647) / 2147483647;
const cloud = Array.from({ length: 50 }, () => Array.from({ length: 6 }, () => rand() * 4));
const point = (): Vec => { const c = cloud[Math.floor(rand() * cloud.length)]; return c.map((x) => x + (rand() - 0.5) * 2); };
const data = Array.from({ length: 2000 }, point);
const QUERIES = Array.from({ length: 60 }, point);
const dist = (a: Vec, b: Vec) => a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);
const centers = data.slice(0, CLUSTERS);
const lists: number[][] = centers.map(() => []);
data.forEach((v, id) => {
  let best = 0;
  centers.forEach((c, i) => { if (dist(v, c) < dist(v, centers[best])) best = i; });
  lists[best].push(id);
});
const top10 = (query: Vec, ids: number[]) => [...ids].sort((a, b) => dist(query, data[a]) - dist(query, data[b])).slice(0, 10);
function exact(query: Vec): number[] { return top10(query, data.map((_, id) => id)); }
function ivf(query: Vec, probes: number): number[] {
  const near = centers.map((c, i) => ({ i, d: dist(query, c) })).sort((a, b) => a.d - b.d).slice(0, probes);
  return top10(query, near.flatMap((n) => lists[n.i]));
}
```

```ts starter
function recallAt10(queries: number[][], probes: number): number {
  return 1;
}

function fewestProbes(queries: number[][], target: number): number {
  return 1;
}
```

```ts tests
const truthShare = (probes: number) => {
  let found = 0;
  for (const q of QUERIES) { const want = new Set(exact(q)); found += ivf(q, probes).filter((id) => want.has(id)).length; }
  return found / (QUERIES.length * 10);
};
test('recall is measured against exact search', () => {
  assert.close(recallAt10(QUERIES, 1), truthShare(1), 1e-9, 'recall with 1 probe');
  assert.close(recallAt10(QUERIES, 5), truthShare(5), 1e-9, 'recall with 5 probes');
});
test('searching every cluster finds everything', () => {
  assert.close(recallAt10(QUERIES, CLUSTERS), 1, 1e-9);
});
test('the chosen setting meets the target and one probe fewer does not', () => {
  for (const target of [0.8, 0.95, 0.99]) {
    const p = fewestProbes(QUERIES, target);
    assert.ok(truthShare(p) >= target, `${p} probes miss the target ${target}`);
    assert.ok(p === 1 || truthShare(p - 1) < target, `${p - 1} probes already reach ${target}, so ${p} wastes work`);
  }
});
```

```ts solution
function recallAt10(queries: number[][], probes: number): number {
  let found = 0;
  for (const q of queries) {
    const want = new Set(exact(q));
    found += ivf(q, probes).filter((id) => want.has(id)).length;
  }
  return found / (queries.length * 10);
}

function fewestProbes(queries: number[][], target: number): number {
  for (let probes = 1; probes < CLUSTERS; probes += 1) {
    if (recallAt10(queries, probes) >= target) return probes;
  }
  return CLUSTERS;
}
```

```ts wrong | Judges the setting on the first query alone
function recallAt10(queries: number[][], probes: number): number {
  const want = new Set(exact(queries[0]));
  return ivf(queries[0], probes).filter((id) => want.has(id)).length / 10;
}
function fewestProbes(queries: number[][], target: number): number {
  for (let p = 1; p < CLUSTERS; p += 1) if (recallAt10(queries, p) >= target) return p;
  return CLUSTERS;
}
```

hint: Turn the true ids into a `Set`, then count how many of the found ids are in it.
hint: Try 1 probe, then 2, and stop at the first one that reaches the target.
why: The right setting depends on your data and your target, so it comes from a curve like this one, measured on real queries against exact search. A default copied from somewhere else can be far too low without any error to tell you.

## code | filtered | Return ten results to every user
see: filters

The help desk search has a planted bug: it asks the index for the 10 best rows and then drops the rows the user does not own. Small users get almost nothing.

Fix `searchFor`. It returns up to `k` of the owner's row ids, best first.

- If the owner has at most 1,000 rows, score those rows yourself with `db.score` and return the exact best `k`.
- Otherwise do not scan them. Ask `db.search(n)` for the best `n` rows overall, and ask for more until `k` of them belong to the owner.

```ts setup
class Db {
  scored = 0;
  private readonly scores: number[];
  private readonly order: number[];
  constructor() {
    let s = 7;
    this.scores = Array.from({ length: 20000 }, () => (s = (s * 48271) % 2147483647) / 2147483647);
    this.order = this.scores.map((_, id) => id).sort((a, b) => this.scores[b] - this.scores[a]);
  }
  ownerOf(id: number): string { return id % 100 === 0 ? 'ana' : id < 4 ? 'new' : id % 10 < 6 ? 'bigco' : 'other'; }
  rowsOf(owner: string): number[] { return this.order.map((_, id) => id).filter((id) => this.ownerOf(id) === owner); }
  score(id: number): number { this.scored += 1; return this.scores[id]; }
  /** The index: the best n rows overall, best first. Its own work is not counted here. */
  search(n: number): number[] { return this.order.slice(0, n); }
}
```

```ts starter
function searchFor(db: Db, owner: string, k: number): number[] {
  return db.search(k).filter((id) => db.ownerOf(id) === owner);
}
```

```ts tests
const best = (db: Db, owner: string, k: number) => db.rowsOf(owner).map((id) => ({ id, s: db.score(id) })).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.id);
test('a user with 200 rows gets their true ten best', () => {
  const db = new Db();
  const want = best(new Db(), 'ana', 10);
  assert.deepEqual(searchFor(db, 'ana', 10), want);
});
test('the small user costs no more than one score per row they own', () => {
  const db = new Db();
  searchFor(db, 'ana', 10);
  assert.ok(db.scored <= 200, `scored ${db.scored} rows for a user who owns 200`);
});
test('a user with three rows gets three results', () => {
  assert.equal(searchFor(new Db(), 'new', 10).length, 3);
});
test('a very large user gets ten results without a scan of all their rows', () => {
  const db = new Db();
  const found = searchFor(db, 'bigco', 10);
  assert.ok(db.scored <= 1000, `scored ${db.scored} rows: a broad filter should use the index`);
  assert.deepEqual(found, best(new Db(), 'bigco', 10));
});
test('it keeps asking until it has enough, however rare the rows are among all of them', () => {
  class Sparse extends Db {
    ownerOf(id: number): string { return id % 15 === 0 ? 'mid' : 'bigco'; }
  }
  const found = searchFor(new Sparse(), 'mid', 20);
  assert.deepEqual(found, best(new Sparse(), 'mid', 20));
});
```

```ts solution
function searchFor(db: Db, owner: string, k: number): number[] {
  const rows = db.rowsOf(owner);
  if (rows.length <= 1000) {
    return rows.map((id) => ({ id, s: db.score(id) })).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.id);
  }
  let n = k;
  for (;;) {
    const mine = db.search(n).filter((id) => db.ownerOf(id) === owner);
    if (mine.length >= k) return mine.slice(0, k);
    n *= 2;
  }
}
```

```ts wrong | Over-fetches a fixed 200 and hopes it is enough
function searchFor(db: Db, owner: string, k: number): number[] {
  return db.search(200).filter((id) => db.ownerOf(id) === owner).slice(0, k);
}
```

```ts wrong | Scans every matching row, however many there are
function searchFor(db: Db, owner: string, k: number): number[] {
  return db.rowsOf(owner).map((id) => ({ id, s: db.score(id) })).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.id);
}
```

```ts wrong | Over-fetches ten times k once and never asks again
function searchFor(db: Db, owner: string, k: number): number[] {
  const rows = db.rowsOf(owner);
  if (rows.length <= 1000) return rows.map((id) => ({ id, s: db.score(id) })).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.id);
  return db.search(k * 10).filter((id) => db.ownerOf(id) === owner).slice(0, k);
}
```

hint: `db.rowsOf(owner).length` tells you which of the two paths to take.
hint: For the broad path, start with `n = k` and double it until the filtered list is long enough.
why: An index finds neighbors among everyone's rows, so a narrow filter applied afterwards leaves little. Scanning a few hundred rows is cheap and exact. A broad filter is the opposite case, and there the search has to keep going until enough rows pass.

## code | fuse | Merge two rankings without leaking
see: two-stage

Keyword search and vector search each return a list of hits, best first. Their scores are on different scales.

Write `retrieve(byMeaning, byWords, canSee, k)`. Remove the chunks the asker may not see, keep the best 20 of what is left in each list, merge them by reciprocal rank fusion (each list adds `1 / (60 + rank)`, the first rank being 1), and return the `k` best ids.

```ts setup
interface Hit { id: string; score: number }
```

```ts starter
function retrieve(byMeaning: Hit[], byWords: Hit[], canSee: (id: string) => boolean, k: number): string[] {
  const total = new Map<string, number>();
  for (const hit of [...byMeaning.slice(0, 20), ...byWords.slice(0, 20)]) total.set(hit.id, (total.get(hit.id) ?? 0) + hit.score);
  return [...total].sort((a, b) => b[1] - a[1]).map(([id]) => id).slice(0, k).filter(canSee);
}
```

```ts tests
const hits = (ids: string[], top: number): Hit[] => ids.map((id, i) => ({ id, score: top - i * (top / 100) }));
const all = () => true;
test('a chunk that is second on both lists beats one that is first on only one', () => {
  assert.equal(retrieve(hits(['p', 'q'], 1), hits(['r', 'q'], 20), all, 3)[0], 'q');
});
test('only positions count, not the size of the scores', () => {
  const meaning = hits(['a', 'b', 'c', 'd'], 1);
  const words = hits(['c', 'a', 'e'], 10);
  const small = retrieve(meaning, words, all, 5);
  const large = retrieve(meaning, words.map((h) => ({ id: h.id, score: h.score * 1000 })), all, 5);
  assert.deepEqual(large, small);
  assert.equal(small[0], 'a', 'a is 1st and 2nd, which beats c at 3rd and 1st');
});
test('a chunk the asker may not see is never returned', () => {
  const found = retrieve(hits(['staff-1', 'a'], 1), hits(['staff-1', 'b'], 20), (id) => !id.startsWith('staff'), 3);
  assert.ok(!found.includes('staff-1'));
});
test('hidden chunks do not push a visible one out of the best 20', () => {
  const ids = [...Array.from({ length: 25 }, (_, i) => `staff-${i}`), 'public'];
  assert.deepEqual(retrieve(hits(ids, 1), hits(ids, 20), (id) => !id.startsWith('staff'), 3), ['public']);
});
```

```ts solution
function retrieve(byMeaning: Hit[], byWords: Hit[], canSee: (id: string) => boolean, k: number): string[] {
  const total = new Map<string, number>();
  for (const list of [byMeaning, byWords]) {
    list.filter((h) => canSee(h.id)).slice(0, 20).forEach((h, i) => total.set(h.id, (total.get(h.id) ?? 0) + 1 / (61 + i)));
  }
  return [...total].sort((a, b) => b[1] - a[1]).map(([id]) => id).slice(0, k);
}
```

```ts wrong | Filters after taking the best 20
function retrieve(byMeaning: Hit[], byWords: Hit[], canSee: (id: string) => boolean, k: number): string[] {
  const total = new Map<string, number>();
  for (const list of [byMeaning, byWords]) list.slice(0, 20).forEach((h, i) => total.set(h.id, (total.get(h.id) ?? 0) + 1 / (61 + i)));
  return [...total].sort((a, b) => b[1] - a[1]).map(([id]) => id).filter(canSee).slice(0, k);
}
```

```ts wrong | Adds the raw scores, so the keyword scale decides
function retrieve(byMeaning: Hit[], byWords: Hit[], canSee: (id: string) => boolean, k: number): string[] {
  const total = new Map<string, number>();
  for (const list of [byMeaning, byWords]) for (const h of list.filter((x) => canSee(x.id)).slice(0, 20)) total.set(h.id, (total.get(h.id) ?? 0) + h.score);
  return [...total].sort((a, b) => b[1] - a[1]).map(([id]) => id).slice(0, k);
}
```

hint: Filter first, then `slice(0, 20)`, then use the index in the sliced list as the rank.
hint: The first item has rank 1, so it adds `1 / 61`.
why: Ranks need no common scale, which is why fusion works between two kinds of score. Filtering before ranking keeps private text out of the prompt and also keeps it from crowding out the passages the asker may read.

## number | memory | Size the index before you build it
see: compression

A larger help center product will hold 40 million chunks, embedded as 768 numbers each. The HNSW graph has up to 32 links per vector on its bottom layer, 4 bytes per link; ignore the upper layers. A machine has 64 GB, and you fill at most three quarters of it. Use 1 GB = 1,000,000,000 bytes.

field: Full vectors at 4 bytes per number || 122.88 || 1% || GB
field: Graph || 5.12 || 2% || GB
field: Machines with full vectors in memory || 3 || 0 || machines
field: Machines with 1 byte per number in memory || 1 || 0 || machines

hint: Vectors take vectors × numbers × bytes.
hint: Each machine offers 48 GB. Round the number of machines up.
why: Vectors dominate the graph many times over, so compressing them is what changes the number of machines. The full vectors stay on disk to re-score the best few candidates.
