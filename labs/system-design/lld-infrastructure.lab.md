---
title: Make the libraries fail quietly
minutes: 40
goal: Write a publish that survives bad subscribers, an overflow rule that keeps the errors, and the decision a scheduler makes after a pause.
---
Your logger, bus and scheduler are in use. Review has found three places where one bad moment spreads to the rest of the service.

## code | publish | One bad subscriber
see: pubsub

A subscriber may throw at once, or return a promise that rejects later. Write `publish(handlers, message, onError)`: offer the message to every handler, report each failure to `onError`, never throw or reject. Return a promise that resolves when all async handlers have finished, or `undefined` when there was nothing to wait for. A handler may remove itself from the array while it runs.

```ts setup
type Handler = (message: string) => void | Promise<void>;
```

```ts starter
function publish(handlers: Handler[], message: string, onError: (error: unknown) => void): Promise<void> | undefined {
  for (const handler of handlers) handler(message);
  return undefined;
}
```

```ts tests
test('a throw does not stop the handlers after it', async () => {
  const got: string[] = [], errors: unknown[] = [];
  await publish([() => { throw new Error('a'); }, (m) => void got.push(m)], 'hi', (e) => errors.push(e));
  assert.deepEqual(got, ['hi']);
  assert.equal(errors.length, 1);
});
test('a rejection is caught and reported, and the promise waits for slow handlers', async () => {
  let done = false;
  const errors: unknown[] = [];
  const slow: Handler = async () => { for (let i = 0; i < 20; i += 1) await null; done = true; };
  const bad: Handler = async () => { throw new Error('b'); };
  await publish([bad, slow], 'hi', (e) => errors.push(e));
  assert.equal(done, true, 'resolved before the slow handler finished');
  assert.equal(errors.length, 1);
});
test('it waits for every async handler, whatever order they finish in', async () => {
  let done = false;
  const errors: unknown[] = [];
  const slow: Handler = async () => { for (let i = 0; i < 20; i += 1) await null; done = true; };
  const bad: Handler = async () => { throw new Error('c'); };
  await publish([slow, bad, bad], 'hi', (e) => errors.push(e));
  assert.equal(done, true, 'resolved before the slow handler finished');
  assert.equal(errors.length, 2, 'each failure is reported');
});
test('nothing to wait for gives undefined', () => {
  assert.equal(publish([() => {}], 'hi', () => {}), undefined);
});
test('a handler that unsubscribes does not make the next one miss the message', () => {
  const got: string[] = [];
  const handlers: Handler[] = [];
  handlers.push(() => void handlers.splice(0, 1), () => void got.push('second'));
  publish(handlers, 'hi', () => {});
  assert.deepEqual(got, ['second']);
});
```

```ts solution
function publish(handlers: Handler[], message: string, onError: (error: unknown) => void): Promise<void> | undefined {
  const waits: Promise<void>[] = [];
  for (const handler of [...handlers]) {
    try {
      const done = handler(message);
      if (done) waits.push(done.catch(onError));
    } catch (error) {
      onError(error);
    }
  }
  return waits.length > 0 ? Promise.all(waits).then(() => undefined) : undefined;
}
```

```ts wrong | Walks the live array, so unsubscribing skips the next handler
function publish(handlers: Handler[], message: string, onError: (error: unknown) => void): Promise<void> | undefined {
  const waits: Promise<void>[] = [];
  for (const handler of handlers) {
    try {
      const done = handler(message);
      if (done) waits.push(done.catch(onError));
    } catch (error) {
      onError(error);
    }
  }
  return waits.length > 0 ? Promise.all(waits).then(() => undefined) : undefined;
}
```

```ts wrong | A try block does not catch a later rejection
function publish(handlers: Handler[], message: string, onError: (error: unknown) => void): Promise<void> | undefined {
  const waits: Promise<void>[] = [];
  for (const handler of [...handlers]) {
    try {
      const done = handler(message);
      if (done) waits.push(done);
    } catch (error) {
      onError(error);
    }
  }
  return waits.length > 0 ? Promise.all(waits).then(() => undefined) : undefined;
}
```
```ts wrong | Waits only for the last async handler
function publish(handlers: Handler[], message: string, onError: (error: unknown) => void): Promise<void> | undefined {
  let last: Promise<void> | undefined;
  for (const h of [...handlers]) {
    try {
      const r = h(message);
      if (r) last = r.catch(onError);
    } catch (e) { onError(e); }
  }
  return last;
}
```

hint: Loop over a copy. Each call needs its own `try`.
hint: When a handler returns a promise, attach a `catch` to it right away.
why: The bus is small and everything uses it, so its promise about failure matters more than its features: one subscriber cannot stop the others or crash the process.

## code | keep-errors | An overflow rule that keeps the errors
see: queue

The buffer in front of the log collector is full during an incident, and dropping by age loses errors among thousands of info lines. Write `put(queue, capacity, record)`, which changes `queue` in place and returns how many records were dropped (0 or 1).

With room, append. When full, find the lowest level in the queue. If it is below the new record's level, remove the **oldest** record of that lowest level and append the new one. Otherwise drop the new one.

```ts setup
interface Rec { level: 1 | 2 | 3; id: string } // 1 info, 2 warn, 3 error
```

```ts starter
function put(queue: Rec[], capacity: number, record: Rec): number {
  queue.push(record);
  return 0;
}
```

```ts tests
const r = (level: 1 | 2 | 3, id: string): Rec => ({ level, id });
const ids = (q: Rec[]) => q.map((x) => x.id).join(' ');

test('appends while there is room', () => {
  const q = [r(1, 'a')];
  assert.equal(put(q, 2, r(1, 'b')), 0);
  assert.equal(ids(q), 'a b');
});
test('an error pushes out the oldest of the lowest level', () => {
  const q = [r(2, 'w'), r(1, 'i1'), r(3, 'e'), r(1, 'i2')];
  assert.equal(put(q, 4, r(3, 'new')), 1);
  assert.equal(ids(q), 'w e i2 new');
});
test('a record no more serious than the lowest one is dropped', () => {
  const q = [r(2, 'w'), r(3, 'e')];
  assert.equal(put(q, 2, r(2, 'w2')), 1);
  assert.equal(put(q, 2, r(1, 'i')), 1);
  assert.equal(ids(q), 'w e');
});
test('the queue never grows past its capacity', () => {
  const random = seeded(4), q: Rec[] = [];
  let dropped = 0;
  for (let i = 0; i < 500; i += 1) {
    dropped += put(q, 10, r((1 + Math.floor(random() * 3)) as 1 | 2 | 3, String(i)));
    assert.ok(q.length <= 10, `${q.length} records in a queue of 10`);
  }
  assert.equal(dropped, 490);
});
```

```ts solution
function put(queue: Rec[], capacity: number, record: Rec): number {
  if (queue.length < capacity) {
    queue.push(record);
    return 0;
  }
  const lowest = Math.min(...queue.map((x) => x.level));
  if (record.level > lowest) {
    queue.splice(queue.findIndex((x) => x.level === lowest), 1);
    queue.push(record);
  }
  return 1;
}
```

```ts wrong | Lets a newer record of the same level push out an older one
function put(queue: Rec[], capacity: number, record: Rec): number {
  if (queue.length < capacity) {
    queue.push(record);
    return 0;
  }
  const lowest = Math.min(...queue.map((x) => x.level));
  if (record.level >= lowest) {
    queue.splice(queue.findIndex((x) => x.level === lowest), 1);
    queue.push(record);
  }
  return 1;
}
```

hint: `Math.min` over the levels, then `findIndex` gives the oldest record with that level.
why: A bounded queue must give something up when it is full. Choosing what is a policy, and it can know more than age. Count the drops so someone can see them.

## code | missed | After the pause
see: missed

A periodic task was due at `due`, and the scheduler only gets to it at `now` (never earlier than `due`), with period `every`. Write `onWake`, returning the due times to run **now**, in order, and the next due time after them. A run counts as missed only when the one after it is due too. Then `catch-up` makes every due run, `once` makes one, for the latest due time, and `skip` makes none.

There is no starter code: write it from the rules above. The checks call `onWake`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Missed = 'catch-up' | 'once' | 'skip';
```

```ts starter
// There is no starter code. Write onWake(due: number, now: number, every: number, missed: Missed): { run: number[]; next: number }.
```

```ts tests
test('late by less than a period is late, not missed, under every policy', () => {
  for (const policy of ['catch-up', 'once', 'skip'] as const) assert.deepEqual(onWake(100, 109, 10, policy), { run: [100], next: 110 }, policy);
});
test('catch-up makes every due run', () => {
  assert.deepEqual(onWake(20, 55, 10, 'catch-up'), { run: [20, 30, 40, 50], next: 60 });
});
test('once makes one run for the latest due time', () => {
  assert.deepEqual(onWake(20, 55, 10, 'once'), { run: [50], next: 60 });
});
test('skip waits for the next due time', () => {
  assert.deepEqual(onWake(20, 55, 10, 'skip'), { run: [], next: 60 });
});
test('exactly one period late, the earlier run is missed', () => {
  assert.deepEqual(onWake(20, 30, 10, 'once'), { run: [30], next: 40 });
  assert.deepEqual(onWake(20, 30, 10, 'catch-up'), { run: [20, 30], next: 40 });
  assert.deepEqual(onWake(20, 30, 10, 'skip'), { run: [], next: 40 });
});
```

```ts solution
function onWake(due: number, now: number, every: number, missed: Missed): { run: number[]; next: number } {
  const latest = due + Math.floor((now - due) / every) * every;
  const next = latest + every;
  if (latest === due) return { run: [due], next };
  if (missed === 'skip') return { run: [], next };
  if (missed === 'once') return { run: [latest], next };
  const run: number[] = [];
  for (let t = due; t <= latest; t += every) run.push(t);
  return { run, next };
}
```

```ts wrong | Counts the next due time from now, so the schedule drifts
function onWake(due: number, now: number, every: number, missed: Missed): { run: number[]; next: number } {
  if (now < due + every) return { run: [due], next: due + every };
  const run: number[] = [];
  for (let t = due; t <= now; t += every) run.push(t);
  return { run: missed === 'skip' ? [] : missed === 'once' ? run.slice(-1) : run, next: now + every };
}
```

```ts wrong | Skips a run that is only a little late
function onWake(due: number, now: number, every: number, missed: Missed): { run: number[]; next: number } {
  const latest = due + Math.floor((now - due) / every) * every;
  const run: number[] = [];
  for (let t = due; t <= latest; t += every) run.push(t);
  return { run: missed === 'skip' && now > due ? [] : missed === 'once' ? [latest] : run, next: latest + every };
}
```
```ts wrong | Leaves out a run that is due at this very moment
function onWake(due: number, now: number, every: number, missed: Missed): { run: number[]; next: number } {
  const latest = due + Math.floor((now - due) / every) * every;
  const next = latest + every;
  if (latest === due) return { run: [due], next };
  if (missed === 'skip') return { run: [], next };
  if (missed === 'once') return { run: [latest], next };
  const run: number[] = [];
  for (let t = due; t < now; t += every) run.push(t);
  return { run, next };
}
```

```ts wrong | Always runs once, whatever the policy
function onWake(due: number, now: number, every: number, missed: Missed): { run: number[]; next: number } {
  return { run: [due], next: due + every };
}
```

hint: The latest time that is already due is `due` plus a whole number of periods.
why: A report for every hour needs `catch-up`, a cache refresh `once`, a heartbeat `skip`. The next time stays on the original grid, so lateness does not build up.

## number | backoff | When the last attempt happens
see: retries

A task retries with waits of 200 ms, doubling, capped at 3,000 ms. It gets 8 attempts in all and every one fails. The first is at 0.

field: Time of the last attempt without jitter || 12000 || 0 || ms
field: Average time of the last attempt with full jitter || 6000 || 0 || ms

hint: Eight attempts have seven waits. Apply the cap to each.
why: The waits are 200, 400, 800, 1,600, 3,000, 3,000 and 3,000 ms. Full jitter halves each on average, and its real gain is that clients stop arriving together.
