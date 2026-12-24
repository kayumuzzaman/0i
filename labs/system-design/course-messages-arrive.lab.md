---
title: Lose no order, make no second one
minutes: 40
goal: Fix a relay that drops events, give idempotency keys an expiry, handle a poison message, and size the queue for a bigger sale.
---
A'xoShop's order service saves orders in its own database and tells the rest of the shop through a broker. A crash can come between any two statements.

## code | relay | Fix a relay that loses events
see: step-12-outbox

`relay(outbox, publish)` publishes the unsent rows in order and returns how many it published. `publish` throws when the broker is down or the process dies.

It has a planted bug: one failure and an event is gone for good. Fix it so that every event reaches the broker at least once, in order. A failure may stop the run; the next run carries on.

```ts setup
interface OutboxRow { id: string; sent: boolean }
```

```ts starter
function relay(outbox: OutboxRow[], publish: (id: string) => void): number {
  let published = 0;
  for (const row of outbox.filter((r) => !r.sent)) {
    row.sent = true;
    publish(row.id);
    published += 1;
  }
  return published;
}
```

```ts tests
const rows = (): OutboxRow[] => ['e-1', 'e-2', 'e-3'].map((id) => ({ id, sent: false }));
test('a healthy run publishes each row once', () => {
  const outbox = rows();
  const got: string[] = [];
  assert.equal(relay(outbox, (id) => got.push(id)), 3);
  assert.deepEqual(got, ['e-1', 'e-2', 'e-3']);
  assert.equal(relay(outbox, (id) => got.push(id)), 0, 'sent rows were published again');
});
test('an event that the broker refused is sent by the next run', () => {
  const outbox = rows();
  const got: string[] = [];
  let down = true;
  const publish = (id: string) => {
    if (down && id === 'e-2') throw new Error('broker down');
    got.push(id);
  };
  try { relay(outbox, publish); } catch { /* the run may stop or report it */ }
  down = false;
  relay(outbox, publish);
  assert.deepEqual([...new Set(got)].sort(), ['e-1', 'e-2', 'e-3']);
});
test('nothing overtakes an event that has not been sent', () => {
  const got: string[] = [];
  try { relay(rows(), (id) => { if (id === 'e-1') throw new Error('broker down'); got.push(id); }); } catch { /* fine */ }
  assert.deepEqual(got, []);
});
```

```ts solution
function relay(outbox: OutboxRow[], publish: (id: string) => void): number {
  let published = 0;
  for (const row of outbox.filter((r) => !r.sent)) {
    publish(row.id);
    row.sent = true;
    published += 1;
  }
  return published;
}
```

```ts wrong | Carries on past a failed event, so later ones overtake it
function relay(outbox: OutboxRow[], publish: (id: string) => void): number {
  let published = 0;
  for (const row of outbox.filter((r) => !r.sent)) {
    try { publish(row.id); row.sent = true; published += 1; } catch { /* try again next time */ }
  }
  return published;
}
```

hint: What does the row say if the process dies on the line between marking and publishing?
why: Publishing before marking can send an event twice, and marking before publishing can lose it. A duplicate can be absorbed by the consumer. A lost event cannot.

## code | keys | Claim a key, and let a dead claim expire
see: step-15-idempotency

The chapter notes that a crash between claiming a key and storing the answer leaves every retry hearing "still processing" for a day. Add the expiry a real store would have.

Write `Keys`. `claim(key, nowMs)` returns `'run'` when the caller must do the work, `'still-processing'` while another claim is younger than 30 seconds, or the stored response. `finish(key, response)` stores a successful answer. `fail(key)` forgets the key, because errors are not cached.

```ts starter
class Keys {
  claim(key: string, nowMs: number): string {
    return 'run';
  }
  finish(key: string, response: string): void {}
  fail(key: string): void {}
}
```

```ts tests
test('a retry during the first attempt is told to wait', () => {
  const k = new Keys();
  assert.equal(k.claim('a', 0), 'run');
  assert.equal(k.claim('a', 10_000), 'still-processing');
  assert.equal(k.claim('b', 10_000), 'run');
});
test('a retry after success gets the same answer, however late', () => {
  const k = new Keys();
  k.claim('a', 0);
  k.finish('a', 'order o-0001');
  assert.equal(k.claim('a', 500), 'order o-0001');
  assert.equal(k.claim('a', 3_600_000), 'order o-0001', 'a finished key does not expire after 30 s');
});
test('a failed attempt can be tried again at once', () => {
  const k = new Keys();
  k.claim('a', 0);
  k.fail('a');
  assert.equal(k.claim('a', 1), 'run');
});
test('a claim abandoned by a crash is taken over once', () => {
  const k = new Keys();
  k.claim('a', 0);
  assert.equal(k.claim('a', 30_000), 'run');
  assert.equal(k.claim('a', 30_001), 'still-processing', 'the new claim needs its own 30 seconds');
});
```

```ts solution
class Keys {
  private rows = new Map<string, { since: number; response?: string }>();
  claim(key: string, nowMs: number): string {
    const row = this.rows.get(key);
    if (row?.response !== undefined) return row.response;
    if (row && nowMs - row.since < 30_000) return 'still-processing';
    this.rows.set(key, { since: nowMs });
    return 'run';
  }
  finish(key: string, response: string): void {
    const row = this.rows.get(key);
    if (row) row.response = response;
  }
  fail(key: string): void {
    this.rows.delete(key);
  }
}
```

```ts wrong | Lets an expired claim run again without renewing it
class Keys {
  private rows = new Map<string, { since: number; response?: string }>();
  claim(key: string, nowMs: number): string {
    const row = this.rows.get(key);
    if (!row) { this.rows.set(key, { since: nowMs }); return 'run'; }
    if (row.response !== undefined) return row.response;
    return nowMs - row.since < 30_000 ? 'still-processing' : 'run';
  }
  finish(key: string, response: string): void { const row = this.rows.get(key); if (row) row.response = response; }
  fail(key: string): void { this.rows.delete(key); }
}
```

hint: Keep, for each key, the time of the claim and the response once there is one.
why: The expiry has to be several times the longest normal request. Too short, and two workers do the work at once; that is why the payment company still gets its own key.

## code | dlq | Stop one bad message from blocking the queue
see: step-16-dead-letter-queues

Write `consume(queue, handler)`. Messages are handled in order. A message that throws is tried again at once, at most 5 times in all. One that throws `BrokenData` is not retried. A message that is given up on goes to the dead-letter list with its attempt count and error message. A message whose `id` was already handled successfully is skipped.

Return `{ done, dead }`, where `done` lists the ids handled.

```ts setup
class BrokenData extends Error {}
interface Message { id: string; product: string }
interface Dead { id: string; attempts: number; error: string }
```

```ts starter
function consume(queue: Message[], handler: (m: Message) => void): { done: string[]; dead: Dead[] } {
  const done: string[] = [];
  for (const m of queue) {
    handler(m);
    done.push(m.id);
  }
  return { done, dead: [] };
}
```

```ts tests
const msg = (id: string): Message => ({ id, product: 'p07' });
test('a broken message goes aside at once and the next is handled', () => {
  let calls = 0;
  const out = consume([msg('bad'), msg('good')], (m) => { calls += 1; if (m.id === 'bad') throw new BrokenData('no product p99'); });
  assert.deepEqual(out.done, ['good']);
  assert.deepEqual(out.dead, [{ id: 'bad', attempts: 1, error: 'no product p99' }]);
  assert.equal(calls, 2);
});
test('a passing outage is retried', () => {
  let failures = 2;
  const out = consume([msg('a'), msg('b')], () => { if (failures > 0) { failures -= 1; throw new Error('timeout'); } });
  assert.deepEqual(out, { done: ['a', 'b'], dead: [] });
});
test('retries stop after 5 attempts', () => {
  let calls = 0;
  const out = consume([msg('a')], () => { calls += 1; if (calls < 50) throw new Error('timeout'); });
  assert.equal(calls, 5);
  assert.deepEqual(out.dead, [{ id: 'a', attempts: 5, error: 'timeout' }]);
});
test('a redelivered message is not handled twice', () => {
  let calls = 0;
  const out = consume([msg('a'), msg('a')], () => { calls += 1; });
  assert.equal(calls, 1);
  assert.deepEqual(out.done, ['a']);
});
test('a message that was given up on is tried again if it comes back', () => {
  let down = true;
  const run = consume([{ id: 'm9', product: 'p07' }, { id: 'm9', product: 'p07' }], () => {
    if (down) { down = false; throw new BrokenData('no price yet'); }
  });
  assert.deepEqual(run.done, ['m9'], 'only a message that was handled successfully may be skipped');
  assert.equal(run.dead.length, 1);
});
```

```ts solution
function consume(queue: Message[], handler: (m: Message) => void): { done: string[]; dead: Dead[] } {
  const done: string[] = [];
  const dead: Dead[] = [];
  for (const m of queue) {
    if (done.includes(m.id)) continue;
    for (let attempts = 1; ; attempts += 1) {
      try {
        handler(m);
        done.push(m.id);
        break;
      } catch (e) {
        if (e instanceof BrokenData || attempts === 5) {
          dead.push({ id: m.id, attempts, error: (e as Error).message });
          break;
        }
      }
    }
  }
  return { done, dead };
}
```

```ts wrong | Retries broken data as often as a timeout
function consume(queue: Message[], handler: (m: Message) => void): { done: string[]; dead: Dead[] } {
  const done: string[] = [];
  const dead: Dead[] = [];
  for (const m of queue) {
    if (done.includes(m.id)) continue;
    for (let attempts = 1; ; attempts += 1) {
      try { handler(m); done.push(m.id); break; } catch (e) {
        if (attempts === 5) { dead.push({ id: m.id, attempts, error: (e as Error).message }); break; }
      }
    }
  }
  return { done, dead };
}
```

```ts wrong | Marks a message as handled before it succeeds
function consume(queue: Message[], handler: (m: Message) => void): { done: string[]; dead: Dead[] } {
  const done: string[] = [];
  const dead: Dead[] = [];
  const seen = new Set<string>();
  for (const m of queue) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    for (let attempt = 1; ; attempt += 1) {
      try {
        handler(m);
        done.push(m.id);
        break;
      } catch (error) {
        if (error instanceof BrokenData || attempt === 5) {
          dead.push({ id: m.id, attempts: attempt, error: (error as Error).message });
          break;
        }
      }
    }
  }
  return { done, dead };
}
```

hint: Put a loop over the attempts inside the loop over the messages.
why: The cap bounds how long one bad message can hold up the others, and the list keeps the order for a person to repair. Dropping it would lose a real sale.

## number | sale | Size the queue for a bigger sale
see: step-13-load-leveling

Next year's sale brings 18,000 orders in 6 minutes, evenly. One inventory worker reserves 1,200 orders a minute, and nothing else limits it.

field: Orders waiting when the sale ends, one worker || 10800 || 0 || orders
field: Minutes until that one worker has finished all of them || 15 || 0 || minutes
field: Fewest workers that keep the queue at or below 2,000 orders throughout || 3 || 0 || workers

hint: The queue grows by the arrival rate minus the service rate, for as long as the sale lasts.
hint: With two workers the queue still grows by 600 a minute.
why: A queue hides a short peak and does nothing about a consumer that is too slow for longer. Watch the depth, and add workers only as far as the database behind them can bear.
