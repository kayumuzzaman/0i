---
title: Find what is near, and tell friends who moved
minutes: 40
goal: Encode a geohash, search the right cells without missing places across an edge, and push a moving friend only to those who should see it.
---
Two features on one map. One turns a circle into a few lookups in a sorted index. The other has nothing to search at all.

## code | encode | Name the cell
see: geohash

Write `encode(lat, lon, length)`, the geohash of a point. Halve longitude, then latitude, then longitude again. Each halving gives one bit: 1 for the upper half (a point exactly on the middle counts as upper). Every five bits are one character of `BASE32`.

```ts setup
const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
```

```ts starter
function encode(lat: number, lon: number, length: number): string {
  return '';
}
```

```ts tests
test("the chapter's point is in spp5e", () => {
  assert.equal(encode(40, 10, 5), 'spp5e');
});
test('one character is five halvings', () => {
  assert.equal(encode(40, 10, 1), 's');
});
test('a longer name starts with the shorter one', () => {
  assert.equal(encode(23.78, 90.4, 8).slice(0, 4), encode(23.78, 90.4, 4));
  assert.equal(encode(23.78, 90.4, 8).length, 8);
});
test('the far corners', () => {
  assert.equal(encode(-90, -180, 3), '000');
  assert.equal(encode(90, 180, 3), 'zzz');
});
test('a point exactly on the middle belongs to the upper half', () => {
  assert.equal(encode(0, 0, 5), 's0000', 'the first two halvings, at longitude 0 and latitude 0, both give 1');
});
```

```ts solution
function encode(lat: number, lon: number, length: number): string {
  const range = [[-180, 180], [-90, 90]];
  const point = [lon, lat];
  let out = '';
  let value = 0;
  for (let bit = 0; out.length < length; bit += 1) {
    const axis = bit % 2;
    const mid = (range[axis][0] + range[axis][1]) / 2;
    const upper = point[axis] >= mid ? 1 : 0;
    range[axis][upper ? 0 : 1] = mid;
    value = value * 2 + upper;
    if (bit % 5 === 4) { out += BASE32[value]; value = 0; }
  }
  return out;
}
```

```ts wrong | Starts with latitude
function encode(lat: number, lon: number, length: number): string {
  const range = [[-90, 90], [-180, 180]];
  const point = [lat, lon];
  let out = '';
  let value = 0;
  for (let bit = 0; out.length < length; bit += 1) {
    const axis = bit % 2;
    const mid = (range[axis][0] + range[axis][1]) / 2;
    const upper = point[axis] >= mid ? 1 : 0;
    range[axis][upper ? 0 : 1] = mid;
    value = value * 2 + upper;
    if (bit % 5 === 4) { out += BASE32[value]; value = 0; }
  }
  return out;
}
```

```ts wrong | Puts a point on the line in the lower half
function encode(lat: number, lon: number, length: number): string {
  const range = [[-180, 180], [-90, 90]];
  const point = [lon, lat];
  let out = '';
  let value = 0;
  for (let bit = 0; out.length < length; bit += 1) {
    const axis = bit % 2;
    const mid = (range[axis][0] + range[axis][1]) / 2;
    const upper = point[axis] > mid ? 1 : 0;
    range[axis][upper ? 0 : 1] = mid;
    value = value * 2 + upper;
    if (bit % 5 === 4) { out += BASE32[value]; value = 0; }
  }
  return out;
}
```

hint: Keep a low and a high bound for each axis, and move one of them to the middle at every step.
hint: Bit number 0, 2, 4 … is longitude.
why: The name is the address of a cell, and every longer name is a smaller cell inside it. That is why a prefix in a sorted index is a place on the map.

## code | search | Do not miss the café across the line
see: indexes

This search looks only in the cell containing the point, so it misses places just across an edge. Fix `nearby(x, y, radius)`: return the ids of all places within `radius`, nearest first.

The map here is flat, in meters, with square cells 1,000 m wide. `cell(cx, cy)` returns the places of one cell and counts the lookup. Use as few lookups as the radius needs: only cells that the square around the circle touches.

```ts setup
type Place = { id: string; x: number; y: number };
const SIZE = 1000;
const random = seeded(89);
const PLACES: Place[] = Array.from({ length: 4000 }, (_, i) => ({ id: `p${i}`, x: random() * 10000, y: random() * 10000 }));
let lookups = 0;
function cell(cx: number, cy: number): Place[] {
  lookups += 1;
  return PLACES.filter((p) => Math.floor(p.x / SIZE) === cx && Math.floor(p.y / SIZE) === cy);
}
```

```ts starter
function nearby(x: number, y: number, radius: number): string[] {
  return cell(Math.floor(x / SIZE), Math.floor(y / SIZE))
    .filter((p) => Math.hypot(p.x - x, p.y - y) <= radius)
    .map((p) => p.id);
}
```

```ts tests
const scan = (x: number, y: number, r: number) =>
  PLACES.map((p) => ({ id: p.id, d: Math.hypot(p.x - x, p.y - y) })).filter((p) => p.d <= r).sort((a, b) => a.d - b.d).map((p) => p.id);
test('it agrees with a full scan near the corner of a cell', () => {
  assert.deepEqual(nearby(4990, 5010, 600), scan(4990, 5010, 600));
});
test('it agrees with a full scan for a radius wider than a cell', () => {
  assert.deepEqual(nearby(3500, 6500, 2300), scan(3500, 6500, 2300));
});
test('a small circle in the middle of a cell needs one lookup', () => {
  lookups = 0;
  nearby(2500, 2500, 100);
  assert.equal(lookups, 1);
});
test('a small circle on a corner needs four', () => {
  lookups = 0;
  nearby(3000, 3000, 100);
  assert.equal(lookups, 4);
});
```

```ts solution
function nearby(x: number, y: number, radius: number): string[] {
  const found: { id: string; d: number }[] = [];
  for (let cx = Math.floor((x - radius) / SIZE); cx <= Math.floor((x + radius) / SIZE); cx += 1) {
    for (let cy = Math.floor((y - radius) / SIZE); cy <= Math.floor((y + radius) / SIZE); cy += 1) {
      for (const p of cell(cx, cy)) {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d <= radius) found.push({ id: p.id, d });
      }
    }
  }
  return found.sort((a, b) => a.d - b.d).map((p) => p.id);
}
```

```ts wrong | Always reads nine cells, which is too many for a small circle and too few for a large one
function nearby(x: number, y: number, radius: number): string[] {
  const found: { id: string; d: number }[] = [];
  for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) {
    for (const p of cell(Math.floor(x / SIZE) + dx, Math.floor(y / SIZE) + dy)) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= radius) found.push({ id: p.id, d });
    }
  }
  return found.sort((a, b) => a.d - b.d).map((p) => p.id);
}
```

hint: The square around the circle runs from `x - radius` to `x + radius`, and the same for `y`.
hint: Turn both ends into cell numbers and loop over every cell between them.
why: Choosing cells from the circle itself is the covering of the chapter: a few more or fewer lookups, and no place missed.

## code | friends | Push a move to the right people
see: live

Write `deliver(update, friends, positions, now)`, run when a location update is published. Return the ids of the users who receive it, in alphabetical order. A friend receives it if **both** have sharing on, the friend has a position no older than 600 seconds, and they are at most 8,000 m apart. The chapter checks sharing when a server subscribes to a channel and again on every delivery. Here one function stands in for the whole path, so it checks sharing too.

There is no starter code: write it from the rules above. The checks call `deliver`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Update = { user: string; x: number; y: number };            // meters
type Position = { x: number; y: number; at: number; sharing: boolean };   // at: seconds
```

```ts starter
// There is no starter code. Write deliver(update: Update, friends: string[], positions: Map<string, Position>, now: number): string[].
```

```ts tests
const at = (x: number, sharing = true, seen = 1000): Position => ({ x, y: 0, at: seen, sharing });
const positions = new Map([['ana', at(0)], ['ben', at(1800)], ['chi', at(12000)], ['dev', at(500, false)], ['eli', at(100, true, 100)]]);
const move: Update = { user: 'ana', x: 0, y: 0 };
const friends = ['dev', 'chi', 'ben', 'eli', 'fay'];
test('only a near, recent friend who also shares receives it', () => {
  assert.deepEqual(deliver(move, friends, positions, 1000), ['ben']);
});
test('a user who stops sharing sends to nobody', () => {
  const hidden = new Map(positions).set('ana', at(0, false));
  assert.deepEqual(deliver(move, friends, hidden, 1000), []);
});
test('after ten quiet minutes a friend has expired', () => {
  assert.deepEqual(deliver(move, friends, positions, 1601), []);
});
test('the distance is measured from where the user is now', () => {
  assert.deepEqual(deliver({ user: 'ana', x: 13000, y: 0 }, friends, positions, 1000), ['chi'], 'the update says where Ana is; her stored position is the one before it');
});
test('distance is a straight line, and both limits are included', () => {
  const place = (x: number, y: number, seen: number): Position => ({ x, y, at: seen, sharing: true });
  const around = new Map([['ana', place(0, 0, 1000)], ['zoe', place(8000, 0, 1000)], ['gus', place(0, 100, 400)], ['max', place(7000, 7000, 1000)]]);
  assert.deepEqual(deliver(move, ['zoe', 'max', 'gus'], around, 1000), ['gus', 'zoe'], 'exactly 8,000 m and exactly 600 s still count, 7,000 m east and 7,000 m north is 9,899 m, and the order is alphabetical');
});
```

```ts solution
function deliver(update: Update, friends: string[], positions: Map<string, Position>, now: number): string[] {
  if (!positions.get(update.user)?.sharing) return [];
  return friends.filter((f) => {
    const p = positions.get(f);
    return p !== undefined && p.sharing && now - p.at <= 600 && Math.hypot(p.x - update.x, p.y - update.y) <= 8000;
  }).sort();
}
```

```ts wrong | Checks distance but not whether the friend shares back
function deliver(update: Update, friends: string[], positions: Map<string, Position>, now: number): string[] {
  return friends.filter((f) => {
    const p = positions.get(f);
    return p !== undefined && now - p.at <= 600 && Math.hypot(p.x - update.x, p.y - update.y) <= 8000;
  }).sort();
}
```

```ts wrong | Measures from the position the user had before the update
function deliver(update: Update, friends: string[], positions: Map<string, Position>, now: number): string[] {
  const from = positions.get(update.user);
  if (!from?.sharing) return [];
  return friends.filter((f) => {
    const p = positions.get(f);
    return p !== undefined && p.sharing && now - p.at <= 600 && Math.hypot(p.x - from.x, p.y - from.y) <= 8000;
  }).sort();
}
```

```ts wrong | Sends the update to every friend, near or far
function deliver(update: Update, friends: string[], positions: Map<string, Position>, now: number): string[] {
  return friends;
}
```

hint: Check the sender once, then filter the friends.
why: The distance is checked where the recipient's position is known, expiry removes silent phones without any cleanup job, and opt-in on both sides is a requirement, not a filter to add later.
