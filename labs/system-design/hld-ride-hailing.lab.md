---
title: Dispatch a car without promising it twice
minutes: 40
goal: Fix a nearest-driver search that stops too early, match waiting riders together, and survive retries and races when a driver is claimed.
---
It is the end of a concert. Riders are waiting, drivers are scarce, apps are retrying over a crowded network, and support reports two riders who were both told car d235 was theirs.

## code | rings | Fix a search that stops too early
see: locations

`nearest(x, y, k)` searches rings of 500 m cells outward and returns the ids of the `k` nearest drivers. It stops as soon as it has found `k`, so it sometimes returns a driver farther away than one in the next ring. Fix the stop rule, without reading every driver.

`ring(cx, cy, r)` returns the drivers in the cells at ring `r` around cell `(cx, cy)`: ring 0 is that cell, ring 1 the eight around it.

```ts setup
type Driver = { id: string; x: number; y: number };
const SIZE = 500;
const random = seeded(90);
const DRIVERS: Driver[] = Array.from({ length: 600 }, (_, i) => ({ id: `d${i}`, x: random() * 20000, y: random() * 20000 }));
let examined = 0;
function ring(cx: number, cy: number, r: number): Driver[] {
  const found = DRIVERS.filter((d) => Math.max(Math.abs(Math.floor(d.x / SIZE) - cx), Math.abs(Math.floor(d.y / SIZE) - cy)) === r);
  examined += found.length;
  return found;
}
```

```ts starter
function nearest(x: number, y: number, k: number): string[] {
  const found: { id: string; d: number }[] = [];
  for (let r = 0; r < 40 && found.length < k; r += 1) {
    for (const d of ring(Math.floor(x / SIZE), Math.floor(y / SIZE), r)) {
      found.push({ id: d.id, d: Math.hypot(d.x - x, d.y - y) });
    }
  }
  return found.sort((a, b) => a.d - b.d).slice(0, k).map((f) => f.id);
}
```

```ts tests
const scan = (x: number, y: number, k: number) =>
  DRIVERS.map((d) => ({ id: d.id, d: Math.hypot(d.x - x, d.y - y) })).sort((a, b) => a.d - b.d).slice(0, k).map((d) => d.id);
test('it agrees with a full scan from 200 places', () => {
  const at = seeded(7);
  for (let i = 0; i < 200; i += 1) {
    const x = at() * 20000, y = at() * 20000;
    assert.deepEqual(nearest(x, y, 5), scan(x, y, 5), `from (${Math.round(x)}, ${Math.round(y)})`);
  }
});
test('it still reads only a small part of the city', () => {
  examined = 0;
  nearest(10230, 10180, 5);
  assert.ok(examined < 200, `examined ${examined} drivers`);
});
test('searching one ring more than needed to find k is not a rule either', () => {
  assert.deepEqual(nearest(2045, 19430, 1), scan(2045, 19430, 1), 'the first driver found sits in a far corner, and a closer one is two rings out');
  const at = seeded(7);
  for (let i = 0; i < 100; i += 1) {
    const x = at() * 20000, y = at() * 20000;
    assert.deepEqual(nearest(x, y, 40), scan(x, y, 40), `the 40 nearest from (${Math.round(x)}, ${Math.round(y)}): compare distances, do not count rings`);
  }
});
```

```ts solution
function nearest(x: number, y: number, k: number): string[] {
  const found: { id: string; d: number }[] = [];
  for (let r = 0; r < 40; r += 1) {
    for (const d of ring(Math.floor(x / SIZE), Math.floor(y / SIZE), r)) {
      found.push({ id: d.id, d: Math.hypot(d.x - x, d.y - y) });
    }
    found.sort((a, b) => a.d - b.d);
    // Nothing in a ring not yet searched can be closer than r * SIZE.
    if (found.length >= k && found[k - 1].d <= r * SIZE) break;
  }
  return found.slice(0, k).map((f) => f.id);
}
```

```ts wrong | Counts the ring just searched as one ring wider than it is, so it stops too early
function nearest(x: number, y: number, k: number): string[] {
  const found: { id: string; d: number }[] = [];
  for (let r = 0; r < 40; r += 1) {
    for (const d of ring(Math.floor(x / SIZE), Math.floor(y / SIZE), r)) found.push({ id: d.id, d: Math.hypot(d.x - x, d.y - y) });
    found.sort((a, b) => a.d - b.d);
    if (found.length >= k && found[k - 1].d <= (r + 1) * SIZE) break;
  }
  return found.slice(0, k).map((f) => f.id);
}
```

```ts wrong | Searches one extra ring after finding k, and trusts that to be enough
function nearest(x: number, y: number, k: number): string[] {
  const found: { id: string; d: number }[] = [];
  let enoughAt = Infinity;
  for (let r = 0; r < 40 && r <= enoughAt + 1; r += 1) {
    for (const d of ring(Math.floor(x / SIZE), Math.floor(y / SIZE), r)) {
      found.push({ id: d.id, d: Math.hypot(d.x - x, d.y - y) });
    }
    if (found.length >= k) enoughAt = Math.min(enoughAt, r);
  }
  return found.sort((a, b) => a.d - b.d).slice(0, k).map((f) => f.id);
}
```

hint: Think about how close a driver in the next, unsearched ring could possibly be.
hint: After searching ring `r`, every unsearched driver is at least `r * SIZE` meters away. Stop when the `k`th nearest found is within that.
why: A driver just across a cell edge is nearer than one in the far corner of a searched cell. The stop rule turns "probably the nearest" into "certainly".

## code | batch | Match everyone waiting together
see: matching

Write `match(minutes)`. `minutes[r][d]` is the pickup time of rider `r` with driver `d`, with at least as many drivers as riders (at most 6 of each). Return, for each rider, the index of their driver, so that no driver is used twice and the **total** time is as small as possible.

```ts starter
function match(minutes: number[][]): number[] {
  // Greedy: each rider in turn takes the nearest free driver.
  const taken = new Set<number>();
  return minutes.map((row) => {
    let best = -1;
    row.forEach((m, d) => { if (!taken.has(d) && (best < 0 || m < row[best])) best = d; });
    taken.add(best);
    return best;
  });
}
```

```ts tests
const total = (m: number[][], pick: number[]) => pick.reduce((sum, d, r) => sum + m[r][d], 0);
test('riders A and B of the chapter cost 3 minutes, not 10', () => {
  assert.deepEqual(match([[1, 2], [1, 9]]), [1, 0]);
});
test('no driver is given to two riders', () => {
  const pick = match([[1, 5, 5], [1, 5, 5], [1, 5, 5]]);
  assert.deepEqual([...pick].sort(), [0, 1, 2]);
});
test('three riders and four drivers', () => {
  const m = [[4, 1, 3, 9], [2, 0, 5, 9], [3, 2, 2, 9]];
  const pick = match(m);
  assert.equal(new Set(pick).size, 3);
  assert.equal(total(m, pick), 5);
});
test('the total counts, not the longest single wait', () => {
  assert.deepEqual(match([[1, 5], [5, 6]]), [0, 1], '1 + 6 is less than 5 + 5');
});
test('four riders and five drivers, where swapping two at a time is not enough', () => {
  const evening = [[3, 7, 3, 8, 3], [5, 7, 5, 7, 7], [3, 2, 7, 1, 2], [5, 5, 4, 7, 6]];
  assert.equal(total(evening, match(evening)), 13);
  const concert = [[7, 3, 6, 6, 2], [1, 3, 5, 1, 8], [3, 8, 1, 1, 9], [6, 4, 3, 9, 8]];
  assert.equal(total(concert, match(concert)), 7);
});
```

```ts solution
function match(minutes: number[][]): number[] {
  let best: number[] = [];
  let bestTotal = Infinity;
  const pick: number[] = [];
  const used = new Set<number>();
  const place = (r: number, sum: number) => {
    if (sum >= bestTotal) return;
    if (r === minutes.length) { best = [...pick]; bestTotal = sum; return; }
    for (let d = 0; d < minutes[r].length; d += 1) {
      if (used.has(d)) continue;
      used.add(d); pick[r] = d;
      place(r + 1, sum + minutes[r][d]);
      used.delete(d);
    }
  };
  place(0, 0);
  return best;
}
```

```ts wrong | Takes the shortest pair first, which is still greedy
function match(minutes: number[][]): number[] {
  const pairs = minutes.flatMap((row, r) => row.map((m, d) => ({ r, d, m }))).sort((a, b) => a.m - b.m);
  const pick: number[] = minutes.map(() => -1);
  const used = new Set<number>();
  for (const p of pairs) if (pick[p.r] < 0 && !used.has(p.d)) { pick[p.r] = p.d; used.add(p.d); }
  return pick;
}
```

```ts wrong | Starts greedy and then swaps pairs of riders while that helps
function match(minutes: number[][]): number[] {
  const taken = new Set<number>();
  const pick = minutes.map((row) => {
    let best = -1;
    row.forEach((m, d) => { if (!taken.has(d) && (best < 0 || m < row[best])) best = d; });
    taken.add(best);
    return best;
  });
  for (let round = 0; round < 20; round += 1) {
    for (let a = 0; a < pick.length; a += 1) for (let b = a + 1; b < pick.length; b += 1) {
      const now = minutes[a][pick[a]] + minutes[b][pick[b]];
      if (minutes[a][pick[b]] + minutes[b][pick[a]] < now) [pick[a], pick[b]] = [pick[b], pick[a]];
    }
  }
  return pick;
}
```

hint: With six riders and six drivers there are only 720 ways. You can try them all.
hint: Give rider 0 a driver, then solve the rest with the drivers that are left.
why: Near capacity every match takes a car somebody else needed. A real matcher solves the same problem for hundreds of riders with the Hungarian method instead of trying every way.

## code | claim | Claim a driver with one operation
see: trips

`dispatch(store, driver, trip)` should return `true` if this trip now holds the driver. It reads "free" and then writes "taken", so two dispatchers both succeed. Fix it using `store.compareAndSet`. A retry for the trip that already holds the driver must also return `true`.

```ts setup
class Store {
  private holder = new Map<string, string>();
  async read(driver: string): Promise<string | null> { await null; return this.holder.get(driver) ?? null; }
  async write(driver: string, trip: string): Promise<void> { await null; this.holder.set(driver, trip); }
  // Atomic: sets the holder to `next` only if it is `expected` (null means free).
  async compareAndSet(driver: string, expected: string | null, next: string): Promise<boolean> {
    await null;
    if ((this.holder.get(driver) ?? null) !== expected) return false;
    this.holder.set(driver, next);
    return true;
  }
}
```

```ts starter
async function dispatch(store: Store, driver: string, trip: string): Promise<boolean> {
  if ((await store.read(driver)) !== null) return false;
  await store.write(driver, trip);
  return true;
}
```

```ts tests
test('two dispatchers at the same moment: one wins', async () => {
  const store = new Store();
  const won = await Promise.all([dispatch(store, 'd235', 't-981'), dispatch(store, 'd235', 't-982')]);
  assert.equal(won.filter(Boolean).length, 1);
});
test('a retried request still holds its driver', async () => {
  const store = new Store();
  assert.equal(await dispatch(store, 'd235', 't-981'), true);
  assert.equal(await dispatch(store, 'd235', 't-981'), true);
  assert.equal(await dispatch(store, 'd235', 't-982'), false);
});
test('a request and its own retry at the same moment both hold the driver', async () => {
  const store = new Store();
  const held = await Promise.all([dispatch(store, 'd235', 't-981'), dispatch(store, 'd235', 't-981')]);
  assert.deepEqual(held, [true, true], 'when the claim fails, ask who holds the driver now, not who held it before');
});
```

```ts solution
async function dispatch(store: Store, driver: string, trip: string): Promise<boolean> {
  if (await store.compareAndSet(driver, null, trip)) return true;
  return (await store.read(driver)) === trip;
}
```

```ts wrong | Claims atomically but turns a retry into a refusal
async function dispatch(store: Store, driver: string, trip: string): Promise<boolean> {
  return store.compareAndSet(driver, null, trip);
}
```

```ts wrong | Looks for its own claim before trying, so a retry that runs at the same time is refused
async function dispatch(store: Store, driver: string, trip: string): Promise<boolean> {
  if ((await store.read(driver)) === trip) return true;
  return store.compareAndSet(driver, null, trip);
}
```

hint: Ask to move the holder from `null` to your trip in one step.
hint: If that fails, the holder might be you.
why: The check and the write are one operation, so there is no gap for another matcher to slip into.

## order | states | Put a trip in order
see: trips

A rider's trip went normally, except that the first driver let the offer expire. Order the states it passed through.

step: requested, then offered to the first driver
step: requested again, the offer having expired
step: offered to the second driver
step: accepted
step: arrived at the pickup
step: in progress
step: completed

hint: An expired offer releases the driver and returns the trip to where matching can try again.
why: Every change is an event applied only in a state that allows it, so a late or repeated message cannot move the trip backward.
