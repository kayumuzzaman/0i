---
title: Work with silence and clocks that disagree
minutes: 40
goal: Measure time so that a clock correction cannot hurt you, set a timeout from real measurements, and tell a newer write from a conflicting one without looking at a clock.
---
The chapter gives you three facts: messages go missing, clocks disagree, and a machine can stop without knowing. Here you write the small pieces of code that decide whether those facts hurt you.

You get fake clocks and recorded delays, so the bad luck happens on purpose and at the same moment on every run.

## code | elapsed | Fix the bug from the leap second
see: clocks

This is the mistake that broke Cloudflare's DNS at midnight on 1 January 2017. The code reads a clock before and after a lookup and subtracts. During some lookups the clock was set back, and the answer was negative.

`clocks` has the two clocks from the chapter: `timeOfDay()` and `monotonic()`, both in milliseconds. Fix `timeLookup(clocks, lookup)` so that it runs `lookup` once and returns how many milliseconds it took, whatever happens to the time of day meanwhile.

```ts setup
class Clocks {
  private real = 0;
  private offset = Date.UTC(2016, 11, 31, 23, 59, 59, 990);
  timeOfDay(): number { return this.real + this.offset; }
  monotonic(): number { return 5000 + this.real; }
  /** Real time passes. */
  pass(ms: number) { this.real += ms; }
  /** Somebody corrects the time of day by this much. */
  correct(ms: number) { this.offset += ms; }
}
```

```ts starter
function timeLookup(clocks: Clocks, lookup: () => void): number {
  const start = clocks.timeOfDay();
  lookup();
  return clocks.timeOfDay() - start;
}
```

```ts tests
const timed = (correction: number) => {
  const clocks = new Clocks();
  return timeLookup(clocks, () => { clocks.pass(12); clocks.correct(correction); clocks.pass(8); });
};
test('an ordinary lookup of 20 ms is reported as 20 ms', () => { assert.equal(timed(0), 20); });
test('a leap second in the middle does not make it negative or zero', () => {
  assert.equal(timed(-1000), 20, 'the time of day went back one second during the lookup');
});
test('a correction forward does not make it look slow', () => {
  assert.equal(timed(3000), 20, 'the time of day jumped ahead three seconds during the lookup');
});
```

```ts solution
function timeLookup(clocks: Clocks, lookup: () => void): number {
  const start = clocks.monotonic();
  lookup();
  return clocks.monotonic() - start;
}
```

```ts wrong | Hides the negative number instead of measuring correctly
function timeLookup(clocks: Clocks, lookup: () => void): number {
  const start = clocks.timeOfDay();
  lookup();
  return Math.max(0, clocks.timeOfDay() - start);
}
```

hint: One of the two clocks never moves backward and is never corrected.
hint: The value of `monotonic()` means nothing alone. The difference between two readings on the same machine is all you need.
why: Clamping at zero stops the crash and keeps the bug. The same correction forward makes a healthy server look three seconds slow, and a load balancer that reads these numbers would move traffic away from it.

## code | timeout | Set the timeout from what you measured
see: timeouts

You have the response times of a healthy server. Write `chooseTimeout(times, allowed)`, which returns the smallest timeout, in whole milliseconds, that gives up on at most the share `allowed` of these healthy calls. A call counts as given up when it takes longer than the timeout.

With `allowed` set to 0.01, at most 1 healthy call in 100 may be cut off. With 0, none may.

```ts setup
/** A server that usually answers in about 20 ms and, 3% of the time, pauses. */
function record(calls: number, seed: number): number[] {
  const random = seeded(seed);
  return Array.from({ length: calls }, () => (random() < 0.03 ? 200 + Math.floor(random() * 700) : 5 + Math.floor(random() * 30)));
}
```

```ts starter
function chooseTimeout(times: number[], allowed: number): number {
  const average = times.reduce((sum, t) => sum + t, 0) / times.length;
  return Math.round(average * 3); // "three times the average should be plenty"
}
```

```ts tests
const cutOff = (times: number[], timeout: number) => times.filter((t) => t > timeout).length / times.length;
const check = (times: number[], allowed: number) => {
  const timeout = chooseTimeout(times, allowed);
  assert.ok(cutOff(times, timeout) <= allowed, `a timeout of ${timeout} ms gives up on ${(cutOff(times, timeout) * 100).toFixed(1)}% of healthy calls, and ${allowed * 100}% is allowed`);
  assert.ok(cutOff(times, timeout - 1) > allowed, `${timeout} ms is longer than it has to be: ${timeout - 1} ms also stays within the limit, and a dead server would be noticed sooner`);
};
test('ten calls you can check by hand', () => {
  const times = [9, 100, 12, 11, 10, 8, 14, 13, 15, 7];
  assert.equal(chooseTimeout(times, 0.1), 15, 'one call in ten may be cut off');
  assert.equal(chooseTimeout(times, 0), 100, 'no call may be cut off');
  assert.equal(chooseTimeout([9.4, 30.6, 12.2], 0), 31, 'with 30 ms, the healthy call of 30.6 ms would be cut off');
});
test('at most 1 healthy call in 100 is given up on', () => { check(record(10000, 4), 0.01); });
test('it works for other limits too', () => {
  for (const allowed of [0.001, 0.02, 0.05]) check(record(10000, 5), allowed);
});
test('your list of measurements is left as it was', () => {
  const times = [30, 10, 20];
  chooseTimeout(times, 0);
  assert.deepEqual(times, [30, 10, 20]);
});
```

```ts solution
function chooseTimeout(times: number[], allowed: number): number {
  const sorted = [...times].sort((a, b) => a - b);
  const mayFail = Math.floor(allowed * sorted.length);
  return Math.ceil(sorted[sorted.length - 1 - mayFail]);
}
```

```ts wrong | Sorts the numbers as if they were text
function chooseTimeout(times: number[], allowed: number): number {
  const sorted = [...times].sort();
  return sorted[sorted.length - 1 - Math.floor(allowed * sorted.length)];
}
```

```ts wrong | Uses the slowest call, whatever share was allowed
function chooseTimeout(times: number[], allowed: number): number {
  return Math.max(...times);
}
```

```ts wrong | Rounds down, and cuts off the call it was measured from
function chooseTimeout(times: number[], allowed: number): number {
  const s = [...times].sort((a, b) => a - b); const cut = Math.floor(allowed * s.length); return Math.floor(s[s.length - 1 - cut]);
}
```

hint: Sort a copy of the list from fast to slow. JavaScript sorts numbers as text unless you pass a comparison function.
hint: If 100 calls out of 10,000 may be cut off, the timeout is the slowest of the other 9,900.
why: Print the answers for `record(10000, 4)`: allowing 5% gives a timeout near 34 ms, and allowing 1% gives one of several hundred. That gap is the price of never knowing whether a silent server is slow or dead. Neither number is correct. You choose which mistake to make more often, and design the retry so that the mistake is harmless.

## code | vector-clock | Build the clock that can say "concurrent"
see: logical

A Lamport clock gives A's event 3 and B's event 4 in the chapter's figure, and cannot tell you that neither influenced the other. A vector clock can.

Finish the class. Each machine keeps a counter for every machine it has heard of. `tick()` is called for a local event or before sending: it adds one to the machine's own counter. `receive(remote)` takes the vector from a message: keep the larger value of each counter, then add one to your own. Both return a copy of the vector as it is after the event.

Then write `relation(a, b)`. It returns `'before'` if event `a` happened before `b`, `'after'` for the reverse, `'same'` if the vectors are equal, and `'concurrent'` otherwise. A machine missing from a vector counts as 0.

```ts setup
type Vector = Record<string, number>;
type Relation = 'before' | 'after' | 'same' | 'concurrent';
```

```ts starter
class VectorClock {
  private counts: Vector = {};
  constructor(private me: string) {}

  tick(): Vector {
    this.counts[this.me] = (this.counts[this.me] ?? 0) + 1;
    return { ...this.counts };
  }

  receive(remote: Vector): Vector {
    return this.tick(); // the message is ignored
  }
}

function relation(a: Vector, b: Vector): Relation {
  return 'same';
}
```

```ts tests
/** The exchange in the chapter's figure. */
const figure = () => {
  const [A, B, C] = ['A', 'B', 'C'].map((name) => new VectorClock(name));
  const a1 = A.tick(); const b1 = B.tick(); const c1 = C.tick();
  const a2 = A.tick();
  const b3 = B.receive(a2);
  const b4 = B.tick();
  const c5 = C.receive(b4);
  const a3 = A.tick();
  const c6 = C.tick();
  const a7 = A.receive(c6);
  return { a1, b1, c1, a2, b3, b4, c5, a3, c6, a7 };
};
test('a received message brings its counters with it', () => {
  const f = figure();
  assert.deepEqual(f.b3, { A: 2, B: 2 }, 'B after receiving from A');
  assert.deepEqual(f.c5, { A: 2, B: 3, C: 2 }, 'C after receiving from B');
  assert.deepEqual(f.a7, { A: 4, B: 3, C: 3 }, 'A after receiving from C');
});
test('older news about a third machine does not overwrite newer news', () => {
  const a = new VectorClock('A');
  a.receive({ C: 5 });
  assert.deepEqual(a.receive({ B: 1, C: 2 }), { A: 2, B: 1, C: 5 }, 'B had last heard of C at 2, and A already knows of 5');
});
test('what was returned earlier does not change later', () => {
  assert.deepEqual(figure().a1, { A: 1 }, 'return a copy, not the live object');
});
test('a cause comes before its effect, however long the chain', () => {
  const f = figure();
  assert.equal(relation(f.a2, f.b3), 'before');
  assert.equal(relation(f.a2, f.c5), 'before', 'A influenced C through B');
  assert.equal(relation(f.a7, f.b1), 'after');
  assert.equal(relation(f.b4, f.b4), 'same');
});
test('A’s event 3 and B’s event 4 are concurrent', () => {
  const f = figure();
  assert.equal(relation(f.a3, f.b4), 'concurrent');
  assert.equal(relation(f.b4, f.a3), 'concurrent');
});
test('two machines that never spoke are concurrent', () => {
  const f = figure();
  assert.equal(relation(f.a1, f.c1), 'concurrent', 'a missing machine counts as 0');
});
```

```ts solution
class VectorClock {
  private counts: Vector = {};
  constructor(private me: string) {}

  tick(): Vector {
    this.counts[this.me] = (this.counts[this.me] ?? 0) + 1;
    return { ...this.counts };
  }

  receive(remote: Vector): Vector {
    for (const [name, n] of Object.entries(remote)) this.counts[name] = Math.max(this.counts[name] ?? 0, n);
    return this.tick();
  }
}

function relation(a: Vector, b: Vector): Relation {
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  const aAhead = names.some((n) => (a[n] ?? 0) > (b[n] ?? 0));
  const bAhead = names.some((n) => (b[n] ?? 0) > (a[n] ?? 0));
  if (aAhead && bAhead) return 'concurrent';
  if (aAhead) return 'after';
  return bAhead ? 'before' : 'same';
}
```

```ts wrong | Compares the sums, which is a Lamport clock again
class VectorClock {
  private counts: Vector = {};
  constructor(private me: string) {}
  tick(): Vector { this.counts[this.me] = (this.counts[this.me] ?? 0) + 1; return { ...this.counts }; }
  receive(remote: Vector): Vector {
    for (const [name, n] of Object.entries(remote)) this.counts[name] = Math.max(this.counts[name] ?? 0, n);
    return this.tick();
  }
}
function relation(a: Vector, b: Vector): Relation {
  const sum = (v: Vector) => Object.values(v).reduce((s, n) => s + n, 0);
  return sum(a) === sum(b) ? 'same' : sum(a) < sum(b) ? 'before' : 'after';
}
```

```ts wrong | Looks only at the machines named in the first vector
class VectorClock {
  private counts: Vector = {};
  constructor(private me: string) {}
  tick(): Vector { this.counts[this.me] = (this.counts[this.me] ?? 0) + 1; return { ...this.counts }; }
  receive(remote: Vector): Vector {
    for (const [name, n] of Object.entries(remote)) this.counts[name] = Math.max(this.counts[name] ?? 0, n);
    return this.tick();
  }
}
function relation(a: Vector, b: Vector): Relation {
  const names = Object.keys(a);
  const aAhead = names.some((n) => a[n] > (b[n] ?? 0));
  const bAhead = names.some((n) => a[n] < (b[n] ?? 0));
  if (aAhead && bAhead) return 'concurrent';
  return aAhead ? 'after' : bAhead ? 'before' : 'same';
}
```

```ts wrong | Copies the counters of the message over its own
class VectorClock {
  private counts: Vector = {};
  constructor(private me: string) {}
  tick(): Vector { this.counts[this.me] = (this.counts[this.me] ?? 0) + 1; return { ...this.counts }; }
  receive(remote: Vector): Vector { this.counts = { ...this.counts, ...remote, [this.me]: Math.max(this.counts[this.me] ?? 0, remote[this.me] ?? 0) }; return this.tick(); }
}
function relation(a: Vector, b: Vector): Relation {
  let less = false, more = false;
  for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) { const x = a[n] ?? 0, y = b[n] ?? 0; if (x < y) less = true; if (x > y) more = true; }
  return less && more ? 'concurrent' : less ? 'before' : more ? 'after' : 'same';
}
```

hint: In `receive`, take `Math.max` for each name in `remote`, then let `tick()` do the rest.
hint: For `relation`, ask two questions: is any counter larger in `a`, and is any counter larger in `b`? The four answers are the four results.
hint: Collect the names from both vectors first, and read a missing one as `?? 0`.
why: The number 4 told you nothing about 3. The vectors do, and the price is one counter per machine on every message. That is why the systems that use them try to keep the number of writers small.

## code | siblings | Keep Ben's caption
see: skew

Ana and Ben edit the same caption on two nodes. Ana's node runs 150 ms fast, so "last write wins" keeps her earlier text and discards Ben's. Replace the rule.

Write `keep(versions)`. Each version carries the vector clock it was written with. Return the versions that are not older than any other one, in the order they came. If one version descends from all the others, that leaves one. If two are concurrent, return both, so that the application can merge them or ask the user.

`relation(a, b)` from the last task is given.

```ts setup
type Vector = Record<string, number>;
interface Version { text: string; stamp: number; clock: Vector }
function relation(a: Vector, b: Vector): 'before' | 'after' | 'same' | 'concurrent' {
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  const aAhead = names.some((n) => (a[n] ?? 0) > (b[n] ?? 0));
  const bAhead = names.some((n) => (b[n] ?? 0) > (a[n] ?? 0));
  return aAhead && bAhead ? 'concurrent' : aAhead ? 'after' : bAhead ? 'before' : 'same';
}
```

```ts starter
function keep(versions: Version[]): Version[] {
  const last = versions.reduce((a, b) => (b.stamp > a.stamp ? b : a));
  return [last];
}
```

```ts tests
const texts = (versions: Version[]) => keep(versions).map((v) => v.text);
const start: Version = { text: 'Beach', stamp: 0, clock: { n1: 1 } };
test('two captions written without knowing of each other are both kept', () => {
  const ana = { text: 'Sunset', stamp: 150, clock: { n1: 2 } };
  const ben = { text: 'Dusk', stamp: 100, clock: { n1: 1, n2: 1 } };
  assert.deepEqual(texts([start, ana, ben]), ['Sunset', 'Dusk'], 'the old "Beach" goes, and neither new caption is lost');
});
test('Ben read Ana’s caption first, so his replaces it, whatever the clocks say', () => {
  const ana = { text: 'Sunset', stamp: 150, clock: { n1: 2 } };
  const ben = { text: 'Dusk', stamp: 100, clock: { n1: 2, n2: 1 } };
  assert.deepEqual(texts([ana, ben]), ['Dusk']);
  assert.deepEqual(texts([ben, ana]), ['Dusk'], 'the order of arrival must not matter');
});
test('a version that merges both replaces both', () => {
  const ana = { text: 'Sunset', stamp: 150, clock: { n1: 2 } };
  const ben = { text: 'Dusk', stamp: 100, clock: { n1: 1, n2: 1 } };
  const merged = { text: 'Sunset at dusk', stamp: 90, clock: { n1: 3, n2: 1 } };
  assert.deepEqual(texts([ana, merged, ben]), ['Sunset at dusk']);
});
test('three versions: one is replaced, two are in conflict', () => {
  const ana = { text: 'Sunset', stamp: 150, clock: { n1: 2 } };
  const ben = { text: 'Dusk', stamp: 100, clock: { n1: 1, n2: 1 } };
  const anaAgain = { text: 'Sunset!', stamp: 160, clock: { n1: 3 } };
  assert.deepEqual(texts([ana, ben, anaAgain]), ['Dusk', 'Sunset!'], 'compare each version with every other one, not only with its neighbor');
});
test('a single version stays', () => { assert.deepEqual(texts([start]), ['Beach']); });
```

```ts solution
function keep(versions: Version[]): Version[] {
  return versions.filter((v) => !versions.some((other) => relation(v.clock, other.clock) === 'before'));
}
```

```ts wrong | Keeps only the version that beats all others, so a conflict leaves nothing
function keep(versions: Version[]): Version[] {
  return versions.filter((v) => versions.every((other) => other === v || relation(v.clock, other.clock) === 'after'));
}
```

```ts wrong | Settles concurrent versions by the time stamp
function keep(versions: Version[]): Version[] {
  const latest = versions.filter((v) => !versions.some((other) => relation(v.clock, other.clock) === 'before'));
  return [latest.reduce((a, b) => (b.stamp > a.stamp ? b : a))];
}
```

```ts wrong | Compares each version only with the last one it kept
function keep(versions: Version[]): Version[] {
  let out: Version[] = [];
  for (const v of versions) { if (out.length && relation(out[out.length - 1].clock, v.clock) === 'before') out = [v]; else if (!out.length || relation(v.clock, out[out.length - 1].clock) === 'concurrent') out.push(v); }
  return out;
}
```

hint: A version can go if some other version happened after it. That is `relation(v.clock, other.clock) === 'before'`.
hint: The time stamp is not needed anywhere in the answer.
why: Last write wins never reports an error, so nobody learns that a caption was lost. Keeping both versions turns silent data loss into a visible question, which somebody then has to answer: the application must be written to merge.
