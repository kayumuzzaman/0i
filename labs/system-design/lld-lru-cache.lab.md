---
title: Fix the cache, weigh it, teach it to forget
minutes: 45
goal: Find the pointer bugs in an LRU cache, evict by size instead of count, and repair plain LFU so that it survives a change in what is popular.
---
The photo app keeps thumbnails in a cache. It passes the tests that check stored values, and yet memory grows all night and the hit ratio is poor. Then product asks for two changes.

## code | pointers | Find the bugs the value tests miss
see: lru

This LRU cache has three mistakes. A new key into a full cache must evict exactly the least recently used one, updating a key must evict nothing, and the map and the list must hold the same keys.

`keys()` lists the list from newest to oldest. `mapSize` is the number of entries in the map.

```ts starter
type Entry = { key: string; value: number; newer: Entry; older: Entry };

class Lru {
  private map = new Map<string, Entry>();
  private head = {} as Entry; // sentinel before the newest
  private tail = {} as Entry; // sentinel after the oldest
  private capacity: number;
  constructor(capacity: number) {
    this.capacity = capacity;
    this.head.older = this.tail;
    this.tail.newer = this.head;
  }
  get mapSize() { return this.map.size; }
  get(key: string): number | undefined {
    const node = this.map.get(key);
    return node?.value;
  }
  put(key: string, value: number): void {
    if (this.map.size === this.capacity) {
      const victim = this.tail.newer;
      this.unlink(victim);
    }
    const old = this.map.get(key);
    if (old) this.unlink(old);
    const node = { key, value } as Entry;
    this.map.set(key, node);
    this.link(node);
  }
  keys(): string[] {
    const out: string[] = [];
    for (let n = this.head.older; n !== this.tail; n = n.older) out.push(n.key);
    return out;
  }
  private unlink(n: Entry) { n.newer.older = n.older; n.older.newer = n.newer; }
  private link(n: Entry) { n.older = this.head.older; n.newer = this.head; this.head.older.newer = n; this.head.older = n; }
}
```

```ts tests
const filled = () => { const c = new Lru(3); c.put('a', 1); c.put('b', 2); c.put('c', 3); return c; };
test('reading an entry makes it the newest', () => {
  const c = filled();
  assert.equal(c.get('a'), 1);
  assert.deepEqual(c.keys(), ['a', 'c', 'b']);
});
test('updating a key in a full cache evicts nothing', () => {
  const c = filled();
  c.put('b', 20);
  assert.deepEqual(c.keys(), ['b', 'c', 'a']);
  assert.equal(c.mapSize, 3);
});
test('the victim leaves the map as well as the list', () => {
  const c = filled();
  c.put('d', 4);
  assert.deepEqual(c.keys(), ['d', 'c', 'b']);
  assert.equal(c.mapSize, 3, 'the map still holds the evicted key');
  assert.equal(c.get('a'), undefined);
});
```

```ts solution
type Entry = { key: string; value: number; newer: Entry; older: Entry };

class Lru {
  private map = new Map<string, Entry>();
  private head = {} as Entry;
  private tail = {} as Entry;
  private capacity: number;
  constructor(capacity: number) {
    this.capacity = capacity;
    this.head.older = this.tail;
    this.tail.newer = this.head;
  }
  get mapSize() { return this.map.size; }
  get(key: string): number | undefined {
    const node = this.map.get(key);
    if (node) { this.unlink(node); this.link(node); }
    return node?.value;
  }
  put(key: string, value: number): void {
    const old = this.map.get(key);
    if (old) this.unlink(old);
    else if (this.map.size === this.capacity) {
      const victim = this.tail.newer;
      this.unlink(victim);
      this.map.delete(victim.key);
    }
    const node = { key, value } as Entry;
    this.map.set(key, node);
    this.link(node);
  }
  keys(): string[] {
    const out: string[] = [];
    for (let n = this.head.older; n !== this.tail; n = n.older) out.push(n.key);
    return out;
  }
  private unlink(n: Entry) { n.newer.older = n.older; n.older.newer = n.newer; }
  private link(n: Entry) { n.older = this.head.older; n.newer = this.head; this.head.older.newer = n; this.head.older = n; }
}
```

```ts wrong | Fixes the eviction but leaves reads out of the order
type Entry = { key: string; value: number; newer: Entry; older: Entry };
class Lru {
  private map = new Map<string, Entry>();
  private head = {} as Entry;
  private tail = {} as Entry;
  private capacity: number;
  constructor(capacity: number) {
    this.capacity = capacity;
    this.head.older = this.tail;
    this.tail.newer = this.head;
  }
  get mapSize() { return this.map.size; }
  get(key: string): number | undefined { return this.map.get(key)?.value; }
  put(key: string, value: number): void {
    const old = this.map.get(key);
    if (old) this.unlink(old);
    else if (this.map.size === this.capacity) { const v = this.tail.newer; this.unlink(v); this.map.delete(v.key); }
    const node = { key, value } as Entry;
    this.map.set(key, node);
    this.link(node);
  }
  keys(): string[] { const out: string[] = []; for (let n = this.head.older; n !== this.tail; n = n.older) out.push(n.key); return out; }
  private unlink(n: Entry) { n.newer.older = n.older; n.older.newer = n.newer; }
  private link(n: Entry) { n.older = this.head.older; n.newer = this.head; this.head.older.newer = n; this.head.older = n; }
}
```

hint: A read is a use.
hint: Ask what happens, in order, when `put` is given a key that is already there and the cache is full.
why: All three bugs return correct values for every key the cache holds. Only a test that says which key should be gone can see them.

## code | weighted | Count bytes, not entries
see: extend

Thumbnails differ in size. Write `WeightedLru` with `put(key, weight)`, `has(key)` (which does not count as a use), `touch(key)` and `total`. The weights held never exceed `capacity`. A `put` evicts least recently used entries until the new one fits. An item heavier than the whole capacity is not stored, evicts nothing, and removes any old entry under that key. You may use the insertion order of a `Map`.

```ts starter
class WeightedLru {
  private entries = new Map<string, number>();
  total = 0;
  private capacity: number;
  constructor(capacity: number) {
    this.capacity = capacity;
  }

  has(key: string) { return this.entries.has(key); }
  touch(key: string) {}
  put(key: string, weight: number) {
    this.entries.set(key, weight);
    this.total += weight;
  }
}
```

```ts tests
const held = (c: WeightedLru, keys: string) => [...keys].filter((k) => c.has(k)).join('');
test('one large item can push out several', () => {
  const c = new WeightedLru(10);
  c.put('a', 3); c.put('b', 3); c.put('c', 3); c.put('d', 7);
  assert.equal(held(c, 'abcd'), 'cd');
  assert.equal(c.total, 10);
});
test('a touched entry survives longer', () => {
  const c = new WeightedLru(10);
  c.put('a', 5); c.put('b', 5); c.touch('a'); c.put('c', 5);
  assert.equal(held(c, 'abc'), 'ac');
});
test('replacing an entry does not count its old weight', () => {
  const c = new WeightedLru(10);
  c.put('a', 4); c.put('b', 4); c.put('b', 6);
  assert.equal(held(c, 'ab'), 'ab');
  assert.equal(c.total, 10);
});
test('an item that can never fit evicts nothing', () => {
  const c = new WeightedLru(10);
  c.put('a', 4); c.put('b', 4); c.put('b', 11);
  assert.equal(held(c, 'ab'), 'a');
  assert.equal(c.total, 4);
});
test('touching a key that is not held does nothing', () => {
  const c = new WeightedLru(10);
  c.touch('ghost');
  assert.equal(c.has('ghost'), false);
  assert.equal(c.total, 0);
});
```

```ts solution
class WeightedLru {
  private entries = new Map<string, number>();
  total = 0;
  private capacity: number;
  constructor(capacity: number) {
    this.capacity = capacity;
  }

  has(key: string) { return this.entries.has(key); }
  touch(key: string) {
    const weight = this.entries.get(key);
    if (weight === undefined) return;
    this.entries.delete(key);
    this.entries.set(key, weight);
  }
  put(key: string, weight: number) {
    this.remove(key);
    if (weight > this.capacity) return;
    for (const oldest of this.entries.keys()) {
      if (this.total + weight <= this.capacity) break;
      this.remove(oldest);
    }
    this.entries.set(key, weight);
    this.total += weight;
  }
  private remove(key: string) {
    this.total -= this.entries.get(key) ?? 0;
    this.entries.delete(key);
  }
}
```

```ts wrong | Evicts only one entry, however large the newcomer is
class WeightedLru {
  private entries = new Map<string, number>();
  total = 0;
  private capacity: number;
  constructor(capacity: number) {
    this.capacity = capacity;
  }
  has(key: string) { return this.entries.has(key); }
  touch(key: string) { const w = this.entries.get(key); if (w !== undefined) { this.entries.delete(key); this.entries.set(key, w); } }
  put(key: string, weight: number) {
    this.remove(key);
    if (weight > this.capacity) return;
    if (this.total + weight > this.capacity) this.remove(this.entries.keys().next().value!);
    this.entries.set(key, weight);
    this.total += weight;
  }
  private remove(key: string) { this.total -= this.entries.get(key) ?? 0; this.entries.delete(key); }
}
```

hint: Remove the old entry for the key first. Then check whether the new one can fit at all.
why: With weights, one `put` can do several evictions, so the cost is constant for each entry evicted and no longer for each call.

## code | aging | Teach LFU to forget
see: policy

Plain LFU collapses when the popular set moves. Write `request(key)`: return `true` on a hit, `false` on a miss, and on a miss store the key, evicting first if full. The victim has the lowest count, and among equals the oldest use. A new entry has count 1 and a hit adds 1. After every `window`-th request, halve every count, rounding down. Speed does not matter here: a search for the victim is fine.

```ts starter
class AgingLfu {
  private entries = new Map<string, number>(); // key -> count, least recently used first
  private capacity: number;
  private window: number;
  constructor(capacity: number, window: number) {
    this.capacity = capacity;
    this.window = window;
  }

  request(key: string): boolean {
    return false;
  }
}
```

```ts tests
test('the least used goes first, and among equals the oldest use', () => {
  const c = new AgingLfu(3, 1000);
  for (const k of ['a', 'b', 'c', 'b', 'a', 'd']) c.request(k);
  assert.ok(c.request('a') && c.request('b') && c.request('d'), 'c had the lowest count');
  const e = new AgingLfu(2, 1000);
  for (const k of ['a', 'b', 'a', 'b', 'c']) e.request(k);
  assert.ok(e.request('b'), 'a and b were tied, and a was used longer ago');
});
test('counts are halved after every window', () => {
  const c = new AgingLfu(2, 6);
  for (const k of ['a', 'a', 'a', 'a', 'b', 'b']) c.request(k); // halved to a:2, b:1
  c.request('b');
  c.request('b'); // b:3
  c.request('c');
  assert.ok(c.request('b'), 'b now has the higher count');
  assert.equal(c.request('a'), false);
});
test('after the popular set moves, the cache follows it', () => {
  const c = new AgingLfu(50, 500);
  const random = seeded(11);
  for (let i = 0; i < 20000; i += 1) c.request(`old${Math.floor(random() * 50)}`);
  let hits = 0;
  for (let i = 0; i < 5000; i += 1) if (c.request(`new${Math.floor(random() * 40)}`)) hits += 1;
  assert.ok(hits / 5000 > 0.6, `hit ratio after the shift was ${Math.round(hits / 50)}%`);
});
test('a hit adds to the count, and moves the entry to the end of the line', () => {
  const c = new AgingLfu(2, 1000);
  for (const k of ['a', 'a', 'a', 'b', 'c']) c.request(k);
  assert.ok(c.request('a'), 'a was used three times and b once');
  const e = new AgingLfu(2, 1000);
  for (const k of ['a', 'b', 'b', 'a', 'c']) e.request(k);
  assert.ok(e.request('a'), 'the counts were equal, and b was used longer ago');
});
```

```ts solution
class AgingLfu {
  private entries = new Map<string, number>();
  private requests = 0;
  private capacity: number;
  private window: number;
  constructor(capacity: number, window: number) {
    this.capacity = capacity;
    this.window = window;
  }

  request(key: string): boolean {
    const count = this.entries.get(key);
    if (count !== undefined) this.entries.delete(key);
    else if (this.entries.size === this.capacity) {
      let victim = '';
      let lowest = Infinity;
      for (const [k, n] of this.entries) if (n < lowest) [victim, lowest] = [k, n];
      this.entries.delete(victim);
    }
    this.entries.set(key, (count ?? 0) + 1);
    this.requests += 1;
    if (this.requests % this.window === 0) {
      for (const [k, n] of this.entries) this.entries.set(k, Math.floor(n / 2));
    }
    return count !== undefined;
  }
}
```

```ts wrong | Never ages, so yesterday's favorites stay for ever
class AgingLfu {
  private entries = new Map<string, number>();
  private capacity: number;
  private window: number;
  constructor(capacity: number, window: number) {
    this.capacity = capacity;
    this.window = window;
  }
  request(key: string): boolean {
    const count = this.entries.get(key);
    if (count !== undefined) this.entries.delete(key);
    else if (this.entries.size === this.capacity) {
      let victim = '';
      let lowest = Infinity;
      for (const [k, n] of this.entries) if (n < lowest) [victim, lowest] = [k, n];
      this.entries.delete(victim);
    }
    this.entries.set(key, (count ?? 0) + 1);
    return count !== undefined;
  }
}
```

hint: Delete and set again on each use, so that the map runs from least to most recently used. Then the first key with the lowest count is the right victim.
hint: Changing the value of a key that is already in a `Map` does not move it.
why: Halving lets old popularity fade. Redis decays its LFU counters and Caffeine ages its frequency estimates for the same reason.
