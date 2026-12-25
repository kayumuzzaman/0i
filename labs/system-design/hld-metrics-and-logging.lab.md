---
title: Shrink a sample, roll it up, and page for the right reason
minutes: 40
goal: Encode timestamps the way Gorilla does, build rollups that keep what can be combined, and write an alert that neither flaps nor misses the incident.
---
The platform takes 667,000 samples a second. You will write the parts that decide what they cost and whether the on-call engineer hears about an incident once.

## code | timestamps | Count the bits of a timestamp
see: storage

After the first two, a timestamp is stored as `change = gap now − gap before` (in ms). Write `timeBits(times)`, returning the bits used by each timestamp **from the third on**:

| change | bits |
|---|---|
| 0 | 1 |
| −63 to 64 | 9 |
| −255 to 256 | 12 |
| −2047 to 2048 | 16 |
| anything else | 36 |

```ts starter
function timeBits(times: number[]): number[] {
  return times.slice(2).map(() => 64);
}
```

```ts tests
test('scrapes exactly on schedule cost one bit each', () => {
  assert.deepEqual(timeBits([0, 15_000, 30_000, 45_000]), [1, 1]);
});
test('the chapter’s 2 ms late scrape: 9 bits, and 9 again on the way back', () => {
  assert.deepEqual(timeBits([0, 15_000, 30_000, 45_002, 60_000]), [1, 9, 9]);
});
test('the edges of each range', () => {
  const one = (change: number) => timeBits([0, 10_000, 20_000 + change])[0];
  assert.deepEqual([64, 65, -63, -64].map(one), [9, 12, 9, 12]);
  assert.deepEqual([256, 2048, 2049].map(one), [12, 16, 36]);
});
test('early scrapes have edges too', () => {
  const one = (change: number) => timeBits([0, 10_000, 20_000 + change])[0];
  assert.deepEqual([-255, -256, -2047, -2048].map(one), [12, 16, 16, 36]);
});
test('the gap is compared with the one just before it', () => {
  assert.deepEqual(timeBits([0, 10_000, 20_000, 35_000, 50_000]), [1, 36, 1], 'a new, steady interval costs one long code and then one bit each');
});
```

```ts solution
function timeBits(times: number[]): number[] {
  return times.slice(2).map((t, i) => {
    const change = t - (times[i + 1] as number) - ((times[i + 1] as number) - (times[i] as number));
    if (change === 0) return 1;
    if (change >= -63 && change <= 64) return 9;
    if (change >= -255 && change <= 256) return 12;
    if (change >= -2047 && change <= 2048) return 16;
    return 36;
  });
}
```

```ts wrong | Stores how far each time is from a 15 second schedule, not the change in the gap
function timeBits(times: number[]): number[] {
  return times.slice(2).map((t, i) => {
    const change = t - (times[0] as number) - (i + 2) * 15_000;
    if (change === 0) return 1;
    if (change >= -63 && change <= 64) return 9;
    if (change >= -255 && change <= 256) return 12;
    if (change >= -2047 && change <= 2048) return 16;
    return 36;
  });
}
```

```ts wrong | Compares every gap with the first one
function timeBits(times: number[]): number[] {
  const first = (times[1] as number) - (times[0] as number);
  return times.slice(2).map((t, i) => {
    const change = t - (times[i + 1] as number) - first;
    if (change === 0) return 1;
    if (change >= -63 && change <= 64) return 9;
    if (change >= -255 && change <= 256) return 12;
    if (change >= -2047 && change <= 2048) return 16;
    return 36;
  });
}
```

hint: You need three times to know a change in the gap.
why: Regular scrapes cost one bit of time each. A few milliseconds of jitter costs nine, which is why collectors try to keep the schedule.

## code | rollup | Keep what can be combined
see: downsampling

Write `merge(a, b)` for two rollups of adjacent periods, and `p99(buckets)` for a merged latency histogram. A rollup has `min`, `max`, `sum`, `count` and `buckets`: counts of requests per latency range, with upper bounds `BOUNDS`. `p99` returns the upper bound of the bucket holding the request at rank `ceil(0.99 × total)`.

```ts setup
const BOUNDS = [100, 250, 500, 1000, 2500];
type Rollup = { min: number; max: number; sum: number; count: number; buckets: number[] };
```

```ts starter
function merge(a: Rollup, b: Rollup): Rollup {
  return a;
}

function p99(buckets: number[]): number {
  return BOUNDS[0] as number;
}
```

```ts tests
const quiet: Rollup = { min: 20, max: 240, sum: 90_000, count: 1000, buckets: [900, 100, 0, 0, 0] };
const slow: Rollup = { min: 40, max: 900, sum: 30_000, count: 100, buckets: [10, 10, 30, 50, 0] };
test('merging keeps the spike and adds sums, counts and buckets', () => {
  assert.deepEqual(merge(quiet, slow), { min: 20, max: 900, sum: 120_000, count: 1100, buckets: [910, 110, 30, 50, 0] });
});
test('the percentile of the whole comes from the added buckets', () => {
  assert.equal(p99(merge(quiet, slow).buckets), 1000);
  assert.equal(p99(quiet.buckets), 250);
  assert.equal(p99(slow.buckets), 1000);
});
test('many quiet minutes dilute one slow minute, as they should', () => {
  let all = slow;
  for (let i = 0; i < 59; i += 1) all = merge(all, quiet);
  assert.equal(p99(all.buckets), 250);
});
test('the order of the two periods does not matter', () => {
  assert.deepEqual(merge(slow, quiet), merge(quiet, slow));
});
test('the rank is rounded up, and the request at that rank is included', () => {
  assert.equal(p99([99, 1, 0, 0, 0]), 100, 'of 100 requests, the one at rank 99 is still in the first bucket');
  assert.equal(p99([148, 2, 0, 0, 0]), 250, 'of 150 requests, 0.99 × 150 is 148.5, so the rank is 149');
});
```

```ts solution
function merge(a: Rollup, b: Rollup): Rollup {
  return {
    min: Math.min(a.min, b.min),
    max: Math.max(a.max, b.max),
    sum: a.sum + b.sum,
    count: a.count + b.count,
    buckets: a.buckets.map((n, i) => n + (b.buckets[i] as number)),
  };
}

function p99(buckets: number[]): number {
  const total = buckets.reduce((s, n) => s + n, 0);
  let seen = 0;
  for (let i = 0; i < buckets.length; i += 1) {
    seen += buckets[i] as number;
    if (seen >= Math.ceil(0.99 * total)) return BOUNDS[i] as number;
  }
  return BOUNDS[BOUNDS.length - 1] as number;
}
```

```ts wrong | Averages the two sides
function merge(a: Rollup, b: Rollup): Rollup {
  return {
    min: Math.min(a.min, b.min), max: (a.max + b.max) / 2, sum: (a.sum + b.sum) / 2, count: a.count + b.count,
    buckets: a.buckets.map((n, i) => n + (b.buckets[i] as number)),
  };
}
function p99(buckets: number[]): number {
  const total = buckets.reduce((s, n) => s + n, 0);
  let seen = 0;
  for (let i = 0; i < buckets.length; i += 1) {
    seen += buckets[i] as number;
    if (seen >= Math.ceil(0.99 * total)) return BOUNDS[i] as number;
  }
  return BOUNDS[BOUNDS.length - 1] as number;
}
```

```ts wrong | Rounds the rank down
function merge(a: Rollup, b: Rollup): Rollup {
  return {
    min: Math.min(a.min, b.min), max: Math.max(a.max, b.max), sum: a.sum + b.sum, count: a.count + b.count,
    buckets: a.buckets.map((n, i) => n + (b.buckets[i] as number)),
  };
}
function p99(buckets: number[]): number {
  const rank = Math.floor(0.99 * buckets.reduce((s, n) => s + n, 0));
  let seen = 0;
  for (let i = 0; i < buckets.length; i += 1) {
    seen += buckets[i] as number;
    if (seen >= rank) return BOUNDS[i] as number;
  }
  return BOUNDS[BOUNDS.length - 1] as number;
}
```

hint: Every field has its own way to combine: smallest, largest, added.
why: Buckets add across minutes and servers. Percentiles do not: in the chapter the average of 60 per-minute values was 230 ms for a true 864 ms.

## code | alert | Page once for the real incident
see: alerting

A rule is evaluated every 15 seconds. Write `firing(samples, i)`: is the condition true at evaluation `i`? A notification is sent each time it turns from false to true. On the day below, you want **exactly one**, soon after the incident starts.

```ts setup
// Latency in ms every 15 s: quiet, two one-minute spikes, then a 20 minute incident that dips now and then.
const day = [
  ...Array(100).fill(120), ...Array(4).fill(450), ...Array(100).fill(120), ...Array(4).fill(550), ...Array(100).fill(120),
  ...Array.from({ length: 80 }, (_, k) => (k % 10 === 9 ? 275 : 450)),
  ...Array(100).fill(120),
] as number[];
const START = 308;
```

```ts starter
function firing(samples: number[], i: number): boolean {
  return (samples[i] as number) > 300;
}
```

```ts tests
function notifications(samples: number[] = day) {
  const at: number[] = [];
  let before = false;
  samples.forEach((_, i) => {
    const now = firing(samples, i);
    if (now && !before) at.push(i);
    before = now;
  });
  return at;
}
test('one notification: no pages for spikes, no flapping', () => {
  assert.equal(notifications().length, 1, 'notifications at evaluations ' + notifications().join(', '));
});
test('it arrives within 5 minutes of the incident starting', () => {
  const first = notifications()[0] ?? -1;
  assert.ok(first >= START && first <= START + 20, 'first notification at evaluation ' + first);
});
test('it is quiet again 10 minutes after the incident', () => {
  assert.equal(firing(day, START + 80 + 40), false);
});
test('the same rule works on a day where the incident comes earlier', () => {
  const at = notifications(day.slice(150));
  assert.equal(at.length, 1, 'notifications at evaluations ' + at.join(', '));
  assert.ok(at[0] >= START - 150 && at[0] <= START - 130, 'decide from the samples, not from when the incident is known to start');
});
```

```ts solution
function firing(samples: number[], i: number): boolean {
  const window = samples.slice(Math.max(0, i - 19), i + 1);
  return window.reduce((s, v) => s + v, 0) / window.length > 300;
}
```

```ts wrong | Requires every sample of 5 minutes to be above, so each dip resets it
function firing(samples: number[], i: number): boolean {
  return i >= 19 && samples.slice(i - 19, i + 1).every((v) => v > 300);
}
```

```ts wrong | Requires one minute above, so each dip ends the alert and starts another
function firing(samples: number[], i: number): boolean {
  return i >= 3 && samples.slice(i - 3, i + 1).every((v) => v > 300);
}
```

```ts wrong | Knows when the incident starts
function firing(samples: number[], i: number): boolean {
  return i >= START && i < START + 80;
}
```

hint: A condition that one sample can switch off will be switched off. Summarize a window in the query instead.
why: Smoothing belongs in the query, over a window, not in a timer that any single sample resets. Burn-rate alerts take the same idea further with two windows.
