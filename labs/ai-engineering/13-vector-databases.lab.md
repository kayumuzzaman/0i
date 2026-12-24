---
title: Walk an HNSW graph and filter it safely
minutes: 45
goal: Write the search that a vector index runs, see what its beam width buys, and return the right rows when a permission filter throws most of them away.
viz: hnsw
---
A vector index answers "what is nearest?" without looking at everything. It does that by walking a graph, and the walk can be wrong. In this lab you write the walk, then the beam that repairs it, and then you deal with the two things that surprise people in production: a filter that eats the results, and two rankings that do not agree.

Try the figure below first. Step a query down the three layers, then raise `ef` and watch how many more points it looks at on the bottom layer.

## code | walk | Walk one layer
see: mental-model

On the upper layers, HNSW keeps one candidate. It looks at the neighbours of the point it stands on, moves to the neighbour that is **closest** to the query, and repeats. It stops when no neighbour is closer than where it stands.

Write `walk(links, start, distance)`. `links` gives the neighbours of each id, and `distance(id)` tells you how far that id is from the query. Return the path as a list of ids, from `start` to the point where the walk stops.

```ts setup
type Links = Record<string, string[]>;
const LAYER: Links = {
  'KES-DOC-001': ['KES-DOC-026', 'KES-DOC-013'],
  'KES-DOC-026': ['KES-DOC-001', 'KES-DOC-008'],
  'KES-DOC-013': ['KES-DOC-001', 'KES-DOC-008', 'KES-DOC-034'],
  'KES-DOC-008': ['KES-DOC-013', 'KES-DOC-026'],
  'KES-DOC-034': ['KES-DOC-013', 'KES-DOC-017'],
  'KES-DOC-017': ['KES-DOC-034'],
};
```

```ts starter
function walk(links: Links, start: string, distance: (id: string) => number): string[] {
  return [start];
}
```

```ts tests
const by = (table: Record<string, number>) => (id: string) => table[`KES-DOC-${id.slice(-3)}`];
const d = (a: number, b: number, c: number, e: number, f: number, g: number) =>
  by({ 'KES-DOC-001': a, 'KES-DOC-026': b, 'KES-DOC-013': c, 'KES-DOC-008': e, 'KES-DOC-034': f, 'KES-DOC-017': g });
const short = (path: string[]) => path.map((id) => id.slice(-3)).join(' > ');
test('it moves to the closest neighbour, not to the first one that is closer', () => {
  assert.equal(short(walk(LAYER, 'KES-DOC-001', d(9, 8, 5, 4, 7, 6))), '001 > 013 > 008');
});
test('it keeps going while a neighbour is closer', () => {
  assert.equal(short(walk(LAYER, 'KES-DOC-001', d(9, 8, 5, 6, 3, 1))), '001 > 013 > 034 > 017');
});
test('it stays where it is when no neighbour is closer', () => {
  assert.equal(short(walk(LAYER, 'KES-DOC-008', d(9, 8, 5, 4, 7, 6))), '008');
});
test('it stops in a dead end, although 017 is the true nearest', () => {
  assert.equal(short(walk(LAYER, 'KES-DOC-001', d(9, 8, 5, 4, 7, 1))), '001 > 013 > 008', 'a greedy walk never moves away from the query, even when that is the way there');
});
test('a neighbour that is only as close is not closer', () => {
  assert.equal(short(walk(LAYER, 'KES-DOC-008', d(9, 8, 4, 4, 7, 6))), '008');
});
```

```ts solution
function walk(links: Links, start: string, distance: (id: string) => number): string[] {
  const path = [start];
  for (;;) {
    const here = path[path.length - 1];
    let best = here;
    for (const id of links[here]) if (distance(id) < distance(best)) best = id;
    if (best === here) return path;
    path.push(best);
  }
}
```

```ts wrong | Takes the first closer neighbour without looking at the others
function walk(links: Links, start: string, distance: (id: string) => number): string[] {
  const path = [start];
  for (;;) {
    const here = path[path.length - 1];
    const next = links[here].find((id) => distance(id) < distance(here));
    if (!next) return path;
    path.push(next);
  }
}
```

```ts wrong | Moves to the best neighbour even when it is farther away
function walk(links: Links, start: string, distance: (id: string) => number): string[] {
  const path = [start];
  for (;;) {
    const next = links[path[path.length - 1]].filter((id) => !path.includes(id)).sort((a, b) => distance(a) - distance(b))[0];
    if (!next) return path;
    path.push(next);
  }
}
```

```ts wrong | Moves on a tie, although nothing got closer
function walk(links: Links, start: string, distance: (id: string) => number): string[] {
  const path = [start];
  for (;;) {
    const here = path[path.length - 1];
    let best = here;
    for (const id of links[here]) if (!path.includes(id) && distance(id) <= distance(best)) best = id;
    if (best === here) return path;
    path.push(best);
  }
}
```

hint: Start with `best` equal to the point you stand on. Replace it whenever a neighbour is closer.
hint: If `best` did not change, the walk is over.
why: The last test is the reason an approximate index is approximate. The walk saw 034, judged it farther than 008, and never learned that 017 was behind it. On the sparse upper layers that risk is accepted. On the bottom layer it is not, and the next task fixes it.

## code | beam | Search the whole graph with a beam
see: indexing

Now write the full search, `search(graph, query, ef, k)`. `graph.layers[2]` is the top layer and `graph.layers[0]` holds every point. Each layer is a map from an id to its neighbours' ids. `graph.distance(query, id)` measures one point and records that you looked at it.

- Start at `graph.entry`. On each layer above the bottom one, walk greedily. The point where you stop is where you enter the next layer. `walk` is given.
- On layer 0, keep a list of the best `ef` points found so far (never fewer than `k`), and a list of points whose neighbours you have not looked at yet.
- Take the closest unexplored point. If the best list is full and this point is farther than the worst entry in it, stop. Otherwise look at its neighbours and add each new one that earns a place to both lists.
- Return the `k` nearest ids, nearest first.

```ts setup
type Point = { x: number; y: number };
type Layer = Map<number, number[]>;
function walk(layer: Layer, start: number, distance: (id: number) => number): number {
  let here = start;
  for (;;) {
    let best = here;
    for (const id of layer.get(here)!) if (distance(id) < distance(best)) best = id;
    if (best === here) return here;
    here = best;
  }
}
// 300 points, linked by the same rules as the figure: at most 5 links chosen per point, both ways.
class Graph {
  points: Point[] = []; layers: Layer[] = []; entry = 0; looked = new Set<number>();
  constructor(seed: number, size = 300, M = 5) {
    const r = seeded(seed);
    const centres = Array.from({ length: 9 }, () => ({ x: r(), y: r() }));
    const near = () => (r() + r() + r() + r() - 2) * 0.16;
    this.points = Array.from({ length: size }, (_, i) => ({ x: centres[i % 9].x + near(), y: centres[i % 9].y + near() }));
    const level = this.points.map((_, i) => (i < 3 ? 2 : Math.min(2, Math.floor(-Math.log(1 - r()) / Math.log(M)))));
    for (const l of [0, 1, 2]) {
      const ids = this.points.map((_, i) => i).filter((i) => level[i] >= l);
      const links = new Map(ids.map((i) => [i, new Set<number>()]));
      for (const i of ids) {
        const kept: number[] = [];
        const others = ids.filter((j) => j !== i).sort((a, b) => this.gap(this.points[i], a) - this.gap(this.points[i], b));
        for (const j of others) if (kept.length < M && kept.every((c) => this.gap(this.points[j], c) > this.gap(this.points[i], j))) kept.push(j);
        for (const j of kept) { links.get(i)!.add(j); links.get(j)!.add(i); }
      }
      this.layers.push(new Map([...links].map(([i, set]) => [i, [...set]])));
    }
  }
  private gap(p: Point, id: number) { return Math.hypot(p.x - this.points[id].x, p.y - this.points[id].y); }
  distance(query: Point, id: number) { this.looked.add(id); return this.gap(query, id); }
  exact(query: Point, k: number) { return this.points.map((_, i) => i).sort((a, b) => this.gap(query, a) - this.gap(query, b)).slice(0, k); }
}
```

```ts starter
function search(graph: Graph, query: Point, ef: number, k: number): number[] {
  // This is the exact scan: always right, and it looks at every point.
  const all = [...graph.layers[0].keys()];
  return all.sort((a, b) => graph.distance(query, a) - graph.distance(query, b)).slice(0, k);
}
```

```ts tests
const graph = new Graph(11);
const r = seeded(5);
const queries = Array.from({ length: 60 }, () => ({ x: r(), y: r() }));
function measure(ef: number) {
  let found = 0; let looked = 0;
  for (const q of queries) {
    graph.looked.clear();
    const got = search(graph, q, ef, 5);
    looked += graph.looked.size;
    const truth = new Set(graph.exact(q, 5));
    found += got.filter((id) => truth.has(id)).length;
  }
  return { recall: found / (queries.length * 5), looked: looked / queries.length };
}
test('it returns k different ids, nearest first', () => {
  const got = search(graph, queries[0], 20, 5);
  assert.equal(new Set(got).size, 5, 'five different ids');
  const far = got.map((id) => graph.distance(queries[0], id));
  assert.deepEqual(far, [...far].sort((a, b) => a - b), 'order by distance');
});
test('a beam as wide as the corpus finds exactly what the scan finds', () => {
  assert.ok(measure(300).recall > 0.999, 'with ef = 300 nothing may be missed');
});
test('ef = 10 looks at less than a third of the points', () => {
  const { looked } = measure(10);
  assert.ok(looked < 100, `looked at ${looked.toFixed(0)} of 300 points on average. Do you stop when the closest unexplored point is worse than the worst of the best list?`);
});
test('ef = 40 finds at least 97% of the true five nearest', () => {
  const { recall } = measure(40);
  assert.ok(recall >= 0.97, `recall@5 was ${recall.toFixed(3)}. Do you stop too early, or keep only the closest point?`);
});
test('ef smaller than k still returns k results', () => {
  assert.equal(search(graph, queries[1], 1, 5).length, 5);
});
test('the upper layers are used: they reach a cluster that layer 0 cannot', () => {
  const tiny = new Graph(1, 4);
  tiny.points = [{ x: 0, y: 0 }, { x: 0.1, y: 0 }, { x: 1, y: 0 }, { x: 0.9, y: 0 }];
  tiny.layers = [new Map([[0, [1]], [1, [0]], [2, [3]], [3, [2]]]), new Map([[0, [2]], [2, [0]]]), new Map([[0, [] as number[]]])];
  tiny.entry = 0;
  assert.deepEqual(search(tiny, { x: 1, y: 0 }, 2, 1), [2], 'walk down from the top layer before you search layer 0');
});
```

```ts solution
function search(graph: Graph, query: Point, ef: number, k: number): number[] {
  const far = (id: number) => graph.distance(query, id);
  const byDistance = (a: number, b: number) => far(a) - far(b);
  let at = graph.entry;
  for (let l = graph.layers.length - 1; l > 0; l -= 1) at = walk(graph.layers[l], at, far);
  const width = Math.max(ef, k);
  const seen = new Set([at]);
  const todo = [at];
  let best = [at];
  while (todo.length > 0) {
    todo.sort(byDistance);
    const next = todo.shift()!;
    if (best.length >= width && far(next) > far(best[best.length - 1])) break;
    for (const id of graph.layers[0].get(next)!) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (best.length < width || far(id) < far(best[best.length - 1])) {
        todo.push(id);
        best = [...best, id].sort(byDistance).slice(0, width);
      }
    }
  }
  return best.slice(0, k);
}
```

```ts wrong | Never stops early, so the walk becomes a slow scan
function search(graph: Graph, query: Point, ef: number, k: number): number[] {
  const far = (id: number) => graph.distance(query, id);
  const seen = new Set([graph.entry]); const todo = [graph.entry];
  while (todo.length > 0) for (const id of graph.layers[0].get(todo.shift()!)!) if (!seen.has(id)) { seen.add(id); todo.push(id); }
  return [...seen].sort((a, b) => far(a) - far(b)).slice(0, k);
}
```

```ts wrong | Keeps walking greedily on the bottom layer instead of keeping ef candidates
function search(graph: Graph, query: Point, ef: number, k: number): number[] {
  const far = (id: number) => graph.distance(query, id);
  let at = graph.entry;
  for (let l = 2; l >= 0; l -= 1) at = walk(graph.layers[l], at, far);
  const around = new Set([at]);
  while (around.size < k) for (const id of [...around]) for (const n of graph.layers[0].get(id)!) around.add(n);
  return [...around].sort((a, b) => far(a) - far(b)).slice(0, k);
}
```

```ts wrong | Lets ef limit the number of results
function search(graph: Graph, query: Point, ef: number, k: number): number[] {
  const far = (id: number) => graph.distance(query, id);
  const sort = (ids: number[]) => ids.sort((a, b) => far(a) - far(b));
  let at = graph.entry;
  for (let l = 2; l > 0; l -= 1) at = walk(graph.layers[l], at, far);
  const seen = new Set([at]); const todo = [at]; let best = [at];
  while (todo.length > 0) {
    const next = sort(todo).shift()!;
    if (best.length >= ef && far(next) > far(best[best.length - 1])) break;
    for (const id of graph.layers[0].get(next)!) if (!seen.has(id)) { seen.add(id); todo.push(id); best = sort([...best, id]).slice(0, ef); }
  }
  return best.slice(0, k);
}
```

```ts wrong | Starts the beam at the entry point and skips the upper layers
function search(graph: Graph, query: Point, ef: number, k: number): number[] {
  const far = (id: number) => graph.distance(query, id);
  const byDistance = (a: number, b: number) => far(a) - far(b);
  let at = graph.entry;
  for (let l = graph.layers.length - 1; l > 0; l -= 1) at = graph.entry;
  const width = Math.max(ef, k);
  const seen = new Set([at]);
  const todo = [at];
  let best = [at];
  while (todo.length > 0) {
    todo.sort(byDistance);
    const next = todo.shift()!;
    if (best.length >= width && far(next) > far(best[best.length - 1])) break;
    for (const id of graph.layers[0].get(next)!) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (best.length < width || far(id) < far(best[best.length - 1])) {
        todo.push(id);
        best = [...best, id].sort(byDistance).slice(0, width);
      }
    }
  }
  return best.slice(0, k);
}
```

hint: You need three things on layer 0: a set of ids you have seen, a list of ids still to explore, and the best list, sorted and cut to the beam width.
hint: The stop rule compares two distances: the closest unexplored point, and the last entry of a **full** best list.
hint: If recall is low, print `best.length` when you stop. It should have reached `ef`.
why: You just built `hnsw.ef_search`. In pgvector it is 40 by default and you can change it for one query, without rebuilding the index. Measure recall against an exact scan on your own queries, then raise it until the number is good enough, and not further.

## code | filter | Filter without losing the answer
see: filters

An index scan returns rows in order of distance, and the permission check runs on what comes back. If the reader may see only one row in fifty, the nearest 40 rows may hold one of them, or none.

Write `searchFor(reader, scan, k)`. `scan(n)` returns the nearest `n` rows, nearest first, or fewer if the table is smaller. Return the ids of the nearest `k` rows that the reader may see.

- A reader may see a row only if the tenant is the same **and** they share at least one group. A row with no groups is closed to everyone.
- Ask for 40 rows first. While you have fewer than `k` readable rows and the table has more, scan again and ask for more.
- If the reader may see fewer than `k` rows in the whole table, return those.

```ts setup
type Row = { id: string; tenant: string; groups: string[] };
type Reader = { tenant: string; groups: string[] };
// 2,000 rows, already in order of distance from the query. `reads` adds up the size of every scan.
function table(allowEvery: number, first = 0) {
  const rows: Row[] = Array.from({ length: 2000 }, (_, i) => {
    const mine = i >= first && (i - first) % allowEvery === 0;
    const other = i % 3;
    return {
      id: `row-${i}`,
      tenant: mine || other === 0 ? 'kestrel-platform' : 'kestrel-commerce',
      groups: mine ? ['support', 'legal'] : other === 0 ? ['finance'] : other === 1 ? ['support'] : [],
    };
  });
  const log = { reads: 0, scans: 0 };
  const scan = (n: number): Row[] => { log.reads += Math.min(n, rows.length); log.scans += 1; return rows.slice(0, n); };
  return { rows, scan, log };
}
const READER: Reader = { tenant: 'kestrel-platform', groups: ['engineering', 'support'] };
```

```ts starter
function searchFor(reader: Reader, scan: (n: number) => Row[], k: number): string[] {
  return scan(k)
    .filter((row) => row.groups.some((g) => reader.groups.includes(g)))
    .map((row) => row.id);
}
```

```ts tests
test('a common row type is found in the first 40 rows', () => {
  const t = table(4);
  assert.deepEqual(searchFor(READER, t.scan, 5), ['row-0', 'row-4', 'row-8', 'row-12', 'row-16']);
  assert.ok(t.log.reads <= 40, `read ${t.log.reads} rows although 40 were enough`);
});
test('the same group in another tenant is not enough', () => {
  const t = table(50);
  const got = searchFor(READER, t.scan, 5);
  const leaked = got.map((id) => t.rows.find((r) => r.id === id)!).find((r) => r.tenant !== 'kestrel-platform');
  assert.equal(leaked, undefined, 'a row of kestrel-commerce came back. Check the tenant as well as the groups');
});
test('when one row in fifty is readable, all five still come back, in order', () => {
  assert.deepEqual(searchFor(READER, table(50).scan, 5), ['row-0', 'row-50', 'row-100', 'row-150', 'row-200']);
});
test('it keeps going when the first readable row is far away', () => {
  const t = table(10, 1200);
  assert.deepEqual(searchFor(READER, t.scan, 3), ['row-1200', 'row-1210', 'row-1220']);
  assert.ok(t.log.scans <= 12, `${t.log.scans} scans. Ask for a multiple of the last size, not for a few rows more`);
});
test('it stops at the end of the table and returns what there is', () => {
  assert.deepEqual(searchFor(READER, table(1500).scan, 5), ['row-0', 'row-1500']);
});
test('a reader without groups sees nothing', () => {
  assert.deepEqual(searchFor({ tenant: 'kestrel-platform', groups: [] }, table(4).scan, 5), []);
});
```

```ts solution
function searchFor(reader: Reader, scan: (n: number) => Row[], k: number): string[] {
  const mayRead = (row: Row) => row.tenant === reader.tenant && row.groups.some((g) => reader.groups.includes(g));
  for (let size = 40; ; size *= 2) {
    const rows = scan(size);
    const readable = rows.filter(mayRead);
    if (readable.length >= k || rows.length < size) return readable.slice(0, k).map((row) => row.id);
  }
}
```

```ts wrong | Scans once and filters, so a strict filter eats the results
function searchFor(reader: Reader, scan: (n: number) => Row[], k: number): string[] {
  return scan(40)
    .filter((row) => row.tenant === reader.tenant && row.groups.some((g) => reader.groups.includes(g)))
    .slice(0, k).map((row) => row.id);
}
```

```ts wrong | Checks the group and forgets the tenant
function searchFor(reader: Reader, scan: (n: number) => Row[], k: number): string[] {
  for (let size = 40; ; size *= 2) {
    const rows = scan(size);
    const readable = rows.filter((row) => row.groups.some((g) => reader.groups.includes(g)));
    if (readable.length >= k || rows.length < size) return readable.slice(0, k).map((row) => row.id);
  }
}
```

```ts wrong | Reads the whole table every time
function searchFor(reader: Reader, scan: (n: number) => Row[], k: number): string[] {
  return scan(1e6)
    .filter((row) => row.tenant === reader.tenant && row.groups.some((g) => reader.groups.includes(g)))
    .slice(0, k).map((row) => row.id);
}
```

hint: Write the rule as its own function first: same tenant, and at least one shared group. `[].some(…)` is `false`, which closes rows and readers without groups for you.
hint: Double the size on every round. You are at the end of the table when `scan(size)` returns fewer than `size` rows.
why: This is what pgvector calls an iterative index scan. Without it, a query with `LIMIT 5` can quietly return one row, or none, and no error is raised. It bites the customers with the least data first, because their rows are the rarest in a shared index.

## code | fuse | Fuse two rankings that disagree
see: hybrid

A user pastes an error code. The dense search finds documents about errors in general. The keyword search finds the one page that has the code in it. Their scores are on different scales, so adding them lets one side drown the other.

Write `fuse(lists, k = 60)` with reciprocal rank fusion. Each list is sorted, best first. A document's fused score is the sum of `1 / (k + rank)` over the lists it appears in, and the first place has rank 1. Return `{ id, score }` for every document in any list, highest score first. For equal scores, put the smaller id first.

```ts setup
type Hit = { id: string; score: number };
const DENSE: Hit[] = [
  { id: 'KES-DOC-007', score: 0.41 }, { id: 'KES-DOC-023', score: 0.4 }, { id: 'KES-DOC-017', score: 0.39 }, { id: 'KES-DOC-002', score: 0.31 },
];
const KEYWORD: Hit[] = [
  { id: 'KES-DOC-040', score: 9 }, { id: 'KES-DOC-017', score: 4 }, { id: 'KES-DOC-002', score: 1 },
];
```

```ts starter
function fuse(lists: Hit[][], k = 60): Hit[] {
  const total = new Map<string, number>();
  for (const list of lists) for (const hit of list) total.set(hit.id, (total.get(hit.id) ?? 0) + hit.score);
  return [...total].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score);
}
```

```ts tests
test('the document that both searches like comes first', () => {
  assert.equal(fuse([DENSE, KEYWORD])[0].id, 'KES-DOC-017', 'third and second place beat a single first place');
});
test('the score is the sum of 1 / (60 + rank), counting from 1', () => {
  const doc = fuse([DENSE, KEYWORD]).find((h) => h.id === 'KES-DOC-017');
  assert.close(doc?.score ?? 0, 1 / 63 + 1 / 62, 1e-9);
});
test('a document in one list only is kept', () => {
  assert.deepEqual(fuse([DENSE, KEYWORD]).map((h) => h.id), ['KES-DOC-017', 'KES-DOC-002', 'KES-DOC-007', 'KES-DOC-040', 'KES-DOC-023']);
});
test('multiplying all the scores of one search by 1,000 changes nothing', () => {
  const loud = KEYWORD.map((h) => ({ ...h, score: h.score * 1000 }));
  assert.deepEqual(fuse([DENSE, loud]), fuse([DENSE, KEYWORD]), 'use the position, not the score');
});
test('a small k makes a first place worth more', () => {
  assert.equal(fuse([DENSE, KEYWORD], 0)[0].id, 'KES-DOC-007', 'with k = 0, first place alone scores 1 and 017 scores 1/3 + 1/2');
});
test('equal scores: the smaller id comes first', () => {
  const tied = fuse([[{ id: 'b', score: 2 }], [{ id: 'a', score: 1 }]]);
  assert.deepEqual(tied.map((h) => h.id), ['a', 'b']);
});
```

```ts solution
function fuse(lists: Hit[][], k = 60): Hit[] {
  const total = new Map<string, number>();
  for (const list of lists) {
    list.forEach((hit, i) => total.set(hit.id, (total.get(hit.id) ?? 0) + 1 / (k + i + 1)));
  }
  return [...total]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
}
```

```ts wrong | Counts the first place as rank 0
function fuse(lists: Hit[][], k = 60): Hit[] {
  const total = new Map<string, number>();
  for (const list of lists) list.forEach((hit, i) => total.set(hit.id, (total.get(hit.id) ?? 0) + 1 / (k + i)));
  return [...total].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
}
```

```ts wrong | Weights the raw scores, so the keyword count decides everything
function fuse(lists: Hit[][], k = 60): Hit[] {
  const total = new Map<string, number>();
  lists.forEach((list, l) => list.forEach((hit) => total.set(hit.id, (total.get(hit.id) ?? 0) + hit.score * (l === 0 ? 0.7 : 0.3))));
  return [...total].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
}
```

```ts wrong | Keeps only the documents that both searches found
function fuse(lists: Hit[][], k = 60): Hit[] {
  return lists[0].filter((h) => lists.every((l) => l.some((x) => x.id === h.id)))
    .map((h) => ({ id: h.id, score: lists.reduce((s, l) => s + 1 / (k + l.findIndex((x) => x.id === h.id) + 1), 0) }))
    .sort((a, b) => b.score - a.score);
}
```

```ts wrong | Leaves tied documents in the order it met them
function fuse(lists: Hit[][], k = 60): Hit[] {
  const total = new Map<string, number>();
  for (const list of lists) {
    list.forEach((hit, i) => total.set(hit.id, (total.get(hit.id) ?? 0) + 1 / (k + i + 1)));
  }
  return [...total]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score);
}
```

hint: `list.forEach((hit, i) => …)` gives a position that counts from 0. The formula counts from 1.
hint: Keep the running totals in a `Map` from id to score, and sort once at the end.
why: The weighted sum in the starter ranks KES-DOC-040 first because 9 is a bigger number than 0.41, not because it is a better answer. Rank fusion throws the sizes away. That costs some information, which is why some products normalise the scores instead, but it can never be fooled by a scale.
