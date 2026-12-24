---
title: Build IDs bit by bit
minutes: 45
goal: Assemble a version 7 UUID, repair a Snowflake generator that repeats itself, read an ID back without losing digits, and choose a code length from a risk you accept.
---
IDs fail in quiet ways. A generator repeats a number once a month, a browser shows a neighbor's order, a short code collides after the launch. Each task below contains one of these.

Two of them come from the same place: a JavaScript number has fewer exact bits than an ID.

## code | uuid7 | Assemble a version 7 UUID
see: uuid7

Write `uuidv7(ms, random)`. `ms` is the time in milliseconds since 1970 and `random` holds 10 random bytes. Return the UUID as 36 lowercase characters.

- Bytes 0 to 5 are the time, most significant byte first.
- Bytes 6 to 15 are the random bytes, with 6 bits replaced: the top four bits of byte 6 become `0111` (version 7), and the top two bits of byte 8 become `10`.
- The text has hyphens after bytes 4, 6, 8 and 10.

`hex(byte)` is given and returns two characters.

```ts setup
const hex = (byte: number) => byte.toString(16).padStart(2, '0');
```

```ts starter
function uuidv7(ms: number, random: Uint8Array): string {
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 6; i += 1) bytes[i] = ms >> (8 * (5 - i));
  bytes.set(random, 6);
  return [...bytes].map(hex).join('');
}
```

```ts tests
const bytesFrom = (random: () => number) => Uint8Array.from({ length: 10 }, () => Math.floor(random() * 256));
test('it reproduces the example in RFC 9562', () => {
  const random = Uint8Array.from([0x0c, 0xc3, 0x18, 0xc4, 0xdc, 0x0c, 0x0c, 0x07, 0x39, 0x8f]);
  assert.equal(uuidv7(0x017f22e279b0, random), '017f22e2-79b0-7cc3-98c4-dc0c0c07398f');
});
test('version and variant are right whatever the random bytes are', () => {
  for (const fill of [0x00, 0xff, 0x55, 0xaa]) {
    const id = uuidv7(1766448000000, new Uint8Array(10).fill(fill));
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, `random bytes all ${fill}`);
  }
});
test('the time can be read back from the first 48 bits', () => {
  const ms = Date.UTC(2026, 11, 23, 9, 30);
  assert.equal(parseInt(uuidv7(ms, new Uint8Array(10)).replace(/-/g, '').slice(0, 12), 16), ms);
});
test('sorting the text sorts by creation time', () => {
  const random = seeded(3);
  const times = Array.from({ length: 500 }, (_, i) => Date.UTC(2026, 0, 1) + i * 86_400_000 * 3);
  const ids = times.map((t) => uuidv7(t, bytesFrom(random)));
  assert.deepEqual([...ids].sort(), ids, 'an ID created later must sort later');
});
test('74 bits stay random', () => {
  const zeros = uuidv7(0, new Uint8Array(10)).replace(/-/g, '');
  const ones = uuidv7(0, new Uint8Array(10).fill(255)).replace(/-/g, '');
  const changed = BigInt(`0x${zeros}`) ^ BigInt(`0x${ones}`);
  assert.equal([...changed.toString(2)].filter((b) => b === '1').length, 74, 'bits that depend on the random bytes');
});
```

```ts solution
function uuidv7(ms: number, random: Uint8Array): string {
  const bytes = new Uint8Array(16);
  let left = ms;
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = left % 256;
    left = Math.floor(left / 256);
  }
  bytes.set(random, 6);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const text = [...bytes].map(hex).join('');
  return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`;
}
```

```ts wrong | Shifts the time with >>, which works on 32 bits only
function uuidv7(ms: number, random: Uint8Array): string {
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 6; i += 1) bytes[i] = ms >> (8 * (5 - i));
  bytes.set(random, 6);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const t = [...bytes].map(hex).join('');
  return `${t.slice(0, 8)}-${t.slice(8, 12)}-${t.slice(12, 16)}-${t.slice(16, 20)}-${t.slice(20)}`;
}
```

```ts wrong | Adds the version bits without clearing the random ones first
function uuidv7(ms: number, random: Uint8Array): string {
  const bytes = new Uint8Array(16);
  let left = ms;
  for (let i = 5; i >= 0; i -= 1) { bytes[i] = left % 256; left = Math.floor(left / 256); }
  bytes.set(random, 6);
  bytes[6] |= 0x70;
  bytes[8] |= 0x80;
  const t = [...bytes].map(hex).join('');
  return `${t.slice(0, 8)}-${t.slice(8, 12)}-${t.slice(12, 16)}-${t.slice(16, 20)}-${t.slice(20)}`;
}
```

hint: `>>` cuts its input down to 32 bits, and the time needs 41 today. Divide by 256 instead, or use BigInt.
hint: To set the top four bits, first keep only the lower four with `& 0x0f`, then add `| 0x70`. For the top two bits, use `& 0x3f` and `| 0x80`.
hint: Join the 16 bytes as hex, then cut the text at 8, 12, 16 and 20 characters.
why: The time is in front, so the text, the bytes and the index all sort the same way, and new rows land on the last page. The shift bug still produces well-formed UUIDs. You would find it months later, as a slow index.

## code | snowflake | Repair the generator that repeats itself
see: snowflake

This generator passed its first test and has been running for a year. Now and then two rows get the same ID. Fix `next()` so that it never repeats an ID and never goes down.

The layout is the chapter's: 41 bits of milliseconds since `EPOCH`, 10 bits of node, 12 bits of sequence. The clock is `clock.now()`. `clock.sleep()` waits for one millisecond.

- When the 4,096 numbers of a millisecond are used up, wait for the next millisecond.
- If the clock went back by 10 ms or less, wait until it has caught up. If it went back further, throw an error whose message contains the word `clock`.

```ts setup
const EPOCH = 1735689600000; // 1 January 2025, UTC
class SlowClock {
  slept = 0;
  constructor(private t: number) {}
  now(): number { return this.t; }
  sleep() { this.t += 1; this.slept += 1; if (this.slept > 100000) throw new Error('slept 100,000 times: this loop never ends'); }
  tick(ms: number) { this.t += ms; }
}
```

```ts starter
class Snowflake {
  private lastMs = -1;
  private sequence = 0;
  constructor(private node: number, private clock: SlowClock) {}

  next(): bigint {
    const now = this.clock.now();
    if (now === this.lastMs) this.sequence = (this.sequence + 1) % 4096;
    else this.sequence = 0;
    this.lastMs = now;
    return (BigInt(now - EPOCH) << 22n) | (BigInt(this.node) << 12n) | BigInt(this.sequence);
  }
}
```

```ts tests
const START = Date.UTC(2026, 11, 23);
const take = (g: Snowflake, n: number) => Array.from({ length: n }, () => g.next());
const rising = (ids: bigint[], label: string) => {
  const at = ids.findIndex((id, i) => i > 0 && id <= ids[i - 1]);
  assert.equal(at, -1, `${label}: position of the first ID that is not larger than the one before it`);
};
test('the three parts are where they belong', () => {
  const id = new Snowflake(37, new SlowClock(START)).next();
  assert.equal(id >> 22n, BigInt(START - EPOCH), 'milliseconds since the epoch');
  assert.equal((id >> 12n) & 1023n, 37n, 'node');
  assert.equal(id & 4095n, 0n, 'the first sequence number');
});
test('10,000 IDs asked for in one millisecond are all different', () => {
  const clock = new SlowClock(START);
  rising(take(new Snowflake(1, clock), 10000), '10,000 IDs');
  assert.equal(clock.slept, 2, 'milliseconds waited: 4,096 + 4,096 + 1,808');
});
test('a clock corrected by 5 ms causes a short wait and no repeat', () => {
  const clock = new SlowClock(START);
  const g = new Snowflake(1, clock);
  const ids = take(g, 3);
  clock.tick(-5);
  ids.push(...take(g, 3));
  rising(ids, 'after the correction');
  assert.ok(clock.slept <= 6, `waited ${clock.slept} ms for a correction of 5 ms`);
});
test('a clock corrected by two seconds is refused', () => {
  const clock = new SlowClock(START);
  const g = new Snowflake(1, clock);
  g.next();
  clock.tick(-2000);
  assert.throws(() => g.next(), /clock/i);
});
test('two nodes never collide, even in the same millisecond', () => {
  const clock = new SlowClock(START);
  const ids = [...take(new Snowflake(1, clock), 4096), ...take(new Snowflake(2, clock), 4096)];
  assert.equal(new Set(ids).size, 8192, 'different IDs');
});
test('a correction of exactly 10 ms is still waited out', () => {
  const clock = new SlowClock(START);
  const g = new Snowflake(1, clock);
  const ids = take(g, 2);
  clock.tick(-10);
  ids.push(g.next());
  rising(ids, 'after the correction');
});
```

```ts solution
class Snowflake {
  private lastMs = -1;
  private sequence = 0;
  constructor(private node: number, private clock: SlowClock) {}

  next(): bigint {
    if (this.lastMs - this.clock.now() > 10) throw new Error('the clock went back too far; refusing to issue IDs');
    while (this.clock.now() < this.lastMs) this.clock.sleep();
    if (this.clock.now() === this.lastMs && this.sequence === 4095) this.clock.sleep();
    const now = this.clock.now();
    this.sequence = now === this.lastMs ? this.sequence + 1 : 0;
    this.lastMs = now;
    return (BigInt(now - EPOCH) << 22n) | (BigInt(this.node) << 12n) | BigInt(this.sequence);
  }
}
```

```ts wrong | Lets the sequence run over into the node bits
class Snowflake {
  private lastMs = -1;
  private sequence = 0;
  constructor(private node: number, private clock: SlowClock) {}
  next(): bigint {
    if (this.lastMs - this.clock.now() > 10) throw new Error('clock');
    while (this.clock.now() < this.lastMs) this.clock.sleep();
    const now = this.clock.now();
    this.sequence = now === this.lastMs ? this.sequence + 1 : 0;
    this.lastMs = now;
    return (BigInt(now - EPOCH) << 22n) + (BigInt(this.node) << 12n) + BigInt(this.sequence);
  }
}
```

```ts wrong | Handles a full millisecond and ignores a clock that goes back
class Snowflake {
  private lastMs = -1;
  private sequence = 0;
  constructor(private node: number, private clock: SlowClock) {}
  next(): bigint {
    if (this.clock.now() === this.lastMs && this.sequence === 4095) this.clock.sleep();
    const now = this.clock.now();
    this.sequence = now === this.lastMs ? this.sequence + 1 : 0;
    this.lastMs = now;
    return (BigInt(now - EPOCH) << 22n) | (BigInt(this.node) << 12n) | BigInt(this.sequence);
  }
}
```
```ts wrong | refuses a correction of exactly 10 ms
class Snowflake {
  private lastMs = -1;
  private sequence = 0;
  constructor(private node: number, private clock: SlowClock) {}
  next(): bigint {
    let now = this.clock.now();
    if (now < this.lastMs) {
      if (this.lastMs - now >= 10) throw new Error('clock went back');
      while ((now = this.clock.now()) < this.lastMs) this.clock.sleep();
    }
    if (now === this.lastMs) {
      this.sequence = (this.sequence + 1) % 4096;
      if (this.sequence === 0) while ((now = this.clock.now()) <= this.lastMs) this.clock.sleep();
    } else this.sequence = 0;
    this.lastMs = now;
    return (BigInt(now - EPOCH) << 22n) | (BigInt(this.node) << 12n) | BigInt(this.sequence);
  }
}
```
hint: There are two bugs. The remainder `% 4096` starts again at 0 inside the same millisecond, and the `else` branch also runs when the clock went back.
hint: Deal with the clock first. After that you know `now >= lastMs`, and only a full sequence is left to handle.
hint: `if (now === lastMs && sequence === 4095) sleep()` and then read the clock again.
why: Neither bug shows up in a test that asks for ten IDs. The first needs 4,096 requests in one millisecond, the second a clock correction. Both arrive in production on an ordinary busy day.

## code | read-back | Find the machine behind an ID
see: snowflake

Support has an order ID from a log and wants to know when and where it was made. Write two functions.

- `explain(id)` takes the ID as text and returns `{ at, node, sequence }` as numbers, with `at` in milliseconds since 1970.
- `toJson(orders)` turns orders with `bigint` IDs into JSON for a browser. After `JSON.parse`, the browser must be able to show and send back exactly the same digits. Keep the field name `id`, and keep `cents` a number.

```ts setup
const EPOCH = 1735689600000; // 1 January 2025, UTC
interface Order { id: bigint; cents: number }
```

```ts starter
function explain(id: string): { at: number; node: number; sequence: number } {
  const n = Number(id);
  return { at: Math.floor(n / 2 ** 22) + EPOCH, node: Math.floor(n / 4096) % 1024, sequence: n % 4096 };
}

function toJson(orders: Order[]): string {
  return JSON.stringify(orders.map((o) => ({ id: Number(o.id), cents: o.cents })));
}
```

```ts tests
const make = (at: number, node: number, sequence: number) => (BigInt(at - EPOCH) << 22n) | (BigInt(node) << 12n) | BigInt(sequence);
test('the parts of an ID can be read back', () => {
  const at = Date.UTC(2026, 11, 23, 9, 30, 15, 123);
  assert.deepEqual(explain(String(make(at, 37, 5))), { at, node: 37, sequence: 5 });
});
test('the last digits count: the sequence is right for every value', () => {
  const at = Date.UTC(2030, 5, 1);
  for (const sequence of [0, 1, 2, 3, 1023, 4094, 4095]) {
    assert.equal(explain(String(make(at, 1023, sequence))).sequence, sequence, `sequence ${sequence}`);
  }
});
test('the browser gets every digit of the ID', () => {
  const orders = [{ id: 1867812345678901234n, cents: 4200 }, { id: 9223372036854775807n, cents: 100 }];
  const seen = JSON.parse(toJson(orders)) as { id: unknown; cents: unknown }[];
  assert.deepEqual(seen.map((o) => String(o.id)), ['1867812345678901234', '9223372036854775807']);
  assert.deepEqual(seen.map((o) => o.cents), [4200, 100], 'cents stay numbers');
});
```

```ts solution
function explain(id: string): { at: number; node: number; sequence: number } {
  const n = BigInt(id);
  return { at: Number(n >> 22n) + EPOCH, node: Number((n >> 12n) & 1023n), sequence: Number(n & 4095n) };
}

function toJson(orders: Order[]): string {
  return JSON.stringify(orders.map((o) => ({ id: String(o.id), cents: o.cents })));
}
```

```ts wrong | Reads the ID correctly and still sends it as a JSON number
function explain(id: string): { at: number; node: number; sequence: number } {
  const n = BigInt(id);
  return { at: Number(n >> 22n) + EPOCH, node: Number((n >> 12n) & 1023n), sequence: Number(n & 4095n) };
}
function toJson(orders: Order[]): string {
  return `[${orders.map((o) => `{"id":${o.id},"cents":${o.cents}}`).join(',')}]`;
}
```

```ts wrong | Turns the ID into a number before taking it apart
function explain(id: string): { at: number; node: number; sequence: number } {
  const n = BigInt(Number(id));
  return { at: Number(n >> 22n) + EPOCH, node: Number((n >> 12n) & 1023n), sequence: Number(n & 4095n) };
}
function toJson(orders: Order[]): string {
  return JSON.stringify(orders.map((o) => ({ id: String(o.id), cents: o.cents })));
}
```

hint: `BigInt(id)` reads the text without rounding. `& 4095n` keeps the lowest 12 bits.
hint: Move the ID right by 12 bits to bring the node down, then keep 10 bits. Move it by 22 bits to get the time.
hint: In JSON, a string is the only form of a 64-bit integer that every client reads back exactly.
why: The rounding damages only the last digits. The time still looks right, the node is often right, and the sequence is wrong. An ID with a wrong ending is usually a valid ID, and it belongs to somebody else.

## code | code-length | Choose the length of a share code
see: other

Share links use random codes from an alphabet of 62 characters. Write `shortestCode(count, risk)`, which returns the smallest length for which the chance that **any two** of `count` codes are equal is at most `risk`.

With `n` codes and `N` possible values, that chance is very close to `1 - e^(-n² / 2N)`.

```ts starter
function shortestCode(count: number, risk: number): number {
  let length = 1;
  while (count / 62 ** length > risk) length += 1; // the share of codes already taken
  return length;
}
```

```ts tests
test('a million codes at a risk of 1% need 8 characters', () => { assert.equal(shortestCode(1e6, 0.01), 8, 'the chapter: 8 characters give 0.2% after a million'); });
test('ten million codes do not fit in 8 characters any more', () => {
  assert.equal(shortestCode(1e7, 0.01), 9, 'at 8 characters the chance is already 20%');
  assert.equal(shortestCode(1e7, 0.21), 8, 'unless a risk of 21% is acceptable');
});
test('a hundred million codes at about one in a million need 12', () => { assert.equal(shortestCode(1e8, 2e-6), 12); });
test('very small risks are calculated correctly', () => {
  assert.equal(shortestCode(1000, 1e-18), 14);
  assert.equal(shortestCode(1e6, 1e-20), 18);
});
test('two codes with one character collide with a chance of about 3%', () => {
  assert.equal(shortestCode(2, 0.05), 1);
  assert.equal(shortestCode(2, 0.02), 2);
});
```

```ts solution
function shortestCode(count: number, risk: number): number {
  let length = 1;
  while (-Math.expm1(-(count ** 2) / (2 * 62 ** length)) > risk) length += 1;
  return length;
}
```

```ts wrong | Asks whether one new code hits an old one, not whether any two are equal
function shortestCode(count: number, risk: number): number {
  let length = 1;
  while (1 - Math.exp(-count / 62 ** length) > risk) length += 1;
  return length;
}
```

```ts wrong | Loses tiny probabilities to rounding
function shortestCode(count: number, risk: number): number {
  let length = 1;
  while (1 - Math.exp(-(count ** 2) / (2 * 62 ** length)) > risk) length += 1;
  return length;
}
```

hint: Start at length 1 and add characters until the chance is small enough. `N` is `62 ** length`.
hint: Doubling the number of codes makes a collision four times as likely, because the number of pairs grows with the square.
hint: For a tiny `x`, `1 - Math.exp(-x)` is rounded to 0 and your loop stops too early. `-Math.expm1(-x)` gives the same value without the rounding. For small chances you can also use `n² / 2N` directly.
why: The space looks enormous next to the number of codes, and that comparison is the trap. What collides is a pair, and ten million codes make fifty trillion pairs. Whatever length you choose, keep the unique constraint: it turns a rare disaster into a retry.
