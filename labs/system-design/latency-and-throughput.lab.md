---
title: Measure the tail and keep it short
minutes: 45
goal: Compute percentiles that survive merging, load a queue until it bends, hedge a slow call without doubling the load, and size a pool so that a slow database does not take the service down.
---
A dashboard for the photo app says "120 ms on average" and users say it is slow. Both are right. In this lab you build the measurements that would have shown the problem, then you change the two things that cause it: waiting and fan-out.

## code | percentile | Merge two servers without lying
see: percentiles

Each server keeps a histogram: `counts[i]` is the number of requests that took between `i * 25` and `(i + 1) * 25` milliseconds. Write two functions.

`merge(a, b)` returns one new histogram for both servers and leaves `a` and `b` as they are. The two arrays may have different lengths.

`percentile(counts, p)` returns the upper edge, in milliseconds, of the first band at which at least `p` percent of all requests have been counted. It returns 0 for a histogram without requests.

```ts setup
const BAND = 25;
```

```ts starter
function merge(a: number[], b: number[]): number[] {
  return a.map((n, i) => (n + b[i]) / 2);
}

function percentile(counts: number[], p: number): number {
  const total = counts.reduce((x, y) => x + y, 0);
  const sum = counts.reduce((acc, n, i) => acc + n * (i + 0.5) * BAND, 0);
  return sum / total; // this is the mean
}
```

```ts tests
const at = (...parts: [number, number][]) => {
  const counts = Array(Math.max(...parts.map(([ms]) => Math.floor(ms / 25))) + 1).fill(0);
  for (const [ms, n] of parts) counts[Math.floor(ms / 25)] += n;
  return counts as number[];
};
test('the median, p95 and p99 of 1,000 requests', () => {
  const h = at([80, 940], [300, 45], [900, 15]);
  assert.equal(percentile(h, 50), 100, 'p50');
  assert.equal(percentile(h, 95), 325, 'p95: 940 are not enough, 985 are');
  assert.equal(percentile(h, 99), 925, 'p99');
});
test('exactly p percent is enough', () => {
  assert.equal(percentile(at([10, 99], [500, 1]), 99), 25);
  assert.equal(percentile(at([10, 98], [500, 2]), 99), 525);
});
test('the p99 of a busy fast server and a quiet slow one is not the average of the two', () => {
  const a = at([150, 9890], [190, 110]);
  const b = at([300, 98], [790, 2]);
  assert.equal(percentile(a, 99), 200, 'server A');
  assert.equal(percentile(b, 99), 800, 'server B');
  assert.equal(percentile(merge(a, b), 99), 200, 'both: B serves 1 request in 101, so it hardly shows. Averaging says 500');
});
test('merging adds the counts, whichever histogram is longer', () => {
  assert.deepEqual(merge([1, 2], [10, 20, 30]), [11, 22, 30]);
  assert.deepEqual(merge([10, 20, 30], [1, 2]), [11, 22, 30]);
  const a = [1, 2]; const b = [10, 20, 30];
  merge(a, b);
  assert.deepEqual([a, b], [[1, 2], [10, 20, 30]], 'the counts of server A and B must not change');
});
test('no requests, no percentile', () => { assert.equal(percentile([], 99), 0); assert.equal(percentile([0, 0], 50), 0); });
```

```ts solution
function merge(a: number[], b: number[]): number[] {
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? 0) + (b[i] ?? 0));
}

function percentile(counts: number[], p: number): number {
  const total = counts.reduce((x, y) => x + y, 0);
  if (total === 0) return 0;
  let seen = 0;
  for (let i = 0; i < counts.length; i += 1) {
    seen += counts[i];
    if (seen * 100 >= p * total) return (i + 1) * BAND;
  }
  return counts.length * BAND;
}
```

```ts wrong | Gives both servers the same weight, whatever they served
function merge(a: number[], b: number[]): number[] {
  const sum = (x: number[]) => x.reduce((s, n) => s + n, 0) || 1;
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? 0) / sum(a) + (b[i] ?? 0) / sum(b));
}
function percentile(counts: number[], p: number): number {
  const total = counts.reduce((x, y) => x + y, 0);
  if (total === 0) return 0;
  let seen = 0;
  for (let i = 0; i < counts.length; i += 1) { seen += counts[i]; if (seen * 100 >= p * total) return (i + 1) * BAND; }
  return counts.length * BAND;
}
```

```ts wrong | Loses the slow bands when the other histogram is shorter
function merge(a: number[], b: number[]): number[] {
  return a.map((n, i) => n + (b[i] ?? 0));
}
function percentile(counts: number[], p: number): number {
  const total = counts.reduce((x, y) => x + y, 0);
  if (total === 0) return 0;
  let seen = 0;
  for (let i = 0; i < counts.length; i += 1) { seen += counts[i]; if (seen * 100 >= p * total) return (i + 1) * BAND; }
  return counts.length * BAND;
}
```

```ts wrong | Adds B's counts into A's own histogram
function merge(a: number[], b: number[]): number[] { b.forEach((n, i) => { a[i] = (a[i] ?? 0) + n; }); return a; }
function percentile(counts: number[], p: number): number {
  const total = counts.reduce((x, y) => x + y, 0);
  if (!total) return 0;
  let seen = 0;
  for (let i = 0; i < counts.length; i++) { seen += counts[i]; if (seen / total * 100 >= p) return (i + 1) * BAND; }
  return counts.length * BAND;
}
```

hint: Walk through the bands and add up the counts. Stop at the first band where the sum reaches `p` percent of the total.
hint: Compare `seen * 100 >= p * total` instead of dividing, and you avoid rounding trouble at the exact limit.
hint: In `merge`, make the result as long as the longer histogram and count a missing band as 0.
why: A histogram can be merged across servers, minutes and regions, and a finished percentile cannot. If your metrics store only keeps the p99 of each server, no query you write later can give you the p99 of the service.

## code | queue | Find the load your servers can carry
see: saturation

One worker needs 20 ms per request on average, and requests arrive at random moments. Write `simulate(gaps, work)`. Request `i` arrives `gaps[i]` ms after the one before it (the first one `gaps[0]` ms after time 0) and needs `work[i]` ms. The worker serves them in the order of arrival, one at a time. Return the average response time, which is waiting plus service.

Then write `maxRate(limitMs, serviceMs)`. It uses the chapter's formula to return the highest number of requests **per second** at which the average response time stays at `limitMs`. If one request alone takes longer than the limit, no rate will do: return 0.

```ts setup
/** n random values with the given average, spread the way arrivals and service times are in the simple model. */
function randomTimes(n: number, average: number, random: () => number): number[] {
  return Array.from({ length: n }, () => -average * Math.log(1 - random()));
}
```

```ts starter
function simulate(gaps: number[], work: number[]): number {
  // Every request starts the moment it arrives. Does it?
  return work.reduce((a, b) => a + b, 0) / work.length;
}

function maxRate(limitMs: number, serviceMs: number): number {
  return 1000 / serviceMs;
}
```

```ts tests
test('three requests by hand: the second and the third have to wait', () => {
  // Arrivals at 0, 10 and 20. Finished at 20, 40 and 60. Response times 20, 30 and 40.
  assert.close(simulate([0, 10, 10], [20, 20, 20]), 30, 1e-9);
});
test('after a pause the worker is free again, and it does not work ahead', () => {
  assert.close(simulate([0, 100, 10], [20, 20, 20]), (20 + 20 + 30) / 3, 1e-9);
});
test('at 50% load the average is about twice the service time', () => {
  const r = seeded(4);
  assert.close(simulate(randomTimes(200000, 40, r), randomTimes(200000, 20, r)), 40, 3);
});
test('at 90% load it is about ten times, with the same worker', () => {
  const r = seeded(4);
  assert.close(simulate(randomTimes(400000, 20 / 0.9, r), randomTimes(400000, 20, r)), 200, 30);
});
test('100 ms on average allows 40 requests per second, not 50', () => {
  assert.close(maxRate(100, 20), 40, 1e-9);
  assert.close(maxRate(40, 20), 25, 1e-9, 'half the load for 40 ms');
  assert.close(maxRate(200, 20), 45, 1e-9, 'only 5 more for twice the wait');
});
test('a limit below the service time cannot be met at any rate', () => { assert.equal(maxRate(15, 20), 0); });
```

```ts solution
function simulate(gaps: number[], work: number[]): number {
  let arrives = 0;
  let free = 0;
  let total = 0;
  for (let i = 0; i < gaps.length; i += 1) {
    arrives += gaps[i];
    free = Math.max(free, arrives) + work[i];
    total += free - arrives;
  }
  return total / gaps.length;
}

function maxRate(limitMs: number, serviceMs: number): number {
  const utilization = Math.max(0, 1 - serviceMs / limitMs);
  return (utilization * 1000) / serviceMs;
}
```

```ts wrong | Lets the worker save up its idle time for later
function simulate(gaps: number[], work: number[]): number {
  let arrives = 0; let free = 0; let total = 0;
  for (let i = 0; i < gaps.length; i += 1) { arrives += gaps[i]; free += work[i]; total += Math.max(work[i], free - arrives); }
  return total / gaps.length;
}
function maxRate(limitMs: number, serviceMs: number): number {
  return (Math.max(0, 1 - serviceMs / limitMs) * 1000) / serviceMs;
}
```

```ts wrong | Reports the waiting time and leaves out the work
function simulate(gaps: number[], work: number[]): number {
  let arrives = 0; let free = 0; let total = 0;
  for (let i = 0; i < gaps.length; i += 1) { arrives += gaps[i]; const start = Math.max(free, arrives); total += start - arrives; free = start + work[i]; }
  return total / gaps.length;
}
function maxRate(limitMs: number, serviceMs: number): number {
  return (Math.max(0, 1 - serviceMs / limitMs) * 1000) / serviceMs;
}
```

hint: Keep two times: when the request arrives and when the worker is free. Work starts at the later of the two.
hint: Solve the formula for the utilization: `limit = service / (1 - u)` gives `u = 1 - service / limit`. One worker can do `1000 / serviceMs` requests per second at most.
why: The step from 40 to 45 requests per second is 12% more work and twice the response time. This is why autoscaling starts at 60 or 70%: the last servers you add before the bend are cheap compared with the latency after it.

## code | hedge | Hedge the slow call, not all of them
see: tail-at-scale

The front page needs 20 backend calls, so 18% of page loads meet a call beyond some backend's p99. Write `hedged(call, waitMs)`. `call()` starts one request to a replica and returns how many milliseconds that request will take.

If the first request takes `waitMs` or less, its time is the answer and no second one is sent. Otherwise a second request starts at `waitMs`, and whichever finishes first wins. Return `ms`, the time until the first answer, and `sent`, how many requests were made.

Then write `pageTime(calls)`, the time of a page that waits for all its calls in parallel.

```ts setup
/** A backend whose p95 is 10 ms, and whose slowest 5% take a full second. */
function backend(random: () => number): () => number {
  return () => (random() < 0.95 ? 2 + random() * 8 : 1000);
}
```

```ts starter
function hedged(call: () => number, waitMs: number): { ms: number; sent: number } {
  return { ms: call(), sent: 1 };
}

function pageTime(calls: number[]): number {
  return calls.reduce((a, b) => a + b, 0);
}
```

```ts tests
const script = (...times: number[]) => { const queue = [...times]; return () => queue.shift() ?? 9999; };
test('a fast answer needs no second request', () => {
  assert.deepEqual(hedged(script(8, 3), 10), { ms: 8, sent: 1 });
  assert.deepEqual(hedged(script(10, 3), 10), { ms: 10, sent: 1 }, 'an answer at exactly 10 ms is still in time');
  let started = 0;
  hedged(() => { started += 1; return 8; }, 10);
  assert.equal(started, 1, 'requests that were really started');
});
test('the second request starts at 10 ms, so its answer comes at 14', () => {
  assert.deepEqual(hedged(script(1000, 4), 10), { ms: 14, sent: 2 });
});
test('if the first one is quicker after all, it wins', () => {
  assert.deepEqual(hedged(script(12, 50), 10), { ms: 12, sent: 2 });
});
test('a page is as slow as its slowest call', () => { assert.equal(pageTime([10, 10, 1000, 10, 10]), 1000); });
test('2,000 pages of 20 calls: one slow page in 20 instead of two in three, for 5% more requests', () => {
  const slowPages = (wait: number) => {
    const call = backend(seeded(11));
    let slow = 0; let sent = 0;
    for (let page = 0; page < 2000; page += 1) {
      const calls = Array.from({ length: 20 }, () => { const r = hedged(call, wait); sent += r.sent; return r.ms; });
      if (pageTime(calls) >= 1000) slow += 1;
    }
    return { slow: slow / 2000, extra: sent / 40000 - 1 };
  };
  assert.close(slowPages(Infinity).slow, 0.64, 0.04, 'without hedging');
  const with10 = slowPages(10);
  assert.close(with10.slow, 0.05, 0.02, 'hedged at the p95');
  assert.close(with10.extra, 0.05, 0.01, 'extra requests, as a share');
});
```

```ts solution
function hedged(call: () => number, waitMs: number): { ms: number; sent: number } {
  const first = call();
  if (first <= waitMs) return { ms: first, sent: 1 };
  const second = waitMs + call();
  return { ms: Math.min(first, second), sent: 2 };
}

function pageTime(calls: number[]): number {
  return Math.max(...calls);
}
```

```ts wrong | Sends both copies at once, which doubles the load on every backend
function hedged(call: () => number, waitMs: number): { ms: number; sent: number } {
  return { ms: Math.min(call(), call()), sent: 2 };
}
function pageTime(calls: number[]): number { return Math.max(...calls); }
```

```ts wrong | Gives up on the first request instead of racing it
function hedged(call: () => number, waitMs: number): { ms: number; sent: number } {
  const first = call();
  if (first <= waitMs) return { ms: first, sent: 1 };
  return { ms: waitMs + call(), sent: 2 };
}
function pageTime(calls: number[]): number { return Math.max(...calls); }
```

```ts wrong | Starts the second request in any case and does not report it
function hedged(call: () => number, waitMs: number): { ms: number; sent: number } {
  const first = call(), second = call();
  if (first <= waitMs) return { ms: first, sent: 1 };
  return { ms: Math.min(first, waitMs + second), sent: 2 };
}
function pageTime(calls: number[]): number { return Math.max(...calls); }
```

```ts wrong | Hedges an answer that arrived exactly in time
function hedged(call: () => number, waitMs: number): { ms: number; sent: number } {
  const first = call();
  if (first < waitMs) return { ms: first, sent: 1 };
  return { ms: Math.min(first, waitMs + call()), sent: 2 };
}
function pageTime(calls: number[]): number { return Math.max(...calls); }
```

hint: Call `call()` a second time only when the first took longer than `waitMs`.
hint: The second request does not start at 0. Its answer arrives at `waitMs` plus its own time.
why: Two slow answers in a row are rare, so a second try removes most of the tail. Waiting for the p95 first is what keeps it cheap: only 1 call in 20 is sent twice. It is safe here because these are reads. Do the same to "charge the card" and 1 customer in 20 may pay twice.

## number | littles | Watch slowness fill a pool
see: littles-law

The feed service handles 800 requests per second. Each one holds a database connection for the whole 25 ms it takes. The pool has 60 connections.

field: Connections in use on average, on a normal day || 20 || 1% || connections
field: Connections needed when the database slows down and a request takes 1.5 s || 1200 || 1% || connections
field: The longest response time the pool can carry at 800 requests per second || 75 || 1% || ms

hint: Requests in progress equal the arrival rate times the response time, in seconds.
hint: For the last field, turn it round: 60 connections divided by 800 requests per second.
why: The pool looks three times too large on a normal day, and it is empty as soon as the average passes 75 ms. The traffic never changed. A timeout a little above the normal response time gives the connections back before that happens, and a pool twenty times larger would only move the crowd to the database.
