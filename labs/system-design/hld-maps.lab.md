---
title: Build the tile names, the cell crossings and the arrival time
minutes: 35
goal: Name map tiles by quadkey, customize one cell of an overlay after a jam, and forecast a drive from live and typical speeds.
---
A maps service is three systems: tiles, routing and traffic. You will write one small piece of each. None of them needs a real map: a few numbers are enough to show where each goes wrong.

## code | quadkey | Name a tile by its path down the pyramid
see: tiles

Write `quadkey(z, x, y)`: one digit from 0 to 3 for each zoom level, from zoom 1 down to zoom `z`. Each digit says which quarter of the parent the tile is in: 0 top left, 1 top right, 2 bottom left, 3 bottom right. Columns `x` count from the west and rows `y` from the north. Zoom 0 is the empty string. The chapter's example: column 3, row 5 at zoom 3 is `213`.

There is no starter code: write it from the rules above. The checks call `quadkey`, and look only at the results, so any structure that keeps the rules passes.

```ts starter
// There is no starter code. Write quadkey(z: number, x: number, y: number): string.
```

```ts tests
test('the chapter’s tile and its parents', () => {
  assert.equal(quadkey(3, 3, 5), '213');
  assert.equal(quadkey(2, 1, 2), '21');
  assert.equal(quadkey(1, 0, 1), '2');
});
test('the whole world has an empty key', () => {
  assert.equal(quadkey(0, 0, 0), '');
});
test('leading zeros are kept, one digit for every level', () => {
  assert.equal(quadkey(4, 1, 0), '0001');
});
test('every child’s key starts with its parent’s', () => {
  for (const [x, y] of [[5, 9], [4823, 6160], [0, 7]]) {
    for (const dx of [0, 1]) for (const dy of [0, 1]) {
      assert.equal(quadkey(15, 2 * x + dx, 2 * y + dy).slice(0, 14), quadkey(14, x, y));
    }
  }
});
```

```ts solution
function quadkey(z: number, x: number, y: number): string {
  let key = '';
  for (let level = z - 1; level >= 0; level -= 1) {
    key += String(((x >> level) & 1) + 2 * ((y >> level) & 1));
  }
  return key;
}
```

```ts wrong | Swaps the column bit and the row bit
function quadkey(z: number, x: number, y: number): string {
  let key = '';
  for (let level = z - 1; level >= 0; level -= 1) {
    key += String(((y >> level) & 1) + 2 * ((x >> level) & 1));
  }
  return key;
}
```

hint: The bit of `x` at a level says left or right. The bit of `y` says top or bottom, and is worth 2.
hint: Start with the highest bit, `z - 1`: it is the choice made at zoom 1.
why: Tiles of one area share a prefix, so a store sorted by key keeps them together, the same property that makes a geohash useful.

## code | customize | Recompute the crossings of one cell
see: traffic

A car jam changes the weights of some roads. The overlay only has to **customize** the cell they are in. Write `customize(cell, boundary, edges)`. `cell` lists the nodes inside the cell, `boundary` the ones with a road leading out, and `edges` every road of the map as `[from, to, seconds]`, one way.

Return the fastest time for every ordered pair of different boundary nodes, keyed `'a>b'`, **staying inside the cell**. Leave out a pair with no way through.

```ts setup
type Edge = [number, number, number];
// Cell: 1, 2, 3, 4. Node 9 is outside it. 1, 3 and 4 are on the boundary.
const cell = [1, 2, 3, 4];
const boundary = [1, 3, 4];
const calm: Edge[] = [
  [1, 2, 20], [2, 3, 20], [2, 1, 20], [3, 2, 20], [1, 3, 90],
  [3, 4, 15],
  [1, 9, 5], [9, 3, 5],
];
const jam: Edge[] = calm.map(([a, b, s]) => (a === 2 && b === 3 ? [a, b, 120] : [a, b, s]));
```

```ts starter
function customize(cell: number[], boundary: number[], edges: Edge[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [a, b, s] of edges) {
    if (boundary.includes(a) && boundary.includes(b)) out[`${a}>${b}`] = s;
  }
  return out;
}
```

```ts tests
test('a crossing is the fastest path, not only a direct road', () => {
  assert.equal(customize(cell, boundary, calm)['1>3'], 40);
  assert.equal(customize(cell, boundary, calm)['1>4'], 55);
});
test('the path stays inside the cell', () => {
  assert.notEqual(customize(cell, boundary, calm)['1>3'], 10, 'the way through node 9 leaves the cell; the overlay covers it at another level of the query');
});
test('one way roads stay one way, and impossible pairs are left out', () => {
  const t = customize(cell, boundary, calm);
  assert.equal(t['3>1'], 40);
  assert.equal('4>1' in t, false);
  assert.equal('1>1' in t, false);
});
test('customizing again with the jam gives the new times', () => {
  assert.deepEqual(customize(cell, boundary, jam), { '1>3': 90, '1>4': 105, '3>1': 40, '3>4': 15 });
});
test('the order of the roads in the list does not matter', () => {
  const roads: Edge[] = [[1, 4, 10], [1, 2, 50], [4, 2, 10], [2, 3, 5]];
  assert.equal(customize(cell, [1, 3], roads)['1>3'], 25);
  assert.equal(customize(cell, [1, 3], [...roads].reverse())['1>3'], 25);
});
```

```ts solution
function customize(cell: number[], boundary: number[], edges: Edge[]): Record<string, number> {
  const inside = edges.filter(([a, b]) => cell.includes(a) && cell.includes(b));
  const out: Record<string, number> = {};
  for (const from of boundary) {
    const time = new Map<number, number>([[from, 0]]);
    const done = new Set<number>();
    for (;;) {
      let next: number | undefined;
      for (const [n, t] of time) {
        if (!done.has(n) && (next === undefined || t < (time.get(next) as number))) next = n;
      }
      if (next === undefined) break;
      done.add(next);
      for (const [a, b, s] of inside) {
        const t = (time.get(next) as number) + s;
        if (a === next && t < (time.get(b) ?? Infinity)) time.set(b, t);
      }
    }
    for (const to of boundary) {
      const t = time.get(to);
      if (to !== from && t !== undefined) out[`${from}>${to}`] = t;
    }
  }
  return out;
}
```

```ts wrong | Searches the whole map, so a crossing can leave the cell
function customize(cell: number[], boundary: number[], edges: Edge[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const from of boundary) {
    const time = new Map<number, number>([[from, 0]]);
    for (let round = 0; round < edges.length; round += 1) {
      for (const [a, b, s] of edges) {
        const t = (time.get(a) ?? Infinity) + s;
        if (t < (time.get(b) ?? Infinity)) time.set(b, t);
      }
    }
    for (const to of boundary) {
      const t = time.get(to);
      if (to !== from && t !== undefined) out[`${from}>${to}`] = t;
    }
  }
  return out;
}
```

hint: Throw away every edge with an end outside the cell before you search.
hint: Run Dijkstra once from each boundary node. A cell is small, so picking the next node with a plain loop is fine.
why: The work depends on the size of the cell, not of the map. That is why the chapter's overlay absorbed a jam in about 2 ms while the hierarchy had to be rebuilt.

## code | eta | Forecast the drive from typical and live speeds
see: eta

A route is a list of segments. Write `travelMinutes(route, depart, typical, live)`. Drive the segments in order, starting at minute `depart`. For each one, the speed in km/h is

`typical(i, t) × (live[i] / typical(i, depart)) ^ w`, with `w = e^(−(t − depart) / 15)`

where `t` is the minute at which the car **reaches** that segment. `typical(i, t)` is segment `i`'s usual speed at minute `t`, `live[i]` its speed now, and `route[i]` its length in km. Return the total minutes.

```ts setup
type Typical = (segment: number, minute: number) => number;
// A motorway of 1 km pieces: usually 60 km/h until minute 20, then a rush at 30 km/h.
const road = Array.from({ length: 40 }, () => 1);
const usual: Typical = (_, t) => (t < 20 ? 60 : 30);
```

```ts starter
function travelMinutes(route: number[], depart: number, typical: Typical, live: number[]): number {
  return route.reduce((sum, km, i) => sum + (km / live[i]) * 60, 0);
}
```

```ts tests
test('a normal day follows the typical pattern at the time the car gets there', () => {
  // 20 pieces in 20 minutes, then 20 pieces at 2 minutes each
  assert.close(travelMinutes(road, 0, usual, road.map(() => 60)), 60, 1e-9);
});
test('departing later meets the rush from the start', () => {
  assert.close(travelMinutes(road, 30, usual, road.map(() => 30)), 80, 1e-9);
});
test('a slow segment near the start is believed almost completely', () => {
  assert.close(travelMinutes([1], 0, () => 60, [20]), 3, 1e-9);
  assert.close(travelMinutes([1], 480, () => 60, [20]), 3, 1e-9, 'at 08:00 as well: the fading counts minutes since departure, not since midnight');
});
test('far ahead, the live speed is all but forgotten', () => {
  const route = [90, 1];
  const live = [60, 6];
  const minutes = travelMinutes(route, 0, () => 60, live);
  assert.close(minutes, 91, 0.02, 'a jam seen now on a road 90 minutes away should have faded');
});
test('a quarter of an hour ahead, the live speed has faded by the formula', () => {
  // w = e^-1 at minute 15, so the last kilometer takes 4^w minutes
  assert.close(travelMinutes([15, 1], 0, () => 60, [60, 15]), 15 + 4 ** Math.exp(-1), 1e-9);
});
test('every segment has a typical speed of its own', () => {
  const streetThenMotorway: Typical = (i) => (i === 0 ? 30 : 120);
  assert.close(travelMinutes([5, 10], 0, streetThenMotorway, [30, 120]), 15, 1e-9, '10 minutes in the street and 5 on the motorway');
});
```

```ts solution
function travelMinutes(route: number[], depart: number, typical: Typical, live: number[]): number {
  let t = depart;
  route.forEach((km, i) => {
    const w = Math.exp(-(t - depart) / 15);
    const speed = typical(i, t) * (live[i] / typical(i, depart)) ** w;
    t += (km / speed) * 60;
  });
  return t - depart;
}
```

```ts wrong | Looks up every typical speed at the departure time
function travelMinutes(route: number[], depart: number, typical: Typical, live: number[]): number {
  let t = depart;
  route.forEach((km, i) => {
    const w = Math.exp(-(t - depart) / 15);
    const speed = typical(i, depart) * (live[i] / typical(i, depart)) ** w;
    t += (km / speed) * 60;
  });
  return t - depart;
}
```

```ts wrong | Never lets today's difference fade
function travelMinutes(route: number[], depart: number, typical: Typical, live: number[]): number {
  let t = depart;
  route.forEach((km, i) => {
    const speed = typical(i, t) * (live[i] / typical(i, depart));
    t += (km / speed) * 60;
  });
  return t - depart;
}
```

```ts wrong | Fades with the clock time instead of the time since departure
function travelMinutes(route: number[], depart: number, typical: Typical, live: number[]): number {
  let t = depart;
  route.forEach((km, i) => {
    const w = Math.exp(-t / 15);
    const speed = typical(i, t) * (live[i] / typical(i, depart)) ** w;
    t += (km / speed) * 60;
  });
  return t - depart;
}
```

hint: Keep a clock. Each segment moves it forward, and the next segment is looked up at the new time.
why: Live speeds say how today differs; the typical pattern says how the morning will go. In the chapter's test the combination had a mean error of 4.5% against 11.9% for today's speeds alone.

## number | storage | Size the image tiles to zoom 16
see: estimates

Product asks what it would cost to stop rendering image tiles in advance at zoom 16 instead of 18. Use the chapter's assumptions: 30% of tiles show anything, and an image is 20 KB (1 TB = 10^12 bytes).

field: Tiles at zooms 0 to 16, all of them, in billions || 5.73 || 1% || billion
field: Storage for the ones that show anything, in TB || 34.4 || 2% || TB

hint: Zoom z has 4^z tiles. Add the levels from 0 to 16.
why: Two levels fewer is one sixteenth of the storage, 34 TB against 550, because each level is four times the one above. The deepest levels can be rendered when first asked for.
