---
title: Trade a small error for a thousandth of the memory
minutes: 50
goal: Size and build a Bloom filter that keeps its promise, count distinct visitors in one kilobyte and merge the counts, and find the most viewed photos in a stream you cannot store.
---
You will build three sketches and measure them against the exact answer. The chapter says in which direction each one errs. The tests check exactly that: a Bloom filter that misses one stored item is broken, while one that is wrong about 1% of the others is doing its job.

All three use the same hash function, `hash32(text, seed)`. Different seeds give independent hashes.

## number | size | Predict the memory
see: bloom-sizing

A sign-up form checks names against a Bloom filter of 30 million taken names. A dashboard shows distinct visitors for any range of days and any set of countries, so it keeps one HyperLogLog of 12 KB for each day and each of 50 countries, for 365 days.

Take 1 KB as 1,000 bytes. Bits per item are `-ln(p) / (ln 2)²`, where `p` is the false positive rate.

field: Bloom filter at a 1% rate || 35.94 || 2% || MB
field: The same names at a 0.01% rate || 71.89 || 2% || MB
field: Hash functions at a 0.01% rate || 13 || 0 || functions
field: All HyperLogLogs for a year || 219 || 2% || MB

hint: At 1% you need 9.585 bits for each name. Eight bits are a byte.
hint: 0.01% is a hundred times rarer than 1%, and each factor of ten costs 4.8 bits more.
hint: The number of hash functions is bits per item × 0.693, rounded.
why: A hundred times fewer mistakes for twice the memory is a good trade, and the length of the names never appeared in the calculation. The year of visitor counts fits into the memory of one small server, and any week or month can be answered from it.

## code | bloom | Build a filter that never misses
see: bloom

Finish the class. The constructor receives the number of items to expect and the false positive rate to accept. It has calculated `size` (bits) and `hashes` (positions per item) for you.

- `add(item)` sets the item's bits.
- `mightContain(item)` returns `false` only if the item was certainly never added.

Position `i` of an item is `(h1 + i * h2) % size`, with two values from `hash32`. The class stores bits, not booleans: `bits` has one byte for every eight positions.

```ts setup
function hash32(text: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
```

```ts starter
class BloomFilter {
  readonly size: number;
  readonly hashes: number;
  readonly bits: Uint8Array;

  constructor(expectedItems: number, falsePositiveRate: number) {
    this.size = Math.ceil((-expectedItems * Math.log(falsePositiveRate)) / Math.LN2 ** 2);
    this.hashes = Math.max(1, Math.round((this.size / expectedItems) * Math.LN2));
    this.bits = new Uint8Array(Math.ceil(this.size / 8));
  }

  add(item: string) {
  }

  mightContain(item: string): boolean {
    return true;
  }
}
```

```ts tests
const fill = (filter: BloomFilter, from: number, to: number) => { for (let i = from; i < to; i += 1) filter.add(`user-${i}`); };
/** Share of 20,000 names that were never added and are reported as possibly present. */
const falseShare = (filter: BloomFilter) => {
  let wrong = 0;
  for (let i = 0; i < 20000; i += 1) if (filter.mightContain(`guest-${i}`)) wrong += 1;
  return wrong / 20000;
};
test('an empty filter contains nothing', () => { assert.equal(new BloomFilter(100, 0.01).mightContain('ana'), false); });
test('every one of 20,000 added names is found', () => {
  const filter = new BloomFilter(20000, 0.01);
  fill(filter, 0, 20000);
  let missed = 0;
  for (let i = 0; i < 20000; i += 1) if (!filter.mightContain(`user-${i}`)) missed += 1;
  assert.equal(missed, 0, 'names that were added and are reported as absent');
});
test('about 1% of the names never added are reported', () => {
  const filter = new BloomFilter(20000, 0.01);
  fill(filter, 0, 20000);
  assert.close(falseShare(filter), 0.01, 0.004, 'false positive rate');
});
test('a stricter rate is kept too', () => {
  const filter = new BloomFilter(20000, 0.001);
  fill(filter, 0, 20000);
  assert.close(falseShare(filter), 0.001, 0.0009, 'false positive rate');
});
test('with twice the names, it silently rises to about 16%', () => {
  const filter = new BloomFilter(20000, 0.01);
  fill(filter, 0, 40000);
  assert.close(falseShare(filter), 0.157, 0.015, 'false positive rate');
});
test('it uses single bits', () => {
  const filter = new BloomFilter(20000, 0.01);
  fill(filter, 0, 20000);
  assert.equal(filter.bits.length, 23963, 'bytes');
  const ones = filter.bits.reduce((sum, byte) => sum + byte.toString(2).replace(/0/g, '').length, 0);
  assert.close(ones / filter.size, 0.518, 0.02, 'share of bits that are 1. A filter at its designed load is about half full');
});
```

```ts solution
class BloomFilter {
  readonly size: number;
  readonly hashes: number;
  readonly bits: Uint8Array;

  constructor(expectedItems: number, falsePositiveRate: number) {
    this.size = Math.ceil((-expectedItems * Math.log(falsePositiveRate)) / Math.LN2 ** 2);
    this.hashes = Math.max(1, Math.round((this.size / expectedItems) * Math.LN2));
    this.bits = new Uint8Array(Math.ceil(this.size / 8));
  }

  private positions(item: string): number[] {
    const h1 = hash32(item, 0);
    const h2 = (hash32(item, 0x9e3779b9) | 1) >>> 0;
    return Array.from({ length: this.hashes }, (_, i) => (h1 + i * h2) % this.size);
  }

  add(item: string) {
    for (const p of this.positions(item)) this.bits[p >> 3] |= 1 << (p & 7);
  }

  mightContain(item: string): boolean {
    return this.positions(item).every((p) => (this.bits[p >> 3] & (1 << (p & 7))) !== 0);
  }
}
```

```ts wrong | Says "maybe" as soon as one of the bits is set
class BloomFilter {
  readonly size: number; readonly hashes: number; readonly bits: Uint8Array;
  constructor(expectedItems: number, falsePositiveRate: number) {
    this.size = Math.ceil((-expectedItems * Math.log(falsePositiveRate)) / Math.LN2 ** 2);
    this.hashes = Math.max(1, Math.round((this.size / expectedItems) * Math.LN2));
    this.bits = new Uint8Array(Math.ceil(this.size / 8));
  }
  private positions(item: string): number[] {
    const h1 = hash32(item, 0); const h2 = (hash32(item, 0x9e3779b9) | 1) >>> 0;
    return Array.from({ length: this.hashes }, (_, i) => (h1 + i * h2) % this.size);
  }
  add(item: string) { for (const p of this.positions(item)) this.bits[p >> 3] |= 1 << (p & 7); }
  mightContain(item: string): boolean { return this.positions(item).some((p) => (this.bits[p >> 3] & (1 << (p & 7))) !== 0); }
}
```

```ts wrong | Overwrites the byte instead of adding a bit to it
class BloomFilter {
  readonly size: number; readonly hashes: number; readonly bits: Uint8Array;
  constructor(expectedItems: number, falsePositiveRate: number) {
    this.size = Math.ceil((-expectedItems * Math.log(falsePositiveRate)) / Math.LN2 ** 2);
    this.hashes = Math.max(1, Math.round((this.size / expectedItems) * Math.LN2));
    this.bits = new Uint8Array(Math.ceil(this.size / 8));
  }
  private positions(item: string): number[] {
    const h1 = hash32(item, 0); const h2 = (hash32(item, 0x9e3779b9) | 1) >>> 0;
    return Array.from({ length: this.hashes }, (_, i) => (h1 + i * h2) % this.size);
  }
  add(item: string) { for (const p of this.positions(item)) this.bits[p >> 3] = 1 << (p & 7); }
  mightContain(item: string): boolean { return this.positions(item).every((p) => (this.bits[p >> 3] & (1 << (p & 7))) !== 0); }
}
```

```ts wrong | Uses one hash function only
class BloomFilter {
  readonly size: number; readonly hashes: number; readonly bits: Uint8Array;
  constructor(expectedItems: number, falsePositiveRate: number) {
    this.size = Math.ceil((-expectedItems * Math.log(falsePositiveRate)) / Math.LN2 ** 2);
    this.hashes = 1;
    this.bits = new Uint8Array(Math.ceil(this.size / 8));
  }
  add(item: string) { const p = hash32(item, 0) % this.size; this.bits[p >> 3] |= 1 << (p & 7); }
  mightContain(item: string): boolean { const p = hash32(item, 0) % this.size; return (this.bits[p >> 3] & (1 << (p & 7))) !== 0; }
}
```

hint: Write one private method that returns all positions of an item, and use it in both `add` and `mightContain`.
hint: Position `p` lives in byte `p >> 3`, at bit `p & 7`. Set it with `|= 1 << (p & 7)`.
hint: Use two different seeds, for example 0 and `0x9e3779b9`. If the second hash could be 0 or share a factor with the size, positions repeat, so make it odd: `(value | 1) >>> 0`.
why: The filter loaded with twice its names raised no error and still found every one of them. Only the share of useless "maybe" answers grew, from 1 in 100 to 1 in 6. In production you would see it as a database that slowly gets busier for no visible reason.

## code | visitors | Count distinct visitors in one kilobyte
see: hll

A server keeps 1,024 registers and one byte for each. `estimate(registers)` is given. Write the two functions that fill and combine them.

- `addVisitor(registers, user)` hashes the user to 32 bits. The **first 10 bits** choose the register. In the 22 bits that follow, count up to and including the first 1. If all 22 are 0, the run is 23. The register keeps the longest run it has seen.
- `merge(a, b)` returns new registers, as if one server had seen all visitors of both.

`Math.clz32(x)` counts the zeros at the start of a 32-bit number.

```ts setup
function hash32(text: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const REGISTERS = 1024;
const empty = () => new Uint8Array(REGISTERS);
/** The HyperLogLog estimate, with the usual correction for small counts. */
function estimate(registers: Uint8Array): number {
  let sum = 0; let zeros = 0;
  for (const r of registers) { sum += 2 ** -r; if (r === 0) zeros += 1; }
  const raw = ((0.7213 / (1 + 1.079 / REGISTERS)) * REGISTERS ** 2) / sum;
  return raw <= 2.5 * REGISTERS && zeros > 0 ? REGISTERS * Math.log(REGISTERS / zeros) : raw;
}
```

```ts starter
function addVisitor(registers: Uint8Array, user: string) {
  const h = hash32(user, 0);
}

function merge(a: Uint8Array, b: Uint8Array): Uint8Array {
  return a.map((x, i) => x + b[i]);
}
```

```ts tests
const count = (from: number, to: number, into = empty()) => { for (let i = from; i < to; i += 1) addVisitor(into, `user-${i}`); return into; };
const near = (registers: Uint8Array, truth: number, label: string) => {
  const got = estimate(registers);
  assert.ok(Math.abs(got / truth - 1) < 0.1, `${label}: the estimate is ${Math.round(got)}, and the truth is ${truth}. The typical error is 3.25%`);
};
test('the right register gets the right run', () => {
  for (const user of ['ana', 'ben', 'chi', 'dee', 'user-77', 'user-4153585']) { // the last one has 22 zeros after the first ten bits
    const bits = hash32(user, 0).toString(2).padStart(32, '0');
    const expected = empty();
    expected[parseInt(bits.slice(0, 10), 2)] = `${bits.slice(10)}1`.indexOf('1') + 1;
    const got = empty();
    addVisitor(got, user);
    assert.equal(got.findIndex((r) => r > 0), expected.findIndex((r) => r > 0), `${user} hashes to ${bits.slice(0, 10)} ${bits.slice(10)}: register`);
    assert.equal(Math.max(...got), Math.max(...expected), `${user} hashes to ${bits.slice(0, 10)} ${bits.slice(10)}: run`);
  }
});
test('500, 20,000 and 150,000 visitors are estimated from the same 1,024 bytes', () => {
  near(count(0, 500), 500, '500 visitors');
  near(count(0, 20000), 20000, '20,000 visitors');
  near(count(0, 150000), 150000, '150,000 visitors');
});
test('a visitor who comes back changes nothing', () => {
  const once = count(0, 5000);
  assert.deepEqual(count(0, 5000, count(0, 5000)), once);
});
test('merging equals one server that saw everybody', () => {
  // 30,000 people, and 10,000 of them were on both servers.
  const merged = merge(count(0, 20000), count(10000, 30000));
  assert.deepEqual(merged, count(0, 30000), 'the registers');
  near(merged, 30000, 'people on both servers must count once');
});
test('merging leaves the daily sketches as they were', () => {
  const monday = count(0, 100); const copy = monday.slice();
  merge(monday, count(100, 200));
  assert.deepEqual(monday, copy);
});
```

```ts solution
function addVisitor(registers: Uint8Array, user: string) {
  const h = hash32(user, 0);
  const register = h >>> 22;
  const run = Math.min(Math.clz32(h << 10) + 1, 23);
  registers[register] = Math.max(registers[register], run);
}

function merge(a: Uint8Array, b: Uint8Array): Uint8Array {
  return a.map((x, i) => Math.max(x, b[i]));
}
```

```ts wrong | Merges by adding the registers
function addVisitor(registers: Uint8Array, user: string) {
  const h = hash32(user, 0);
  registers[h >>> 22] = Math.max(registers[h >>> 22], Math.min(Math.clz32(h << 10) + 1, 23));
}
function merge(a: Uint8Array, b: Uint8Array): Uint8Array { return a.map((x, i) => x + b[i]); }
```

```ts wrong | Counts only the zeros and leaves out the 1 that ends the run
function addVisitor(registers: Uint8Array, user: string) {
  const h = hash32(user, 0);
  registers[h >>> 22] = Math.max(registers[h >>> 22], Math.min(Math.clz32(h << 10), 22));
}
function merge(a: Uint8Array, b: Uint8Array): Uint8Array { return a.map((x, i) => Math.max(x, b[i])); }
```

```ts wrong | Keeps the latest run and not the longest
function addVisitor(registers: Uint8Array, user: string) {
  const h = hash32(user, 0);
  registers[h >>> 22] = Math.min(Math.clz32(h << 10) + 1, 23);
}
function merge(a: Uint8Array, b: Uint8Array): Uint8Array { return a.map((x, i) => Math.max(x, b[i])); }
```

```ts wrong | Counts a run of 33 when all 22 bits are zero
function addVisitor(registers: Uint8Array, user: string) {
  const h = hash32(user, 0); const r = h >>> 22; const rest = (h << 10) >>> 0; registers[r] = Math.max(registers[r], Math.clz32(rest) + 1);
}
function merge(a: Uint8Array, b: Uint8Array): Uint8Array { return a.map((x, i) => Math.max(x, b[i])); }
```

hint: `h >>> 22` leaves the first 10 bits. `h << 10` moves the other 22 to the front.
hint: The run is the number of leading zeros plus one, and at most 23.
hint: The longest run that either server saw is the longest run that both together saw.
why: The two servers' own counts add up to 40,000, and there were 30,000 people. The merged sketch knows that without a list of names. This is why a dashboard stores one sketch for each day and merges them for a week, and why it never stores the daily numbers alone.

## code | trending | Find the most viewed photos in a stream
see: topk

Millions of photos are viewed, and you may keep a fixed grid of counters and a list of `k` names. The class `CountMinSketch` is given. Write `Trending`.

- `see(photo)` counts one view. Then it reads the photo's new estimate. The photo enters the list if there is room, or if its estimate is larger than the smallest one in the list, which it replaces.
- `top()` returns the listed photos as `{ photo, views }`, most viewed first.

Keep the numbers in the list current, and never hold more than `k` names.

```ts setup
function hash32(text: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
class CountMinSketch {
  private rows: Uint32Array[];
  constructor(private width: number, depth: number) { this.rows = Array.from({ length: depth }, () => new Uint32Array(width)); }
  add(item: string) { this.rows.forEach((row, i) => { row[hash32(item, i * 0x9e3779b9) % this.width] += 1; }); }
  /** Never less than the true count. */
  estimate(item: string): number { return Math.min(...this.rows.map((row, i) => row[hash32(item, i * 0x9e3779b9) % this.width])); }
}
/** A stream in which photo-0 is viewed most, photo-1 half as often, photo-2 a third as often, and so on. */
function stream(length: number, photos: number, seed: number): string[] {
  const random = seeded(seed);
  const total: number[] = []; let sum = 0;
  for (let i = 0; i < photos; i += 1) total.push(sum += 1 / (i + 1));
  return Array.from({ length }, () => {
    const at = random() * sum;
    let low = 0; let high = photos - 1;
    while (low < high) { const mid = (low + high) >> 1; if (total[mid] < at) low = mid + 1; else high = mid; }
    return `photo-${low}`;
  });
}
```

```ts starter
class Trending {
  private list = new Map<string, number>();
  constructor(private k: number, private sketch: CountMinSketch) {}

  see(photo: string) {
    this.sketch.add(photo);
    if (this.list.size < this.k) this.list.set(photo, this.sketch.estimate(photo));
  }

  top(): { photo: string; views: number }[] {
    return [...this.list].map(([photo, views]) => ({ photo, views }));
  }
}
```

```ts tests
const watch = (views: string[], k: number) => {
  const trending = new Trending(k, new CountMinSketch(2719, 5));
  for (const photo of views) trending.see(photo);
  return trending;
};
test('a small stream you can count by hand', () => {
  assert.deepEqual(watch(['a', 'b', 'a', 'c', 'a', 'c'], 2).top(), [{ photo: 'a', views: 3 }, { photo: 'c', views: 2 }]);
});
test('a photo viewed once does not push out one viewed twice', () => {
  assert.deepEqual(watch(['a', 'a', 'a', 'b', 'b', 'c'], 2).top(), [{ photo: 'a', views: 3 }, { photo: 'b', views: 2 }]);
});
test('with equal counts, whoever is in the list stays', () => {
  assert.deepEqual(watch(['a', 'b', 'c'], 2).top().map((t) => t.photo).sort(), ['a', 'b'], 'c has to beat the smallest entry, not equal it');
});
test('it remembers k names and no more', () => {
  const trending = watch(Array.from({ length: 500 }, (_, i) => `photo-${i}`), 5);
  for (const [field, value] of Object.entries(trending)) {
    const held = value instanceof Map || value instanceof Set ? value.size : value instanceof CountMinSketch || !value || typeof value !== 'object' ? 0 : Object.keys(value).length;
    assert.ok(held <= 5, `the field "${field}" holds ${held} entries after 500 photos, and with millions of photos it would hold millions`);
  }
});
test('a photo that becomes popular late still gets in', () => {
  const views = [...Array(5).fill('old-1'), ...Array(5).fill('old-2'), ...Array(9).fill('new')];
  assert.deepEqual(watch(views, 2).top()[0], { photo: 'new', views: 9 });
});
test('the numbers in the list stay current', () => {
  // early is listed first and keeps being viewed. A stale number would let the others push it out.
  const views = ['early', 'x', 'early', 'early', 'y', 'y', 'early', 'z', 'z', 'z'];
  assert.deepEqual(watch(views, 2).top(), [{ photo: 'early', views: 4 }, { photo: 'z', views: 3 }]);
});
test('out of 60,000 views of 20,000 photos, it finds the five most viewed', () => {
  const views = stream(60000, 20000, 9);
  const exact = new Map<string, number>();
  for (const v of views) exact.set(v, (exact.get(v) ?? 0) + 1);
  const truth = [...exact].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const top = watch(views, 10).top();
  assert.equal(top.length, 10, 'names in the list');
  assert.deepEqual(top.slice(0, 5).map((t) => t.photo), truth.map(([photo]) => photo));
  truth.forEach(([photo, n], i) => {
    assert.ok(top[i].views >= n, `${photo}: ${top[i].views} is below the true ${n}, and a count-min sketch never underestimates`);
    assert.ok(top[i].views <= n + 60, `${photo}: ${top[i].views} is more than 0.1% of all views above the true ${n}`);
  });
});
```

```ts solution
class Trending {
  private list = new Map<string, number>();
  constructor(private k: number, private sketch: CountMinSketch) {}

  see(photo: string) {
    this.sketch.add(photo);
    const views = this.sketch.estimate(photo);
    if (this.list.has(photo) || this.list.size < this.k) {
      this.list.set(photo, views);
      return;
    }
    const smallest = [...this.list].reduce((a, b) => (b[1] < a[1] ? b : a));
    if (views > smallest[1]) {
      this.list.delete(smallest[0]);
      this.list.set(photo, views);
    }
  }

  top(): { photo: string; views: number }[] {
    return [...this.list].map(([photo, views]) => ({ photo, views })).sort((a, b) => b.views - a.views);
  }
}
```

```ts wrong | Writes the number down once and never updates it
class Trending {
  private list = new Map<string, number>();
  constructor(private k: number, private sketch: CountMinSketch) {}
  see(photo: string) {
    this.sketch.add(photo);
    if (this.list.has(photo)) return;
    const views = this.sketch.estimate(photo);
    if (this.list.size >= this.k) {
      const smallest = [...this.list].reduce((a, b) => (b[1] < a[1] ? b : a));
      if (views <= smallest[1]) return;
      this.list.delete(smallest[0]);
    }
    this.list.set(photo, views);
  }
  top() { return [...this.list].map(([photo, views]) => ({ photo, views })).sort((a, b) => b.views - a.views); }
}
```

```ts wrong | Always replaces the smallest entry, even with a photo seen once
class Trending {
  private list = new Map<string, number>();
  constructor(private k: number, private sketch: CountMinSketch) {}
  see(photo: string) {
    this.sketch.add(photo);
    if (!this.list.has(photo) && this.list.size >= this.k) {
      const smallest = [...this.list].reduce((a, b) => (b[1] < a[1] ? b : a));
      this.list.delete(smallest[0]);
    }
    this.list.set(photo, this.sketch.estimate(photo));
  }
  top() { return [...this.list].map(([photo, views]) => ({ photo, views })).sort((a, b) => b.views - a.views); }
}
```

```ts wrong | Keeps a number for every photo and cuts the list only at the end
class Trending {
  private all = new Map<string, number>();
  constructor(private k: number, private sketch: CountMinSketch) {}
  see(photo: string) { this.sketch.add(photo); this.all.set(photo, this.sketch.estimate(photo)); }
  top() { return [...this.all].map(([photo, views]) => ({ photo, views })).sort((a, b) => b.views - a.views).slice(0, this.k); }
}
```

```ts wrong | Lets a photo in that only equals the smallest entry
class Trending {
  private list = new Map<string, number>();
  constructor(private k: number, private sketch: CountMinSketch) {}
  see(photo: string) {
    this.sketch.add(photo); const n = this.sketch.estimate(photo);
    if (this.list.has(photo) || this.list.size < this.k) { this.list.set(photo, n); return; }
    let low: string | null = null; for (const [p, v] of this.list) if (low === null || v < this.list.get(low)!) low = p;
    if (low !== null && n >= this.list.get(low)!) { this.list.delete(low); this.list.set(photo, n); }
  }
  top() { return [...this.list].map(([photo, views]) => ({ photo, views })).sort((a, b) => b.views - a.views); }
}
```

hint: There are three cases: the photo is already listed, the list has room, or the photo must beat the smallest entry.
hint: `[...list].reduce((a, b) => (b[1] < a[1] ? b : a))` finds the smallest entry.
hint: Sort by views, largest first, in `top()`.
why: The grid never grows, whether there are twenty thousand photos or twenty billion. The price is at the bottom of the list, where photos with almost equal counts swap places. Show a top ten from a list of a hundred, and never pay out a prize by it.
