---
title: Find the slow query and decide who gets paged
minutes: 40
goal: Combine latency histograms correctly, read a trace for where the time went, keep it joined across a queue, and alert on burn rate.
---
The feed is slow for some users and every server says it is healthy. You will follow the chapter's route from a number, to a trace, to a decision about waking someone, writing the small pieces of tooling each step needs.

## code | fleet-p99 | The 99th percentile of the whole fleet
see: histograms

This dashboard function computes each server's 99th percentile and averages them. It reports about 520 ms when users see under 80. Fix `fleetQuantile(servers, q)`. Each server is a list of bucket counts for the same `bounds`; the last count is everything above the last bound. `estimate` is given and works on one list of counts.

```ts setup
const bounds = [10, 25, 50, 100, 250, 500, 1000];
function estimate(counts: number[], q: number): number {
  const total = counts.reduce((a, b) => a + b, 0);
  const rank = q * total;
  let seen = 0;
  for (let i = 0; i < counts.length; i += 1) {
    if (seen + counts[i] >= rank && counts[i] > 0) {
      if (i === bounds.length) return bounds[i - 1];
      const lower = i === 0 ? 0 : bounds[i - 1];
      return lower + ((rank - seen) / counts[i]) * (bounds[i] - lower);
    }
    seen += counts[i];
  }
  return NaN;
}
```

```ts starter
function fleetQuantile(servers: number[][], q: number): number {
  return servers.reduce((sum, counts) => sum + estimate(counts, q), 0) / servers.length;
}
```

```ts tests
const a = [0, 8000, 1900, 100, 0, 0, 0, 0];
const b = [0, 38, 12, 0, 0, 0, 50, 0];
test('one server is just its own histogram', () => {
  assert.close(fleetQuantile([a], 0.99), 50, 0.01);
});
test('a busy server and a quiet one: the 99th percentile is 74.5 ms', () => {
  assert.close(fleetQuantile([a, b], 0.99), 74.5, 0.01, 'percentiles cannot be averaged: what can be added?');
});
test('splitting the same traffic over more servers changes nothing', () => {
  const half = a.map((n) => n / 2);
  assert.close(fleetQuantile([half, half, b], 0.99), 74.5, 0.01);
});
```

```ts solution
function fleetQuantile(servers: number[][], q: number): number {
  const merged = servers[0].map((_, i) => servers.reduce((sum, counts) => sum + counts[i], 0));
  return estimate(merged, q);
}
```

```ts wrong | Weights each server's percentile by its traffic, which is still an average of percentiles
function fleetQuantile(servers: number[][], q: number): number {
  const size = (c: number[]) => c.reduce((x, y) => x + y, 0);
  const total = servers.reduce((s, c) => s + size(c), 0);
  return servers.reduce((s, c) => s + estimate(c, q) * size(c), 0) / total;
}
```

hint: Add the counts bucket by bucket, then estimate once.
why: Histograms add and percentiles do not. A dashboard that averages percentiles can be wrong by a factor of seven, and it is wrong in the direction that sends you to the wrong server.

## code | self-time | Where did the time go
see: traces

A parent span covers its children, so the longest span is always the root and tells you nothing. Write `slowest(spans)`: return the name of the span with the most **self time**, its duration minus the durations of its direct children. The children here never overlap.

```ts setup
type Span = { id: string; parent: string | null; name: string; ms: number };
```

```ts starter
function slowest(spans: Span[]): string {
  return [...spans].sort((a, b) => b.ms - a.ms)[0].name;
}
```

```ts tests
const span = (id: string, parent: string | null, name: string, ms: number): Span => ({ id, parent, name, ms });
const feed = [
  span('1', null, 'web: GET /feed', 212), span('2', '1', 'auth: verify token', 4), span('3', '1', 'feed: build feed', 195),
  span('4', '3', 'cache: get', 3), span('5', '3', 'db: select photos', 40), span('6', '3', 'tags: batch lookup', 138),
  span('7', '6', 'db: select tags', 130), span('8', '3', 'cache: set', 4),
];
test('the chapter trace points at the tags query', () => {
  assert.equal(slowest(feed), 'db: select tags');
});
test('a parent that does its own slow work is found too', () => {
  assert.equal(slowest([span('1', null, 'web', 100), span('2', '1', 'render', 90), span('3', '2', 'db', 10)]), 'render');
});
test('only direct children are subtracted', () => {
  assert.equal(slowest([span('1', null, 'api', 100), span('2', '1', 'job', 70), span('3', '2', 'call', 60)]), 'call');
  assert.equal(slowest([span('1', null, 'api', 100), span('2', '1', 'job', 50), span('3', '2', 'call', 45)]), 'api', 'api works for 50 ms itself. The call is already part of the job');
});
test('it is about one span, not about all spans with the same name', () => {
  assert.equal(slowest([span('1', null, 'page', 100), span('2', '1', 'db', 20), span('3', '1', 'db', 20), span('4', '1', 'db', 20)]), 'page');
});
```

```ts solution
function slowest(spans: Span[]): string {
  const self = (s: Span) => s.ms - spans.filter((c) => c.parent === s.id).reduce((sum, c) => sum + c.ms, 0);
  return spans.reduce((best, s) => (self(s) > self(best) ? s : best)).name;
}
```

```ts wrong | Picks the slowest span that has no children
function slowest(spans: Span[]): string {
  const leaves = spans.filter((s) => !spans.some((c) => c.parent === s.id));
  return leaves.sort((a, b) => b.ms - a.ms)[0].name;
}
```

```ts wrong | Subtracts the grandchildren a second time
function slowest(spans: Span[]): string {
  const desc = (id: string): number => spans.filter((s) => s.parent === id).reduce((n, s) => n + s.ms + desc(s.id), 0);
  return [...spans].sort((a, b) => (b.ms - desc(b.id)) - (a.ms - desc(a.id)))[0].name;
}
```

```ts wrong | Adds up all spans that have the same name
function slowest(spans: Span[]): string {
  const id = new Map(spans.map((s) => [s.id, s.name])); const self = new Map<string, number>();
  for (const s of spans) { self.set(s.name, (self.get(s.name) ?? 0) + s.ms); if (s.parent) self.set(id.get(s.parent)!, (self.get(id.get(s.parent)!) ?? 0) - s.ms); }
  return [...self].sort((a, b) => b[1] - a[1])[0][0];
}
```

hint: For each span, add up the spans whose `parent` is its `id`.
why: Of 212 ms, 130 were one database query inside a service that neither the web nor the feed team owns. A waterfall shows that at a glance because it shows self time.

## code | through-queue | Keep the trace joined across a queue
see: traces

The worker's spans show up as separate traces, because nothing carries the context through the queue. Finish `publish` and `consume`. `publish` puts a `traceparent` on the message: the same trace ID, **the publisher's span ID**, the same flags. `consume` returns the context of the worker's new span: the same trace ID, a new span ID from `newId()`, the parent's span ID and the sampled decision. A message with no valid header starts a new trace with `parentId` set to `null`, not sampled.

```ts setup
type Context = { traceId: string; spanId: string; sampled: boolean };
type Message = { body: string; headers: Record<string, string> };
type Child = Context & { parentId: string | null };
```

```ts starter
function publish(body: string, context: Context): Message {
  return { body, headers: {} };
}

function consume(message: Message, newId: (length: number) => string): Child {
  return { traceId: newId(32), spanId: newId(16), parentId: null, sampled: false };
}
```

```ts tests
const context: Context = { traceId: '4bf92f3577b34da6a3ce929d0e0e4736', spanId: '00f067aa0ba902b7', sampled: true };
const ids = (length: number) => 'c'.repeat(length);
test('the header has the W3C form', () => {
  assert.equal(publish('x', context).headers.traceparent, '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01');
  assert.match(publish('x', { ...context, sampled: false }).headers.traceparent, /-00$/);
});
test('the worker joins the trace as a child of the publisher', () => {
  assert.deepEqual(consume(publish('x', context), ids),
    { traceId: context.traceId, spanId: 'c'.repeat(16), parentId: context.spanId, sampled: true });
});
test('a trace that was not sampled stays that way in the worker', () => {
  assert.equal(consume(publish('x', { ...context, sampled: false }), ids).sampled, false, 'the decision is made once, at the start of the trace');
});
test('a missing or all-zero header starts a fresh trace', () => {
  const fresh = { traceId: 'c'.repeat(32), spanId: 'c'.repeat(16), parentId: null, sampled: false };
  assert.deepEqual(consume({ body: 'x', headers: {} }, ids), fresh);
  const zero = `00-${'0'.repeat(32)}-${context.spanId}-01`;
  assert.deepEqual(consume({ body: 'x', headers: { traceparent: zero } }, ids), fresh);
});
test('an all-zero span ID is not valid either', () => {
  const header = `00-${context.traceId}-${'0'.repeat(16)}-01`;
  assert.equal(consume({ body: 'x', headers: { traceparent: header } }, ids).parentId, null);
});
```

```ts solution
function publish(body: string, context: Context): Message {
  return { body, headers: { traceparent: `00-${context.traceId}-${context.spanId}-${context.sampled ? '01' : '00'}` } };
}

function consume(message: Message, newId: (length: number) => string): Child {
  const m = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/.exec(message.headers.traceparent ?? '');
  if (!m || /^0+$/.test(m[1]) || /^0+$/.test(m[2])) {
    return { traceId: newId(32), spanId: newId(16), parentId: null, sampled: false };
  }
  return { traceId: m[1], spanId: newId(16), parentId: m[2], sampled: (parseInt(m[3], 16) & 1) === 1 };
}
```

```ts wrong | Reuses the publisher's span ID as the worker's own
function publish(body: string, context: Context): Message {
  return { body, headers: { traceparent: `00-${context.traceId}-${context.spanId}-${context.sampled ? '01' : '00'}` } };
}
function consume(message: Message, newId: (length: number) => string): Child {
  const m = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/.exec(message.headers.traceparent ?? '');
  if (!m || /^0+$/.test(m[1])) return { traceId: newId(32), spanId: newId(16), parentId: null, sampled: false };
  return { traceId: m[1], spanId: m[2], parentId: m[2], sampled: m[3] === '01' };
}
```

```ts wrong | Samples every message, whatever the publisher decided
function publish(body: string, context: Context): Message {
  return { body, headers: { traceparent: `00-${context.traceId}-${context.spanId}-${context.sampled ? '01' : '00'}` } };
}
function consume(message: Message, newId: (length: number) => string): Child {
  const m = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/.exec(message.headers.traceparent ?? '');
  if (!m || /^0+$/.test(m[1]) || /^0+$/.test(m[2])) return { traceId: newId(32), spanId: newId(16), parentId: null, sampled: false };
  return { traceId: m[1], spanId: newId(16), parentId: m[2], sampled: true };
}
```

hint: The header is `00-<32 hex>-<16 hex>-<2 hex>`, and the last bit of the flags means sampled.
why: Propagation fails silently. One queue that drops the header splits every trace through it in two, and you find out during the incident that needed it.

## code | page-or-not | Page, ticket or nothing
see: alerting

Write `alert(slo, oneHour, sixHours, threeDays)`. Each window holds the error rate over its long and short period. Page when the burn rate is at least 14.4 in the one-hour pair or 6 in the six-hour pair. Otherwise open a ticket when it is at least 1 in the three-day pair. A pair fires only when **both** of its rates are over.

```ts setup
type Window = { long: number; short: number };
type Alert = 'page' | 'ticket' | 'none';
```

```ts starter
function alert(slo: number, oneHour: Window, sixHours: Window, threeDays: Window): Alert {
  return oneHour.long > 1 - slo ? 'page' : 'none';
}
```

```ts tests
const w = (long: number, short = long): Window => ({ long, short });
test('2% errors for an hour pages', () => {
  assert.equal(alert(0.999, w(0.02), w(0.004), w(0.0005)), 'page');
});
test('a steady 0.7% over six hours pages, though no single hour is fast enough', () => {
  assert.equal(alert(0.999, w(0.007), w(0.007), w(0.0008)), 'page');
});
test('an outage that is already over does not page again', () => {
  assert.equal(alert(0.999, w(0.03, 0), w(0.005, 0), w(0.0005, 0)), 'none');
});
test('a slow leak of 0.15% opens a ticket and wakes nobody', () => {
  assert.equal(alert(0.999, w(0.0015), w(0.0015), w(0.0015)), 'ticket');
});
test('a slow leak that has stopped needs no ticket either', () => {
  assert.equal(alert(0.999, w(0), w(0), w(0.0015, 0)), 'none');
});
test('the thresholds are 14.4 and 6, and they are burn rates, not error rates', () => {
  assert.equal(alert(0.999, w(0.012), w(0.005), w(0.0011)), 'ticket', 'burn rates of 12, 5 and 1.1');
  assert.equal(alert(0.99, w(0.05), w(0.05), w(0.005)), 'none', 'with an objective of 99%, an error rate of 5% burns at 5');
});
test('a healthy service is left alone', () => {
  assert.equal(alert(0.999, w(0.0004), w(0.0004), w(0.0004)), 'none');
});
test('a short burst alone is not enough: both rates must be over', () => {
  const calm: Window = { long: 0.0001, short: 0.0001 };
  assert.equal(alert(0.999, { long: 0.001, short: 0.05 }, calm, calm), 'none');
});
```

```ts solution
function alert(slo: number, oneHour: Window, sixHours: Window, threeDays: Window): Alert {
  const over = (w: Window, rate: number) => w.long / (1 - slo) >= rate && w.short / (1 - slo) >= rate;
  if (over(oneHour, 14.4) || over(sixHours, 6)) return 'page';
  return over(threeDays, 1) ? 'ticket' : 'none';
}
```

```ts wrong | Looks only at the long window, so it pages for problems already fixed
function alert(slo: number, oneHour: Window, sixHours: Window, threeDays: Window): Alert {
  if (oneHour.long / (1 - slo) >= 14.4 || sixHours.long / (1 - slo) >= 6) return 'page';
  return threeDays.long / (1 - slo) >= 1 ? 'ticket' : 'none';
}
```

```ts wrong | Pages at lower burn rates than asked
function alert(slo: number, oneHour: Window, sixHours: Window, threeDays: Window): Alert {
  const over = (w: Window, x: number) => w.long / (1 - slo) >= x && w.short / (1 - slo) >= x;
  if (over(oneHour, 10) || over(sixHours, 3)) return 'page'; return over(threeDays, 1) ? 'ticket' : 'none';
}
```

```ts wrong | Works out the burn rate for an objective of 99.9%, whatever the objective is
function alert(slo: number, oneHour: Window, sixHours: Window, threeDays: Window): Alert {
  const over = (w: Window, x: number) => w.long / 0.001 >= x && w.short / 0.001 >= x;
  if (over(oneHour, 14.4) || over(sixHours, 6)) return 'page'; return over(threeDays, 1) ? 'ticket' : 'none';
}
```

```ts wrong | Opens tickets from the long window alone
function alert(slo: number, oneHour: Window, sixHours: Window, threeDays: Window): Alert {
  const over = (w: Window, x: number) => w.long / (1 - slo) >= x && w.short / (1 - slo) >= x;
  if (over(oneHour, 14.4) || over(sixHours, 6)) return 'page'; return threeDays.long / (1 - slo) >= 1 ? 'ticket' : 'none';
}
```

hint: The burn rate is the error rate divided by `1 - slo`.
why: The long window shows that real budget was lost, and the short one that it is still being lost. Together they page for what a person can still do something about.
