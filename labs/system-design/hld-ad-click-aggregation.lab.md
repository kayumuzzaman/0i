---
title: Count the clicks you will bill for
minutes: 40
goal: Count by event time with late corrections and repeats removed, survive a crash without miscounting, and flatten a viral ad at the source.
---
Ad 7's dashboard shows a count 10 seconds after each minute ends, and the invoice must still be right. You will write the three pieces between the click and the number.

## code | windows | Count by the minute it happened
see: windows

`aggregate(clicks, delay, lateness)` takes one ad's clicks **in arrival order**, each `{ id, at }` with `at` in seconds. It returns the writes to the results store, in order, as `{ minute, total }` (`minute` is the window's start: 0, 60, 120…).

- The watermark is the newest `at` seen, minus `delay`.
- A minute is **closed** once the watermark reaches its end. Then write its total.
- A click for a closed minute updates it and writes the new total at once, unless the watermark has passed the minute's end by more than `lateness`: then drop it.
- A repeated `id` is ignored.

After each click, write any newly closed minutes, oldest first.

```ts setup
type Click = { id: string; at: number };
type Write = { minute: number; total: number };
```

```ts starter
function aggregate(clicks: Click[], delay: number, lateness: number): Write[] {
  const counts = new Map<number, number>();
  for (const c of clicks) {
    const minute = c.at - (c.at % 60);
    counts.set(minute, (counts.get(minute) ?? 0) + 1);
  }
  return [...counts].map(([minute, total]) => ({ minute, total }));
}
```

```ts tests
const c = (id: string, at: number): Click => ({ id, at });
const figure = [c('1', 5), c('2', 40), c('3', 58), c('4', 66), c('5', 72), c('2', 40), c('6', 30)];
test('the chapter’s seven arrivals: 3 reported, then revised to 4', () => {
  assert.deepEqual(aggregate(figure, 10, 7200), [{ minute: 0, total: 3 }, { minute: 0, total: 4 }]);
});
test('a minute is not reported while the watermark is inside it', () => {
  assert.deepEqual(aggregate([c('a', 59), c('b', 69)], 10, 0), []);
  assert.deepEqual(aggregate([c('a', 59), c('b', 70)], 10, 0), [{ minute: 0, total: 1 }]);
});
test('later than the allowed lateness is dropped', () => {
  const late = [c('a', 5), c('b', 200), c('z', 10)];
  assert.deepEqual(aggregate(late, 10, 60), [{ minute: 0, total: 1 }]);
  assert.deepEqual(aggregate(late, 10, 7200), [{ minute: 0, total: 1 }, { minute: 0, total: 2 }]);
});
test('a click in a minute that is still open writes nothing', () => {
  assert.deepEqual(aggregate([c('a', 30), c('b', 50)], 10, 0), []);
});
test('lateness counts from the end of the minute, and the limit itself is allowed', () => {
  const late = [c('a', 5), c('b', 200), c('z', 10)]; // the watermark is 190, so minute 0 ended 130 s ago
  assert.equal(aggregate(late, 10, 130).length, 2);
  assert.equal(aggregate(late, 10, 129).length, 1);
});
test('an old click does not turn the watermark back, and a closed minute is written once for each change', () => {
  assert.deepEqual(aggregate([c('a', 5), c('b', 200), c('y', 10), c('z', 12)], 10, 7200).map((w) => w.total), [1, 2, 3]);
  assert.deepEqual(aggregate([c('a', 5), c('b', 200), c('d', 201)], 10, 7200), [{ minute: 0, total: 1 }]);
});
test('two minutes that close together are written oldest first', () => {
  assert.deepEqual(aggregate([c('a', 65), c('b', 5), c('d', 300)], 10, 7200), [{ minute: 0, total: 1 }, { minute: 60, total: 1 }], 'the click of the later minute arrived first');
});
```

```ts solution
function aggregate(clicks: Click[], delay: number, lateness: number): Write[] {
  const counts = new Map<number, number>();
  const closed = new Set<number>();
  const seen = new Set<string>();
  const out: Write[] = [];
  let watermark = -Infinity;
  for (const c of clicks) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    const minute = c.at - (c.at % 60);
    const late = watermark >= minute + 60;
    if (late && watermark - (minute + 60) > lateness) continue;
    counts.set(minute, (counts.get(minute) ?? 0) + 1);
    if (late) { closed.add(minute); out.push({ minute, total: counts.get(minute) as number }); }
    watermark = Math.max(watermark, c.at - delay);
    for (const m of [...counts.keys()].sort((a, b) => a - b)) {
      if (!closed.has(m) && watermark >= m + 60) { closed.add(m); out.push({ minute: m, total: counts.get(m) as number }); }
    }
  }
  return out;
}
```

```ts wrong | Drops every click for a closed minute
function aggregate(clicks: Click[], delay: number, lateness: number): Write[] {
  const counts = new Map<number, number>();
  const closed = new Set<number>();
  const seen = new Set<string>();
  const out: Write[] = [];
  let watermark = -Infinity;
  for (const c of clicks) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    const minute = c.at - (c.at % 60);
    if (watermark >= minute + 60) continue;
    counts.set(minute, (counts.get(minute) ?? 0) + 1);
    watermark = Math.max(watermark, c.at - delay);
    for (const [m, total] of counts) {
      if (!closed.has(m) && watermark >= m + 60) { closed.add(m); out.push({ minute: m, total }); }
    }
  }
  return out;
}
```

```ts wrong | Writes minutes that close together in the order their clicks arrived
function aggregate(clicks: Click[], delay: number, lateness: number): Write[] {
  const counts = new Map<number, number>();
  const closed = new Set<number>();
  const seen = new Set<string>();
  const out: Write[] = [];
  let watermark = -Infinity;
  for (const c of clicks) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    const minute = c.at - (c.at % 60);
    const late = watermark >= minute + 60;
    if (late && watermark - (minute + 60) > lateness) continue;
    counts.set(minute, (counts.get(minute) ?? 0) + 1);
    if (late) { closed.add(minute); out.push({ minute, total: counts.get(minute) as number }); }
    watermark = Math.max(watermark, c.at - delay);
    for (const [m, total] of counts) {
      if (!closed.has(m) && watermark >= m + 60) { closed.add(m); out.push({ minute: m, total }); }
    }
  }
  return out;
}
```

hint: Keep the counts of closed minutes. You need them to write a corrected total.
hint: Decide whether the click is late **before** it moves the watermark.
why: A short delay gives fast first numbers, and lateness turns stragglers into corrections. Waiting long enough for offline phones would delay every dashboard by hours.

## code | crash | Store totals, not increments
see: exactly-once

The consumer reads batches, writes to the store, then saves a checkpoint. It can crash between the two, and then reads the same batch again. Change `processBatch` so that a replay does no harm. The checkpoint holds the offset and your counts together.

```ts setup
type Checkpoint = { offset: number; counts: Record<string, number> };
type Store = Map<string, number>;
const add = (store: Store, key: string, n: number) => store.set(key, (store.get(key) ?? 0) + n);
const set = (store: Store, key: string, n: number) => store.set(key, n);
```

```ts starter
// Return the new checkpoint. Do not change the old one.
function processBatch(cp: Checkpoint, batch: string[], store: Store): Checkpoint {
  for (const ad of batch) add(store, ad, 1);
  return { offset: cp.offset + batch.length, counts: cp.counts };
}
```

```ts tests
const log = ['ad7', 'ad7', 'ad3', 'ad7', 'ad3', 'ad7'];
function run(crashAt: number[]) {
  let cp: Checkpoint = { offset: 0, counts: {} };
  const store: Store = new Map();
  for (let turn = 0; cp.offset < log.length && turn < 20; turn += 1) {
    const next = processBatch(cp, log.slice(cp.offset, cp.offset + 2), store);
    if (!crashAt.includes(turn)) cp = next; // a crash loses the new checkpoint, not the store's writes
  }
  return Object.fromEntries(store);
}
test('without crashes the counts are right', () => {
  assert.deepEqual(run([]), { ad7: 4, ad3: 2 });
});
test('after crashes the counts are still right', () => {
  assert.deepEqual(run([0, 2, 3]), { ad7: 4, ad3: 2 }, 'a replayed batch was counted twice');
});
```

```ts solution
function processBatch(cp: Checkpoint, batch: string[], store: Store): Checkpoint {
  const counts = { ...cp.counts };
  for (const ad of batch) counts[ad] = (counts[ad] ?? 0) + 1;
  for (const ad of new Set(batch)) set(store, ad, counts[ad] as number);
  return { offset: cp.offset + batch.length, counts };
}
```

```ts wrong | Changes the old checkpoint's counts in place
function processBatch(cp: Checkpoint, batch: string[], store: Store): Checkpoint {
  const counts = cp.counts;
  for (const ad of batch) counts[ad] = (counts[ad] ?? 0) + 1;
  for (const ad of new Set(batch)) set(store, ad, counts[ad] as number);
  return { offset: cp.offset + batch.length, counts };
}
```

hint: If the store holds a total computed from the checkpoint, writing it again gives the same number.
hint: Copy `cp.counts` before adding. State that survives a crash must be exactly what was saved.
why: The batch is still processed twice. Each click affects the result once, which is what "exactly once" means in practice.

## code | combine | Flatten a viral ad at the click server
see: failures

Write `combine(clicks)` for one click server: one message per ad per whole second, carrying the count **and the click ids**, so that repeats can still be removed downstream. A repeated id within the same ad and second counts once. Order the messages by first appearance.

There is no starter code: write it from the rules above. The checks call `combine`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Raw = { ad: number; id: string; at: number };
type Message = { ad: number; second: number; count: number; ids: string[] };
```

```ts starter
// There is no starter code. Write combine(clicks: Raw[]): Message[].
```

```ts tests
test('a thousand clicks on one ad in one second are one message', () => {
  const out = combine(Array.from({ length: 1000 }, (_, i) => ({ ad: 7, id: 'c' + i, at: 5 + i / 2000 })));
  assert.equal(out.length, 1);
  assert.equal(out[0]?.count, 1000);
  assert.equal(out[0]?.ids.length, 1000);
});
test('ads and seconds stay apart', () => {
  const out = combine([{ ad: 7, id: 'a', at: 1.2 }, { ad: 3, id: 'b', at: 1.5 }, { ad: 7, id: 'c', at: 2.1 }, { ad: 7, id: 'd', at: 1.9 }]);
  assert.deepEqual(out.map((m) => [m.ad, m.second, m.count]), [[7, 1, 2], [3, 1, 1], [7, 2, 1]]);
  assert.equal(combine([{ ad: 1, id: 'a', at: 23 }, { ad: 12, id: 'b', at: 3 }]).length, 2, 'ad 1 at second 23 and ad 12 at second 3 are not the same thing: keep a separator in the key');
});
test('a repeat inside the second is counted once', () => {
  const out = combine([{ ad: 7, id: 'a', at: 1.2 }, { ad: 7, id: 'a', at: 1.4 }]);
  assert.equal(out[0]?.count, 1);
});
```

```ts solution
function combine(clicks: Raw[]): Message[] {
  const groups = new Map<string, Message>();
  for (const c of clicks) {
    const second = Math.floor(c.at);
    const key = `${c.ad}/${second}`;
    const m = groups.get(key) ?? { ad: c.ad, second, count: 0, ids: [] };
    if (!m.ids.includes(c.id)) { m.ids.push(c.id); m.count += 1; }
    groups.set(key, m);
  }
  return [...groups.values()];
}
```

```ts wrong | Counts every arrival, repeats included
function combine(clicks: Raw[]): Message[] {
  const groups = new Map<string, Message>();
  for (const c of clicks) {
    const second = Math.floor(c.at);
    const key = `${c.ad}/${second}`;
    const m = groups.get(key) ?? { ad: c.ad, second, count: 0, ids: [] };
    m.ids.push(c.id);
    m.count += 1;
    groups.set(key, m);
  }
  return [...groups.values()];
}
```

```ts wrong | Joins the ad and the second without a separator, so 1 and 23 meet 12 and 3
function combine(clicks: Raw[]): Message[] {
  const groups = new Map<string, Message>();
  for (const c of clicks) {
    const second = Math.floor(c.at);
    const key = `${c.ad}${second}`;
    const m = groups.get(key) ?? { ad: c.ad, second, count: 0, ids: [] };
    if (!m.ids.includes(c.id)) { m.ids.push(c.id); m.count += 1; }
    groups.set(key, m);
  }
  return [...groups.values()];
}
```

```ts wrong | Sends one message for every click
function combine(clicks: Raw[]): Message[] {
  return clicks.map((c) => ({ ad: c.ad, second: Math.floor(c.at), count: 1, ids: [c.id] }));
}
```

hint: A map keyed by ad and second keeps insertion order.
why: With 50 click servers a viral ad becomes at most 50 messages a second, whatever its click rate. In the chapter the busiest of 32 partitions fell from 9.0% of messages to 3.4%.
