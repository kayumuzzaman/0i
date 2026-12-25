---
title: Answer the questions a B-tree cannot
minutes: 45
goal: Count the series behind a metric, roll points up without losing a spike, find every place inside a circle, and filter a vector search without losing results.
---
The four tasks below take three of the shapes from the chapter: measurements over time, points on a map and vectors. Each one goes wrong in a way that raises no error. The dashboard still draws, the map still shows shops, the search still returns something.

## number | series | Count the series before you add the label
see: cardinality

A request counter is labeled by host and endpoint. There are 1,000 hosts and 50 endpoints. Two developers each want one more label. The first proposes `status_class`, which has 5 values. The second proposes `customer_id`, and there are 40,000 customers.

In this metrics store each active series needs about 4 KB of memory (take 1 KB as 1,000 bytes). Assume the worst case, in which every combination of labels occurs. Each proposal is judged alone, added to host and endpoint.

field: Series with `status_class` added || 250000 || 0 || series
field: Memory for them || 1 || 2% || GB
field: Series with `customer_id` added || 2000000000 || 0 || series
field: Memory for them || 8000 || 2% || GB

hint: Every distinct combination of label values is its own series, so the counts multiply.
hint: Memory is series × 4,000 bytes. Divide by 1,000,000,000 for GB.
why: Both changes are one line of code and look the same in review. One needs a gigabyte and the other needs eight terabytes of memory. That is why the number of possible values, not the number of requests, decides whether something may be a label.

## code | rollup | Roll points up without hiding the spike
see: time-series

Write two functions. Times are in seconds.

- `rollup(points, width)` groups raw points into buckets of `width` seconds. A bucket starts at a multiple of `width`: with `width` 300, the point at time 725 belongs to the bucket that starts at 600. Return one row per bucket that has points, oldest first.
- `coarsen(rows, width)` turns rows into wider rows, without seeing the raw points. The result must equal what `rollup` would have given for the wider width.

The type `Row` has a `count` besides the minimum, maximum and average that the chapter stores. You will need it: the host in the tests was down for part of the hour, so its buckets do not all hold the same number of points.

```ts setup
interface Point { at: number; value: number }
interface Row { start: number; min: number; max: number; avg: number; count: number }
```

```ts starter
function rollup(points: Point[], width: number): Row[] {
  return [];
}

function coarsen(rows: Row[], width: number): Row[] {
  return [];
}
```

```ts tests
const flat = (from: number, to: number, value: number): Point[] => {
  const out: Point[] = [];
  for (let at = from; at < to; at += 10) out.push({ at, value });
  return out;
};
const same = (actual: Row[], expected: Row[], label: string) => {
  assert.equal(actual.length, expected.length, `${label}: number of rows`);
  expected.forEach((e, i) => {
    const { start, min, max, count } = actual[i];
    assert.deepEqual({ start, min, max, count }, { start: e.start, min: e.min, max: e.max, count: e.count }, `${label}: row ${i}`);
    assert.close(actual[i].avg, e.avg, 1e-6, `${label}: average of row ${i}`);
  });
};
test('a bucket starts at a multiple of its width, not at the first point', () => {
  const rows = rollup([{ at: 725, value: 4 }, { at: 890, value: 8 }, { at: 900, value: 1 }], 300);
  same(rows, [{ start: 600, min: 4, max: 8, avg: 6, count: 2 }, { start: 900, min: 1, max: 1, avg: 1, count: 1 }], 'three points');
});
test('one reading of 100% survives in max and almost vanishes from avg', () => {
  const points = flat(0, 300, 10);
  points[12].value = 100;
  const [row] = rollup(points, 300);
  assert.equal(row.max, 100, 'max');
  assert.close(row.avg, 13, 1e-9, 'avg');
});
test('coarsening 5-minute rows gives the same hour as the raw points', () => {
  const hours = [...flat(0, 3600, 20), ...flat(3600, 7200, 40)];
  hours[37].value = 100; // one spike in the first hour, one dip in the second
  hours[500].value = 1;
  const first = 20 + 80 / 360;
  const second = 40 - 39 / 360;
  same(coarsen(rollup(hours, 300), 3600), [
    { start: 0, min: 20, max: 100, avg: first, count: 360 },
    { start: 3600, min: 1, max: 40, avg: second, count: 360 },
  ], 'two full hours');
});
test('points that arrive late or lie below zero are handled like the others', () => {
  const freezer = [{ at: 700, value: -18 }, { at: 100, value: -20 }, { at: 650, value: -16 }];
  const rows = rollup(freezer, 300);
  same(rows, [{ start: 0, min: -20, max: -20, avg: -20, count: 1 }, { start: 600, min: -18, max: -16, avg: -17, count: 2 }], 'a freezer, with one point that came late');
  same(coarsen([...rows].reverse(), 600), [{ start: 0, min: -20, max: -20, avg: -20, count: 1 }, { start: 600, min: -18, max: -16, avg: -17, count: 2 }], 'the same rows, newest first');
});
test('it still does when the host was down for part of the hour', () => {
  // Busy for five minutes, then only one quiet reading in each of two later buckets.
  const gappy = [...flat(0, 300, 90), { at: 1800, value: 10 }, { at: 2400, value: 10 }];
  same(coarsen(rollup(gappy, 300), 3600), [{ start: 0, min: 10, max: 90, avg: 85, count: 32 }], 'an hour with gaps');
});
```

```ts solution
function coarsen(rows: Row[], width: number): Row[] {
  const buckets = new Map<number, Row>();
  for (const r of rows) {
    const start = Math.floor(r.start / width) * width;
    const b = buckets.get(start);
    if (!b) { buckets.set(start, { ...r, start }); continue; }
    b.avg = (b.avg * b.count + r.avg * r.count) / (b.count + r.count);
    b.count += r.count;
    b.min = Math.min(b.min, r.min);
    b.max = Math.max(b.max, r.max);
  }
  return [...buckets.values()].sort((a, b) => a.start - b.start);
}

function rollup(points: Point[], width: number): Row[] {
  return coarsen(points.map((p) => ({ start: p.at, min: p.value, max: p.value, avg: p.value, count: 1 })), width);
}
```

```ts wrong | Takes the average of the averages
function group(rows: Row[], width: number): Row[] {
  const starts = [...new Set(rows.map((r) => Math.floor(r.start / width) * width))].sort((a, b) => a - b);
  return starts.map((start) => {
    const mine = rows.filter((r) => Math.floor(r.start / width) * width === start);
    return {
      start,
      min: Math.min(...mine.map((r) => r.min)),
      max: Math.max(...mine.map((r) => r.max)),
      avg: mine.reduce((s, r) => s + r.avg, 0) / mine.length,
      count: mine.reduce((s, r) => s + r.count, 0),
    };
  });
}
function rollup(points: Point[], width: number): Row[] {
  return group(points.map((p) => ({ start: p.at, min: p.value, max: p.value, avg: p.value, count: 1 })), width);
}
function coarsen(rows: Row[], width: number): Row[] { return group(rows, width); }
```

```ts wrong | Builds the coarse maximum from the averages, so the spike is gone
function coarsen(rows: Row[], width: number): Row[] {
  const starts = [...new Set(rows.map((r) => Math.floor(r.start / width) * width))].sort((a, b) => a - b);
  return starts.map((start) => {
    const mine = rows.filter((r) => Math.floor(r.start / width) * width === start);
    const count = mine.reduce((s, r) => s + r.count, 0);
    const avgs = mine.map((r) => r.avg);
    return { start, min: Math.min(...avgs), max: Math.max(...avgs), avg: mine.reduce((s, r) => s + r.avg * r.count, 0) / count, count };
  });
}
function rollup(points: Point[], width: number): Row[] {
  const rows = coarsen(points.map((p) => ({ start: p.at, min: p.value, max: p.value, avg: p.value, count: 1 })), width);
  return rows;
}
```

```ts wrong | Returns the buckets in the order in which they were first seen
function rollup(points: Point[], width: number): Row[] {
  const m = new Map<number, number[]>();
  for (const p of points) { const s = Math.floor(p.at / width) * width; m.set(s, [...(m.get(s) ?? []), p.value]); }
  return [...m].map(([start, v]) => ({ start, min: Math.min(...v), max: Math.max(...v), avg: v.reduce((a, b) => a + b, 0) / v.length, count: v.length }));
}
function coarsen(rows: Row[], width: number): Row[] {
  const m = new Map<number, Row[]>();
  for (const r of rows) { const s = Math.floor(r.start / width) * width; m.set(s, [...(m.get(s) ?? []), r]); }
  return [...m].map(([start, v]) => ({ start, min: Math.min(...v.map((r) => r.min)), max: Math.max(...v.map((r) => r.max)), avg: v.reduce((a, r) => a + r.avg * r.count, 0) / v.reduce((a, r) => a + r.count, 0), count: v.reduce((a, r) => a + r.count, 0) }));
}
```

```ts wrong | Starts the maximum at 0, so a freezer never shows its real one
function rollup(points: Point[], width: number): Row[] {
  const m = new Map<number, number[]>();
  for (const p of points) { const s = Math.floor(p.at / width) * width; m.set(s, [...(m.get(s) ?? []), p.value]); }
  return [...m].sort((a, b) => a[0] - b[0]).map(([start, v]) => ({ start, min: Math.min(...v), max: v.reduce((a, b) => Math.max(a, b), 0), avg: v.reduce((a, b) => a + b, 0) / v.length, count: v.length }));
}
function coarsen(rows: Row[], width: number): Row[] {
  const m = new Map<number, Row[]>();
  for (const r of rows) { const s = Math.floor(r.start / width) * width; m.set(s, [...(m.get(s) ?? []), r]); }
  return [...m].sort((a, b) => a[0] - b[0]).map(([start, v]) => ({ start, min: Math.min(...v.map((r) => r.min)), max: v.reduce((a, r) => Math.max(a, r.max), 0), avg: v.reduce((a, r) => a + r.avg * r.count, 0) / v.reduce((a, r) => a + r.count, 0), count: v.reduce((a, r) => a + r.count, 0) }));
}
```

hint: `Math.floor(at / width) * width` gives the start of the bucket.
hint: A raw point is a row with `count` 1 whose minimum, maximum and average are all its value. That lets one function do both jobs.
hint: To merge two averages, turn each back into a sum with `avg * count`, add the sums, and divide by the total count.
why: Rows are all you have once the raw points pass their 7 days. An average without its count cannot be merged correctly later, so many systems store the sum and the count and divide only when somebody reads.

## code | nearby | Find every shop inside the circle
see: cells

The map is a grid of cells, each 0.01 degrees on a side. `grid.fetch(row, col)` returns the places in one cell and counts as one indexed lookup. Write `nearby(grid, lat, lng, radius)`, which returns every place whose true distance is at most `radius` meters, nearest first.

Fetching the user's cell and its eight neighbors is enough only while the radius is smaller than a cell. These tests also use a circle larger than one cell, and a town far to the north. Work out which rows and columns the circle can touch, and fetch only those.

One degree of latitude is `METERS_PER_DEGREE` everywhere. One degree of longitude is that number times the cosine of the latitude, so it shrinks toward the poles.

```ts setup
interface Place { name: string; lat: number; lng: number }
const CELL = 0.01;
const METERS_PER_DEGREE = 111195;
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const rowOf = (lat: number) => Math.floor(lat / CELL);
const colOf = (lng: number) => Math.floor(lng / CELL);
/** True distance over the curved surface, in meters. */
function meters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const a = Math.sin(radians(lat2 - lat1) / 2) ** 2
    + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(radians(lng2 - lng1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}
class Grid {
  lookups = 0;
  private cells = new Map<string, Place[]>();
  constructor(places: Place[]) {
    for (const p of places) {
      const id = `${rowOf(p.lat)}:${colOf(p.lng)}`;
      this.cells.set(id, [...(this.cells.get(id) ?? []), p]);
    }
  }
  fetch(row: number, col: number): Place[] { this.lookups += 1; return this.cells.get(`${row}:${col}`) ?? []; }
}
```

```ts starter
function nearby(grid: Grid, lat: number, lng: number, radius: number): Place[] {
  return grid.fetch(rowOf(lat), colOf(lng));
}
```

```ts tests
const scatter = (lat: number, lng: number, seed: number): Place[] => {
  const random = seeded(seed);
  return Array.from({ length: 4000 }, (_, i) => ({ name: `p${i}`, lat: lat + (random() - 0.5) * 0.2, lng: lng + (random() - 0.5) * 0.4 }));
};
const names = (places: Place[]) => places.map((p) => p.name);
const compare = (lat: number, lng: number, radius: number, seed: number) => {
  const places = scatter(lat, lng, seed);
  const grid = new Grid(places);
  const truth = places.map((p) => ({ p, d: meters(lat, lng, p.lat, p.lng) })).filter((x) => x.d <= radius).sort((a, b) => a.d - b.d).map((x) => x.p);
  const got = nearby(grid, lat, lng, radius);
  const missed = truth.filter((p) => !got.includes(p)).length;
  assert.equal(missed, 0, `places inside the circle that you did not return, out of ${truth.length}`);
  assert.deepEqual(names(got), names(truth), 'the places, nearest first');
  return grid.lookups;
};
test('a shop 50 m away, across a cell boundary, is found', () => {
  const grid = new Grid([{ name: 'bakery', lat: -33.8702, lng: 151.2093 }]);
  assert.deepEqual(names(nearby(grid, -33.86975, 151.2093, 200)), ['bakery']);
});
test('a shop in a fetched cell but outside the circle is left out', () => {
  const grid = new Grid([{ name: 'far corner', lat: -33.8605, lng: 151.2005 }]);
  assert.deepEqual(names(nearby(grid, -33.8695, 151.2095, 500)), []);
});
test('in Sydney, 500 m and 2,000 m give the same places as checking every one', () => {
  compare(-33.8688, 151.2093, 500, 1);
  compare(-33.8688, 151.2093, 2000, 2);
});
test('in Tromsø, at 69.65 degrees north, nothing is missed to the east or west', () => {
  compare(69.6492, 18.9553, 2000, 3);
});
test('it fetches only cells near the circle', () => {
  assert.ok(compare(-33.8688, 151.2093, 500, 1) <= 9, 'a 500 m circle never needs more than 9 cells');
  assert.ok(compare(-33.8688, 151.2093, 2000, 2) <= 49, 'a 2 km circle in Sydney needs at most 49 cells');
});
```

```ts solution
function nearby(grid: Grid, lat: number, lng: number, radius: number): Place[] {
  const dLat = radius / METERS_PER_DEGREE;
  // Use the edge of the circle closest to the pole, where a degree of longitude is shortest.
  const dLng = radius / (METERS_PER_DEGREE * Math.cos(radians(Math.abs(lat) + dLat)));
  const found: { place: Place; distance: number }[] = [];
  for (let row = rowOf(lat - dLat); row <= rowOf(lat + dLat); row += 1) {
    for (let col = colOf(lng - dLng); col <= colOf(lng + dLng); col += 1) {
      for (const place of grid.fetch(row, col)) {
        const distance = meters(lat, lng, place.lat, place.lng);
        if (distance <= radius) found.push({ place, distance });
      }
    }
  }
  return found.sort((a, b) => a.distance - b.distance).map((f) => f.place);
}
```

```ts wrong | Always fetches the nine cells, however large the circle is
function nearby(grid: Grid, lat: number, lng: number, radius: number): Place[] {
  const out: Place[] = [];
  for (let r = -1; r <= 1; r += 1) for (let c = -1; c <= 1; c += 1) out.push(...grid.fetch(rowOf(lat) + r, colOf(lng) + c));
  const d = (p: Place) => meters(lat, lng, p.lat, p.lng);
  return out.filter((p) => d(p) <= radius).sort((a, b) => d(a) - d(b));
}
```

```ts wrong | Treats a degree of longitude as if it were as long as a degree of latitude
function nearby(grid: Grid, lat: number, lng: number, radius: number): Place[] {
  const reach = radius / METERS_PER_DEGREE;
  const out: Place[] = [];
  for (let row = rowOf(lat - reach); row <= rowOf(lat + reach); row += 1) {
    for (let col = colOf(lng - reach); col <= colOf(lng + reach); col += 1) out.push(...grid.fetch(row, col));
  }
  const d = (p: Place) => meters(lat, lng, p.lat, p.lng);
  return out.filter((p) => d(p) <= radius).sort((a, b) => d(a) - d(b));
}
```

```ts wrong | Returns everything in the fetched cells without checking the true distance
function nearby(grid: Grid, lat: number, lng: number, radius: number): Place[] {
  const dLat = radius / METERS_PER_DEGREE;
  const dLng = dLat / Math.cos(radians(lat));
  const out: Place[] = [];
  for (let row = rowOf(lat - dLat); row <= rowOf(lat + dLat); row += 1) {
    for (let col = colOf(lng - dLng); col <= colOf(lng + dLng); col += 1) out.push(...grid.fetch(row, col));
  }
  const d = (p: Place) => meters(lat, lng, p.lat, p.lng);
  return out.sort((a, b) => d(a) - d(b));
}
```

hint: `radius / METERS_PER_DEGREE` is how far the circle reaches north and south, in degrees. The first row is `rowOf(lat - reach)` and the last is `rowOf(lat + reach)`.
hint: For columns, divide the reach by `Math.cos(radians(lat))`. At 69.65 degrees the cosine is about 0.35, so the same circle covers almost three times as many columns.
hint: The cells give you candidates. Finish with `meters(…) <= radius` and a sort by distance.
why: The grid cuts thousands of places down to a few dozen, and the exact distance removes the rest. A search that ignores the cosine looks perfect in every test you run near the equator and silently loses shops for users in Norway. PostGIS does this work for you when the column is a `geography`.

## code | filtered | Ten results for this user, not two
see: vector

`index.nearest(query, n)` returns the `n` vectors closest to the query over all users, nearest first, and knows nothing about owners. The starter asks for `k` and then filters, so a user who owns 1 document in 100 usually gets nothing.

Write `searchMine(index, query, owner, k)`. It returns the owner's `k` nearest documents, nearest first, or all of them if the owner has fewer than `k`. When the first request does not contain enough, ask for several times as many candidates, not for a few more. And do not fetch the whole index for a user who owns half of it.

```ts setup
interface Doc { id: number; owner: string; vector: number[] }
class VectorIndex {
  fetched = 0;
  constructor(private docs: Doc[]) {}
  get size(): number { return this.docs.length; }
  /** The n documents closest to the query, over all owners. */
  nearest(query: number[], n: number): Doc[] {
    const distance = (d: Doc) => d.vector.reduce((s, x, i) => s + (x - query[i]) ** 2, 0);
    const out = this.docs.map((d) => ({ d, at: distance(d) })).sort((a, b) => a.at - b.at).slice(0, n).map((x) => x.d);
    this.fetched += out.length;
    return out;
  }
}
```

```ts starter
function searchMine(index: VectorIndex, query: number[], owner: string, k: number): Doc[] {
  return index.nearest(query, k).filter((d) => d.owner === owner);
}
```

```ts tests
const build = () => {
  const random = seeded(11);
  // big owns half of the documents, small owns 1 in 100, tiny owns three.
  const ownerOf = (i: number) => (i < 3 ? 'tiny' : i % 100 === 7 ? 'small' : i % 2 === 0 ? 'big' : 'other');
  const docs: Doc[] = Array.from({ length: 5000 }, (_, i) => ({ id: i, owner: ownerOf(i), vector: Array.from({ length: 8 }, () => random()) }));
  const query = Array.from({ length: 8 }, () => random());
  const truth = (owner: string, k: number) => new VectorIndex(docs.filter((d) => d.owner === owner)).nearest(query, k).map((d) => d.id);
  return { index: new VectorIndex(docs), query, truth };
};
test('a user who owns 1 document in 100 still gets ten results', () => {
  const { index, query } = build();
  const got = searchMine(index, query, 'small', 10);
  assert.equal(got.length, 10, 'results');
  assert.ok(got.every((d) => d.owner === 'small'), 'a document of another user was returned');
});
test('they are the ten nearest of that user, in order', () => {
  const { index, query, truth } = build();
  assert.deepEqual(searchMine(index, query, 'small', 10).map((d) => d.id), truth('small', 10));
  assert.deepEqual(searchMine(index, query, 'big', 10).map((d) => d.id), truth('big', 10));
});
test('a user with three documents gets three, and one with none gets none', () => {
  const { index, query, truth } = build();
  assert.deepEqual(searchMine(index, query, 'tiny', 10).map((d) => d.id), truth('tiny', 10));
  assert.deepEqual(searchMine(index, query, 'nobody', 10), []);
});
test('a user who owns half the index does not pay for all of it', () => {
  const { index, query } = build();
  searchMine(index, query, 'big', 10);
  assert.ok(index.fetched <= 500, `fetched ${index.fetched} candidates to find 10 that make up half the index`);
});
test('a user who owns little does not cost a hundred requests', () => {
  const { index, query } = build();
  searchMine(index, query, 'small', 10);
  assert.ok(index.fetched <= 15000, `fetched ${index.fetched} candidates in all, from an index of 5,000: grow by a factor, not by a step`);
});
```

```ts solution
function searchMine(index: VectorIndex, query: number[], owner: string, k: number): Doc[] {
  let ask = k * 4;
  while (true) {
    const mine = index.nearest(query, ask).filter((d) => d.owner === owner);
    if (mine.length >= k || ask >= index.size) return mine.slice(0, k);
    ask *= 4;
  }
}
```

```ts wrong | Asks for ten times as many, once, and hopes that is enough
function searchMine(index: VectorIndex, query: number[], owner: string, k: number): Doc[] {
  return index.nearest(query, k * 10).filter((d) => d.owner === owner).slice(0, k);
}
```

```ts wrong | Fetches the whole index for every user
function searchMine(index: VectorIndex, query: number[], owner: string, k: number): Doc[] {
  return index.nearest(query, index.size).filter((d) => d.owner === owner).slice(0, k);
}
```

```ts wrong | Asks for ten more each time
function searchMine(index: VectorIndex, query: number[], owner: string, k: number): Doc[] {
  for (let n = k; ; n += k) { const mine = index.nearest(query, n).filter((d) => d.owner === owner); if (mine.length >= k || n >= index.size) return mine.slice(0, k); }
}
```

hint: Start with a few times `k`, filter, and check how many are left.
hint: If there are too few, ask again with a larger number, for example four times as many. Stop when the request already covered the whole index.
hint: Cut the final list to `k`. The candidates arrive nearest first, and filtering keeps that order.
why: Asking for a fixed multiple works in the demo and fails for the customer with the least data. Growing the request always ends with the right answer, but look at the cost for `small`: it reads far more than ten candidates. When most users own a tiny share, filter first and scan their few documents exactly, or use an index that applies the filter while it searches.
