---
title: Build a consistent hash ring
minutes: 35
goal: Measure how many keys move when a cluster grows, then build the ring that keeps that number small and split a key that is too hot for one shard.
viz: ring
---
A cache cluster has ten servers and is about to get an eleventh. The question that decides how the night goes is how many keys change server when that happens. You will measure the obvious scheme, replace it, and then fix the one problem that no placement scheme can fix.

Try the ring below first: add a server and watch which keys change color.

## code | count-moves | Measure how many keys move
see: rebalancing

Write `movedShare(keys, before, after)`. It returns the fraction of keys, from 0 to 1, whose server changes when the cluster goes from `before` servers to `after` servers and each key goes to server `hash(key) % servers`.

The function `hash` is given. It turns a string into a whole number between 0 and 4,294,967,295.

```ts setup
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 16; h = Math.imul(h, 2246822507);
  h ^= h >>> 13; h = Math.imul(h, 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
```

```ts starter
function movedShare(keys: string[], before: number, after: number): number {
  // Count the keys whose server is different, then divide.
  return 0;
}
```

```ts tests
const keys = Array.from({ length: 20000 }, (_, i) => `photo:${i}`);
test('no key moves when the cluster does not change', () => {
  assert.equal(movedShare(keys, 10, 10), 0);
});
test('going from 10 to 11 servers moves about 91% of the keys', () => {
  assert.close(movedShare(keys, 10, 11), 0.909, 0.01);
});
test('doubling from 8 to 16 moves about half', () => {
  assert.close(movedShare(keys, 8, 16), 0.5, 0.01);
});
```

```ts solution
function movedShare(keys: string[], before: number, after: number): number {
  let moved = 0;
  for (const key of keys) {
    const h = hash(key);
    if (h % before !== h % after) moved += 1;
  }
  return moved / keys.length;
}
```

```ts wrong | Reports the share the new servers should take, not the share that moves
function movedShare(keys: string[], before: number, after: number): number {
  return (after - before) / after;
}
```

hint: Hash each key once, then compare the two remainders.
hint: Return `moved / keys.length`, so that the answer is a share and not a count.
why: Nine keys in ten change server to add one tenth more capacity. For a cache, that is nearly every lookup missing at the same moment, with the database behind it taking the full load.

## code | ring | Put servers and keys on a ring
see: consistent-hashing

Write the class `Ring`. The constructor takes a list of server names and the number of `points` (virtual nodes) each server gets. The point number `i` of server `name` sits at `hash(name + "#" + i)`.

`ownerOf(key)` returns the server that owns the first point at or after `hash(key)`. If there is no such point, the ring wraps round to the first point.

```ts setup
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 16; h = Math.imul(h, 2246822507);
  h ^= h >>> 13; h = Math.imul(h, 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
```

```ts starter
class Ring {
  private points: { at: number; server: string }[] = [];

  constructor(servers: string[], pointsPerServer: number) {
    // Add every point of every server, then sort by position.
  }

  ownerOf(key: string): string {
    return '';
  }
}
```

```ts tests
const names = (n: number) => Array.from({ length: n }, (_, i) => `cache-${i}`);
const keys = Array.from({ length: 20000 }, (_, i) => `photo:${i}`);
const share = (ring: Ring, server: string) => keys.filter((k) => ring.ownerOf(k) === server).length / keys.length;

test('a ring with one server gives it every key', () => {
  const ring = new Ring(['only'], 1);
  assert.ok(keys.every((k) => ring.ownerOf(k) === 'only'), 'a key past the last point must wrap round to the first');
});
test('the owner is the next point clockwise', () => {
  const ring = new Ring(names(3), 1);
  const points = names(3).map((s) => ({ s, at: hash(`${s}#0`) })).sort((a, b) => a.at - b.at);
  for (const k of keys.slice(0, 500)) {
    const expected = points.find((p) => p.at >= hash(k)) ?? points[0];
    assert.equal(ring.ownerOf(k), expected.s, `owner of ${k}`);
  }
  for (const s of names(3)) assert.equal(ring.ownerOf(`${s}#0`), s, 'a key that lands exactly on a point belongs to that point: at or after, not only after');
});
test('an eleventh server takes about its fair share, and only it gains keys', () => {
  const before = new Ring(names(10), 200);
  const after = new Ring(names(11), 200);
  const moved = keys.filter((k) => before.ownerOf(k) !== after.ownerOf(k));
  assert.close(moved.length / keys.length, 1 / 11, 0.03, 'share of keys that moved');
  assert.ok(moved.every((k) => after.ownerOf(k) === 'cache-10'), 'a key moved between two old servers');
});
test('200 points per server keep the largest share close to fair', () => {
  const ring = new Ring(names(10), 200);
  assert.ok(Math.max(...names(10).map((s) => share(ring, s))) < 0.13, 'one server owns far more than a tenth');
});
```

```ts solution
class Ring {
  private points: { at: number; server: string }[] = [];

  constructor(servers: string[], pointsPerServer: number) {
    for (const server of servers) {
      for (let i = 0; i < pointsPerServer; i += 1) this.points.push({ at: hash(`${server}#${i}`), server });
    }
    this.points.sort((a, b) => a.at - b.at);
  }

  ownerOf(key: string): string {
    const h = hash(key);
    let low = 0;
    let high = this.points.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (this.points[mid].at < h) low = mid + 1;
      else high = mid;
    }
    return this.points[low % this.points.length].server;
  }
}
```

```ts wrong | Forgets that the ring wraps round after the last point
class Ring {
  private points: { at: number; server: string }[] = [];
  constructor(servers: string[], pointsPerServer: number) {
    for (const server of servers) for (let i = 0; i < pointsPerServer; i += 1) this.points.push({ at: hash(`${server}#${i}`), server });
    this.points.sort((a, b) => a.at - b.at);
  }
  ownerOf(key: string): string {
    const h = hash(key);
    return this.points.find((p) => p.at >= h)?.server ?? '';
  }
}
```

```ts wrong | Uses one point per server whatever was asked for
class Ring {
  private points: { at: number; server: string }[] = [];
  constructor(servers: string[], pointsPerServer: number) {
    for (const server of servers) this.points.push({ at: hash(`${server}#0`), server });
    this.points.sort((a, b) => a.at - b.at);
  }
  ownerOf(key: string): string {
    const h = hash(key);
    return (this.points.find((p) => p.at >= h) ?? this.points[0]).server;
  }
}
```

```ts wrong | Skips a point that sits exactly where the key does
class Ring {
  private points: { at: number; server: string }[] = [];
  constructor(servers: string[], pointsPerServer: number) {
    for (const s of servers) for (let i = 0; i < pointsPerServer; i++) this.points.push({ at: hash(`${s}#${i}`), server: s });
    this.points.sort((a, b) => a.at - b.at);
  }
  ownerOf(key: string): string { const h = hash(key); return (this.points.find((p) => p.at > h) ?? this.points[0]).server; }
}
```

hint: Keep one sorted array of points. JavaScript sorts numbers as text unless you pass a comparison function.
hint: `find` works for a small ring. With 2,000 points and 20,000 keys, a binary search is quicker: find the first point whose position is not below the key's hash.
hint: Taking the found index modulo the number of points handles the wrap.
why: Only the arcs in front of the new server's points change owner, so the moved share is about 1 in 11 and no key shuffles between old servers. Many points per server do two jobs: they even out the shares, and they spread a failed server's load over many neighbors instead of one.

## number | expected-moves | Predict before you run
see: consistent-hashing

A cache holds 60 million keys on 24 servers, placed on a ring with plenty of virtual nodes. You add one server.

field: Keys that move with consistent hashing || 2400000 || 3% || keys
field: Keys that would move with `hash % servers` || 57600000 || 3% || keys

hint: With consistent hashing, the new server takes an equal share: one part in 25.
hint: With the remainder, a key stays only when both remainders agree. Going from N to N + 1 servers, that happens for about one key in N + 1.
why: The two numbers add up to all the keys: the remainder keeps one key in 25 where it was, and the ring moves one key in 25. The gap between 2.4 million and 57.6 million misses is the difference between a quiet evening and an outage.

## code | hot-key | Split a key that is too hot
see: hot-keys

A celebrity's post is one key, so the ring puts all of its traffic on one server. Adding servers does not help. Spread the counter over ten sub-keys, `post:871#0` to `post:871#9`.

Finish `add` and `total`. `add` writes to one sub-key chosen with the given `random` function, which returns a number from 0 up to 1. `total` reads every sub-key and adds them up. Only keys in `hot` are split. Every other key keeps its plain name, so its reads stay cheap.

```ts setup
class Store {
  values = new Map<string, number>();
  reads = 0;
  incr(key: string, by: number) { this.values.set(key, (this.values.get(key) ?? 0) + by); }
  get(key: string): number { this.reads += 1; return this.values.get(key) ?? 0; }
}
const PARTS = 10;
```

```ts starter
class Counter {
  constructor(private store: Store, private hot: Set<string>, private random: () => number) {}

  add(key: string, by = 1) {
    this.store.incr(key, by);
  }

  total(key: string): number {
    return this.store.get(key);
  }
}
```

```ts tests
test('a hot key is spread evenly over its ten parts', () => {
  const store = new Store();
  const counter = new Counter(store, new Set(['post:871']), seeded(7));
  for (let i = 0; i < 10000; i += 1) counter.add('post:871');
  const parts = [...store.values.keys()].sort();
  assert.deepEqual(parts, Array.from({ length: PARTS }, (_, i) => `post:871#${i}`));
  assert.ok(Math.max(...store.values.values()) < 1200, 'one part still takes far more than a tenth of the writes');
});
test('total adds the parts back together', () => {
  const store = new Store();
  const counter = new Counter(store, new Set(['post:871']), seeded(7));
  for (let i = 0; i < 1234; i += 1) counter.add('post:871');
  assert.equal(counter.total('post:871'), 1234);
});
test('an ordinary key still costs one read', () => {
  const store = new Store();
  const counter = new Counter(store, new Set(['post:871']), seeded(7));
  counter.add('post:5', 3);
  assert.equal(counter.total('post:5'), 3);
  assert.equal(store.reads, 1, 'reads for an ordinary key');
  assert.deepEqual([...store.values.keys()], ['post:5']);
});
```

```ts solution
class Counter {
  constructor(private store: Store, private hot: Set<string>, private random: () => number) {}

  add(key: string, by = 1) {
    const name = this.hot.has(key) ? `${key}#${Math.floor(this.random() * PARTS)}` : key;
    this.store.incr(name, by);
  }

  total(key: string): number {
    if (!this.hot.has(key)) return this.store.get(key);
    let sum = 0;
    for (let i = 0; i < PARTS; i += 1) sum += this.store.get(`${key}#${i}`);
    return sum;
  }
}
```

```ts wrong | Splits every key, so all reads cost ten times more
class Counter {
  constructor(private store: Store, private hot: Set<string>, private random: () => number) {}
  add(key: string, by = 1) { this.store.incr(`${key}#${Math.floor(this.random() * PARTS)}`, by); }
  total(key: string): number {
    let sum = 0;
    for (let i = 0; i < PARTS; i += 1) sum += this.store.get(`${key}#${i}`);
    return sum;
  }
}
```

```ts wrong | Reads one part and forgets the other nine
class Counter {
  constructor(private store: Store, private hot: Set<string>, private random: () => number) {}
  add(key: string, by = 1) { this.store.incr(this.hot.has(key) ? `${key}#${Math.floor(this.random() * PARTS)}` : key, by); }
  total(key: string): number { return this.store.get(this.hot.has(key) ? `${key}#0` : key); }
}
```

hint: `Math.floor(this.random() * PARTS)` gives a whole number from 0 to 9.
hint: In `total`, return early for keys that are not in `hot`.
why: Splitting trades write load for read work: writes land on ten servers and a read must now visit all ten. That is why it is done only for keys known to be hot, never for all of them.
