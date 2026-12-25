---
title: Count views by when they happened
minutes: 40
goal: Assign events to hopping windows, close windows with a watermark that one broken phone clock cannot ruin, and recover a crashed job without counting anything twice.
---
The photo app wants a "trending now" list. Counting is easy. The difficulty is that views arrive late, out of order and from phones with wrong clocks, and that the job doing the counting will crash one day.

## code | hopping | Find the windows an event belongs to
see: windows

Write `windowsOf(eventTime, length, every)`. It returns the start times, in ascending order, of every window that contains the event. A window starts at each multiple of `every`, covers `length` units from its start, and does not include its end. A start may be negative.

```ts starter
function windowsOf(eventTime: number, length: number, every: number): number[] {
  // Right for tumbling windows only.
  return [Math.floor(eventTime / every) * every];
}
```

```ts tests
const events = [5, 12, 20, 48, 70, 75, 130, 138, 150, 171];           // seconds, from the chapter's figure
const countIn = (start: number, length: number, every: number) => events.filter((t) => windowsOf(t, length, every).includes(start)).length;
test('one-minute tumbling windows hold 4, 2 and 4 events', () => {
  assert.deepEqual([0, 60, 120].map((s) => countIn(s, 60, 60)), [4, 2, 4]);
});
test('two-minute windows, one starting every minute, hold 6 and 6', () => {
  assert.deepEqual([0, 60].map((s) => countIn(s, 120, 60)), [6, 6]);
});
test('an event is in every window that covers it, earliest first', () => {
  assert.deepEqual(windowsOf(70, 120, 60), [0, 60]);
  assert.deepEqual(windowsOf(5, 120, 60), [-60, 0]);
});
test('the end of a window is not part of it', () => {
  assert.deepEqual(windowsOf(120, 120, 60), [60, 120]);
});
test('a length that is no multiple of the step gives some events more windows than others', () => {
  assert.deepEqual([windowsOf(70, 90, 60), windowsOf(100, 90, 60)], [[0, 60], [60]], '90 seconds, every 60: second 70 lies in two windows, second 100 in one');
  assert.deepEqual(windowsOf(50, 30, 60), [], '30 seconds, every 60: second 50 lies between two windows');
});
test('24 hours, refreshed every 5 minutes: 288 windows for each event', () => {
  assert.equal(windowsOf(1_000_000, 86_400, 300).length, 288);
});
```

```ts solution
function windowsOf(eventTime: number, length: number, every: number): number[] {
  const starts: number[] = [];
  for (let s = Math.floor(eventTime / every) * every; s > eventTime - length; s -= every) starts.unshift(s);
  return starts;
}
```

```ts wrong | Counts the end as part of the window, so an event on the boundary is in one window too many
function windowsOf(eventTime: number, length: number, every: number): number[] {
  const starts: number[] = [];
  for (let s = Math.floor(eventTime / every) * every; s >= eventTime - length; s -= every) starts.unshift(s);
  return starts;
}
```

```ts wrong | Returns length / every windows for every event
function windowsOf(eventTime: number, length: number, every: number): number[] {
  const last = Math.floor(eventTime / every) * every; const n = Math.ceil(length / every);
  return Array.from({ length: n }, (_, i) => last - (n - 1 - i) * every);
}
```

hint: The latest window that contains the event starts at the event's time rounded down to a multiple of `every`.
hint: Step back by `every` for as long as `start + length` is still later than the event.
why: For "the last 24 hours, refreshed every 5 minutes", one view belongs to 288 windows. That is why nobody stores it 288 times: a processor keeps one count for each 5-minute slice and adds up the latest 288.

## code | watermark | Close windows with a watermark a bad clock cannot move
see: watermarks

Finish `add(event)` for one-minute tumbling windows. The starter closes a window at the first event from a later one, so anything out of order is lost.

- The **watermark** is the newest event time counted so far minus `allowance`. It never moves back.
- Once the watermark reaches the end of a window, call `emit(start, count)` for it, once, earliest window first.
- An event whose window has been closed goes into `this.late`. Return `'late'`.
- An event stamped more than 60 seconds after `receivedAt` comes from a broken clock. Return `'rejected'` and let it change nothing.
- Otherwise count it and return `'counted'`.

```ts setup
interface View { eventTime: number; receivedAt: number }     // ms: the phone's clock, and ours
type Emit = (windowStart: number, count: number) => void;
const MINUTE = 60_000;
```

```ts starter
class ViewCounter {
  late: View[] = [];
  private open = new Map<number, number>();                  // window start -> views so far

  constructor(private allowance: number, private emit: Emit) {}

  add(event: View): 'counted' | 'late' | 'rejected' {
    const start = Math.floor(event.eventTime / MINUTE) * MINUTE;
    for (const [s, n] of this.open) if (s < start) { this.emit(s, n); this.open.delete(s); }
    this.open.set(start, (this.open.get(start) ?? 0) + 1);
    return 'counted';
  }
}
```

```ts tests
function run(allowance: number, ...views: [seconds: number, receivedAt?: number][]) {
  const emitted: [number, number][] = [];
  const counter = new ViewCounter(allowance * 1000, (s, n) => emitted.push([s / 1000, n]));
  const said = views.map(([t, r]) => counter.add({ eventTime: t * 1000, receivedAt: (r ?? t) * 1000 }));
  return { emitted, said, late: counter.late.map((v) => v.eventTime / 1000) };
}
test('a view stamped 0:58 that arrives after one stamped 1:01 still counts in the first minute', () => {
  const r = run(10, [61], [58, 61], [72]);
  assert.deepEqual(r.said, ['counted', 'counted', 'counted']);
  assert.deepEqual(r.emitted, [[0, 1]], 'windows closed, as [start in seconds, views]');
});
test('after the watermark has passed 1:00, a view stamped 0:55 is late and kept aside', () => {
  const r = run(10, [58], [72], [55, 73], [80]);
  assert.deepEqual(r.said, ['counted', 'counted', 'late', 'counted']);
  assert.deepEqual(r.late, [55]);
  assert.deepEqual(r.emitted, [[0, 1]]);
});
test('a window closes at the moment the watermark reaches its end', () => {
  assert.deepEqual(run(10, [5], [70]).emitted, [[0, 1]]);
  assert.deepEqual(run(10, [5], [69]).emitted, []);
});
test('several windows close in order when time jumps', () => {
  assert.deepEqual(run(100, [125], [65, 125], [5, 125], [300]).emitted, [[0, 1], [60, 1], [120, 1]]);
});
test('a phone whose clock is a year ahead changes nothing', () => {
  const r = run(10, [5], [31_536_000, 6], [20], [30]);
  assert.deepEqual(r.said, ['counted', 'rejected', 'counted', 'counted']);
  assert.deepEqual(r.emitted, [], 'no window should have closed');
  assert.deepEqual([run(10, [65, 5]).said, run(10, [66, 5]).said], [['counted'], ['rejected']], 'exactly 60 seconds ahead is still accepted, 61 are not');
});
test('an old view does not pull the watermark back', () => {
  assert.deepEqual(run(10, [130], [125, 131], [30, 132]).said, ['counted', 'counted', 'late']);
  assert.deepEqual(run(10, [130], [121, 131], [115, 132]).said, ['counted', 'counted', 'late'], 'the view at 2:10 closed the minute from 1:00 to 2:00, and the older view at 2:01 must not open it again');
});
```

```ts solution
class ViewCounter {
  late: View[] = [];
  private open = new Map<number, number>();
  private watermark = -Infinity;

  constructor(private allowance: number, private emit: Emit) {}

  add(event: View): 'counted' | 'late' | 'rejected' {
    if (event.eventTime > event.receivedAt + MINUTE) return 'rejected';
    const start = Math.floor(event.eventTime / MINUTE) * MINUTE;
    if (start + MINUTE <= this.watermark) { this.late.push(event); return 'late'; }
    this.open.set(start, (this.open.get(start) ?? 0) + 1);
    this.watermark = Math.max(this.watermark, event.eventTime - this.allowance);
    for (const s of [...this.open.keys()].sort((a, b) => a - b)) {
      if (s + MINUTE > this.watermark) break;
      this.emit(s, this.open.get(s)!);
      this.open.delete(s);
    }
    return 'counted';
  }
}
```

```ts wrong | Trusts every clock, so one phone closes all windows for a year
class ViewCounter {
  late: View[] = [];
  private open = new Map<number, number>(); private watermark = -Infinity;
  constructor(private allowance: number, private emit: Emit) {}
  add(event: View): 'counted' | 'late' | 'rejected' {
    const start = Math.floor(event.eventTime / MINUTE) * MINUTE;
    if (start + MINUTE <= this.watermark) { this.late.push(event); return 'late'; }
    this.open.set(start, (this.open.get(start) ?? 0) + 1);
    this.watermark = Math.max(this.watermark, event.eventTime - this.allowance);
    for (const s of [...this.open.keys()].sort((a, b) => a - b)) if (s + MINUTE <= this.watermark) { this.emit(s, this.open.get(s)!); this.open.delete(s); }
    return 'counted';
  }
}
```

```ts wrong | Moves the watermark back when an older event arrives, and reopens a closed window
class ViewCounter {
  late: View[] = [];
  private open = new Map<number, number>(); private watermark = -Infinity;
  constructor(private allowance: number, private emit: Emit) {}
  add(event: View): 'counted' | 'late' | 'rejected' {
    if (event.eventTime > event.receivedAt + MINUTE) return 'rejected';
    const start = Math.floor(event.eventTime / MINUTE) * MINUTE;
    this.watermark = event.eventTime - this.allowance;
    if (start + MINUTE <= this.watermark) { this.late.push(event); return 'late'; }
    this.open.set(start, (this.open.get(start) ?? 0) + 1);
    for (const s of [...this.open.keys()].sort((a, b) => a - b)) if (s + MINUTE <= this.watermark) { this.emit(s, this.open.get(s)!); this.open.delete(s); }
    return 'counted';
  }
}
```

```ts wrong | Takes the time of the latest arrival for the newest event time
class ViewCounter {
  late: View[] = []; private open = new Map<number, number>(); private newest = -Infinity;
  constructor(private allowance: number, private emit: Emit) {}
  add(event: View): 'counted' | 'late' | 'rejected' {
    if (event.eventTime > event.receivedAt + 60_000) return 'rejected';
    const start = Math.floor(event.eventTime / MINUTE) * MINUTE;
    if (start + MINUTE <= this.newest - this.allowance) { this.late.push(event); return 'late'; }
    this.open.set(start, (this.open.get(start) ?? 0) + 1);
    this.newest = event.eventTime;
    for (const s of [...this.open.keys()].sort((a, b) => a - b)) if (s + MINUTE <= this.newest - this.allowance) { this.emit(s, this.open.get(s)!); this.open.delete(s); }
    return 'counted';
  }
}
```

hint: Work in this order: reject, check for late, count, move the watermark, close windows.
hint: `Math.max(this.watermark, event.eventTime - this.allowance)` never moves back.
hint: A `Map` keeps the order of insertion. Sort the starts before you close windows.
why: The allowance is a dial between speed and completeness, and no setting catches everything. So the late events are kept aside: a nightly batch job can add them to the totals. The clock check matters just as much. Without it, one phone set to next year would make every later view in the world late.

## code | checkpoint | Survive a crash without counting twice
see: state

Write `runJob(rt)`. It reads the log from offset 0, counts views per photo and minute, and writes the counts when `rt.read` returns `undefined`. The tests kill the worker after any number of operations and call `runJob` again, until it finishes.

- `rt.read(offset)` returns the view at that offset, or `undefined` at the end of the log.
- `rt.save(name, value)` stores JSON durably. One call is atomic, and a crash can fall between two calls. `rt.load(name)` returns it, or `null`.
- `rt.put(key, n)` sets a result and `rt.add(key, n)` increases it. Use the key `` `${photoId}@${minute}` ``, where `minute` is the event time divided by 60,000 and rounded down.

Save a checkpoint after every 10 events. After a crash, do not read again what the checkpoint already covers.

```ts setup
interface View { photoId: number; eventTime: number }
class Durable { saved = new Map<string, string>(); results: Record<string, number> = {}; }     // survives a crash
class Runtime {
  reads: number[] = [];
  constructor(private log: View[], private disk: Durable, private operationsLeft = Infinity) {}
  private step(): void { if (this.operationsLeft <= 0) throw new Error('the worker died'); this.operationsLeft -= 1; }
  read(offset: number): View | undefined { this.step(); this.reads.push(offset); return this.log[offset]; }
  save(name: string, value: unknown): void { this.step(); this.disk.saved.set(name, JSON.stringify(value)); }
  load(name: string): any { return JSON.parse(this.disk.saved.get(name) ?? 'null'); }
  put(key: string, n: number): void { this.step(); this.disk.results[key] = n; }
  add(key: string, n: number): void { this.step(); this.disk.results[key] = (this.disk.results[key] ?? 0) + n; }
}
```

```ts starter
function runJob(rt: Runtime): void {
  for (let offset = 0; ; offset += 1) {
    const view = rt.read(offset);
    if (!view) return;
    rt.add(`${view.photoId}@${Math.floor(view.eventTime / 60_000)}`, 1);
  }
}
```

```ts tests
const log: View[] = Array.from({ length: 95 }, (_, i) => ({ photoId: 871 + (i % 3), eventTime: i * 1000 }));
const truth: Record<string, number> = {};
for (const v of log) { const k = `${v.photoId}@${Math.floor(v.eventTime / 60_000)}`; truth[k] = (truth[k] ?? 0) + 1; }
function runWithCrashes(everyOps: number, crashes = Infinity) {
  const disk = new Durable();
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const rt = new Runtime(log, disk, attempt < crashes ? everyOps : Infinity);
    try { runJob(rt); return { disk, rt, attempt }; } catch (e) { if (!/worker died/.test(String(e))) throw e; }
  }
  throw new Error('the job made no progress between crashes');
}
test('without a crash, the counts are right', () => {
  assert.deepEqual(runWithCrashes(Infinity).disk.results, truth);
});
test('one crash, at any moment, changes no count', () => {
  for (let ops = 1; ops < 130; ops += 1) assert.deepEqual(runWithCrashes(ops, 1).disk.results, truth, `counts after a crash at operation ${ops}`);
});
test('a worker that keeps dying every 40 operations still finishes, with the right counts', () => {
  assert.deepEqual(runWithCrashes(40).disk.results, truth);
});
test('the second run starts at the checkpoint, not at offset 0', () => {
  const { rt } = runWithCrashes(80, 1);
  assert.ok(rt.reads[0] >= 60, `the second run began at offset ${rt.reads[0]}`);
});
```

```ts solution
function runJob(rt: Runtime): void {
  const saved = rt.load('checkpoint') ?? { offset: 0, counts: {} };
  const counts: Record<string, number> = saved.counts;
  for (let offset: number = saved.offset; ; offset += 1) {
    const view = rt.read(offset);
    if (!view) break;
    const key = `${view.photoId}@${Math.floor(view.eventTime / 60_000)}`;
    counts[key] = (counts[key] ?? 0) + 1;
    if ((offset + 1) % 10 === 0) rt.save('checkpoint', { offset: offset + 1, counts });
  }
  for (const [key, n] of Object.entries(counts)) rt.put(key, n);
}
```

```ts wrong | Saves the counts and the offset in two calls, so a crash between them counts ten views twice
function runJob(rt: Runtime): void {
  const counts: Record<string, number> = rt.load('counts') ?? {};
  for (let offset: number = rt.load('offset') ?? 0; ; offset += 1) {
    const view = rt.read(offset);
    if (!view) break;
    const key = `${view.photoId}@${Math.floor(view.eventTime / 60_000)}`;
    counts[key] = (counts[key] ?? 0) + 1;
    if ((offset + 1) % 10 === 0) { rt.save('counts', counts); rt.save('offset', offset + 1); }
  }
  for (const [key, n] of Object.entries(counts)) rt.put(key, n);
}
```

```ts wrong | The state is right, but the output is added again after a crash while writing
function runJob(rt: Runtime): void {
  const saved = rt.load('checkpoint') ?? { offset: 0, counts: {} };
  const counts: Record<string, number> = saved.counts;
  for (let offset: number = saved.offset; ; offset += 1) {
    const view = rt.read(offset);
    if (!view) break;
    const key = `${view.photoId}@${Math.floor(view.eventTime / 60_000)}`;
    counts[key] = (counts[key] ?? 0) + 1;
    if ((offset + 1) % 10 === 0) rt.save('checkpoint', { offset: offset + 1, counts });
  }
  for (const [key, n] of Object.entries(counts)) rt.add(key, n);
}
```

hint: A checkpoint is one object that holds the next offset to read and the counts of everything before it. Save it with one call.
hint: Events after the checkpoint are read a second time, onto counts that do not include them yet. That is what makes each event count once.
hint: Results may be written twice as well. `put` under a fixed key makes the second write harmless.
why: This is all that "exactly once" means in a stream processor: events are processed again, and each one affects the state once. The promise stops at the edge of the job. A sink that adds instead of replacing would still double the numbers after every recovery.

## sort | freshness | Choose how each number is computed
see: choosing

Each of these is a request from the product team. A stream job runs for ever and somebody has to operate it, so give it only the work that needs it.

item: Yesterday's views by country, read at breakfast || Scheduled batch query || Nobody looks until morning, and a query can be rerun when a number looks wrong.
item: Block a card within seconds of a strange pattern of purchases || Stream job || The reaction must be continuous, and it needs state for each card.
item: The like count that Ana sees right after she taps || In the request itself || A user's own action has to show at once. Update the counter in the write path.
item: Features for a model that is trained once a week || Scheduled batch query || The input is complete and fixed when the training starts.
item: The trending list on the home page, a few seconds old || Stream job || Seconds of freshness over an endless stream is what stream processors are for.
item: A monthly check of the stream's revenue totals against the raw events || Scheduled batch query || This is reconciliation. It is worth most when it does not share the stream's code path.

why: Freshness is what you pay a stream job for. If nobody would act on the number sooner, a scheduled query gives the same answer, and it can be rerun by anyone.
