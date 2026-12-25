---
title: Keep the shop up when payment is not
minutes: 45
goal: Write a retry rule that respects the whole budget, a breaker that also notices slow successes, honest fallbacks, and a sense of what deserves a page.
---
A'xoShop's card hold normally takes 300 ms. Today the payment company is slow, then silent, and you are writing what the order service does about it.

## code | next-wait | Decide whether to try again, and when
see: step-18-retries

The chapter's `withRetry` never looks at the 10,000 ms budget, so a long `Retry-After` can run past it. Write the decision yourself.

`nextWait(failure, attempt, elapsedMs, random)` is called after attempt number `attempt` (1, 2 or 3) failed, `elapsedMs` after the first one began. Return the milliseconds to wait, or `null` to give up.

- Retry only a timeout, 429, 502, 503 or 504. Make at most 3 attempts.
- Wait `Math.floor(random() * window)`, where the window is 1000 after the first attempt and 2000 after the second.
- A 429 with `retryAfterMs` waits exactly that long instead.
- Give up if the wait plus one more 2,000 ms attempt would end after 10,000 ms.

```ts setup
interface Failure { status: number | 'timeout' | 'declined'; retryAfterMs?: number }
```

```ts starter
function nextWait(failure: Failure, attempt: number, elapsedMs: number, random: () => number): number | null {
  return 0;
}
```

```ts tests
const half = () => 0.5;
test('only transient failures are retried', () => {
  for (const status of ['timeout', 429, 502, 503, 504] as const) assert.notEqual(nextWait({ status }, 1, 0, half), null, String(status));
  for (const status of ['declined', 400, 404, 500] as const) assert.equal(nextWait({ status }, 1, 0, half), null, String(status));
});
test('the third attempt is the last', () => {
  assert.equal(nextWait({ status: 503 }, 3, 5000, half), null);
});
test('the wait is random inside a window that grows', () => {
  assert.equal(nextWait({ status: 503 }, 1, 0, half), 500);
  assert.equal(nextWait({ status: 503 }, 2, 3000, half), 1000);
  assert.equal(nextWait({ status: 503 }, 1, 0, () => 0.25), 250);
});
test('Retry-After is obeyed, not drawn at random', () => {
  assert.equal(nextWait({ status: 429, retryAfterMs: 4000 }, 1, 100, half), 4000);
  assert.equal(nextWait({ status: 429, retryAfterMs: 0 }, 1, 100, half), 0, 'zero is an answer too: try again now');
});
test('no attempt is started that cannot finish inside the budget', () => {
  assert.equal(nextWait({ status: 429, retryAfterMs: 30_000 }, 1, 100, half), null);
  assert.equal(nextWait({ status: 503 }, 1, 7500, half), 500, '7500 + 500 + 2000 is exactly the budget');
  assert.equal(nextWait({ status: 503 }, 1, 7501, half), null);
});
```

```ts solution
function nextWait(failure: Failure, attempt: number, elapsedMs: number, random: () => number): number | null {
  const transient: Failure['status'][] = ['timeout', 429, 502, 503, 504];
  if (attempt >= 3 || !transient.includes(failure.status)) return null;
  const wait = failure.status === 429 && failure.retryAfterMs !== undefined
    ? failure.retryAfterMs
    : Math.floor(random() * (attempt === 1 ? 1000 : 2000));
  return elapsedMs + wait + 2000 <= 10_000 ? wait : null;
}
```

```ts wrong | Checks only that the wait itself fits in the budget
function nextWait(failure: Failure, attempt: number, elapsedMs: number, random: () => number): number | null {
  const transient: Failure['status'][] = ['timeout', 429, 502, 503, 504];
  if (attempt >= 3 || !transient.includes(failure.status)) return null;
  const wait = failure.status === 429 && failure.retryAfterMs !== undefined ? failure.retryAfterMs : Math.floor(random() * (attempt === 1 ? 1000 : 2000));
  return elapsedMs + wait <= 10_000 ? wait : null;
}
```

```ts wrong | Waits a fixed time, so every client returns together
function nextWait(failure: Failure, attempt: number, elapsedMs: number, random: () => number): number | null {
  const transient: Failure['status'][] = ['timeout', 429, 502, 503, 504];
  if (attempt >= 3 || !transient.includes(failure.status)) return null;
  const wait = failure.status === 429 && failure.retryAfterMs !== undefined ? failure.retryAfterMs : attempt * 1000;
  return elapsedMs + wait + 2000 <= 10_000 ? wait : null;
}
```

hint: Work out the wait first, then make one budget check that covers both kinds of wait.
why: A retry that cannot finish in time only adds load. The budget belongs to the whole request, so the rule has to know how much of it is already gone.

## code | breaker | Trip on slow calls as well as failed ones
see: step-19-circuit-breaker

The chapter's breaker counts failures, so calls that succeed after 1.8 seconds never open it. Write `Breaker` so that it does notice.

`record(ok, ms, now)` notes one finished call. A call is **bad** if it failed or took 1,000 ms or more. When the last 20 calls have been seen and more than half of them are bad, the breaker opens. `allows(now)` is false while it is open. After 30,000 ms it lets calls through as trials: the next recorded call closes it if good (with an empty history) and reopens it if bad. A call that ends while the breaker is still open began before it opened: ignore it.

```ts starter
class Breaker {
  allows(now: number): boolean {
    return true;
  }
  record(ok: boolean, ms: number, now: number): void {}
}
```

```ts tests
const feed = (b: Breaker, n: number, ok: boolean, ms: number, now = 0) => { for (let i = 0; i < n; i += 1) b.record(ok, ms, now); };
test('11 failures in 20 calls open it, 10 do not', () => {
  const a = new Breaker();
  feed(a, 10, true, 300); feed(a, 10, false, 300);
  assert.equal(a.allows(0), true);
  a.record(false, 300, 0);
  assert.equal(a.allows(0), false);
});
test('slow successes open it too', () => {
  const b = new Breaker();
  feed(b, 20, true, 1800);
  assert.equal(b.allows(0), false);
});
test('a few calls are not enough to judge', () => {
  const b = new Breaker();
  feed(b, 19, false, 2000);
  assert.equal(b.allows(0), true);
});
test('old calls leave the window', () => {
  const b = new Breaker();
  feed(b, 10, false, 300); feed(b, 20, true, 300); feed(b, 10, false, 300);
  assert.equal(b.allows(0), true);
  const healthy = new Breaker();
  feed(healthy, 1000, true, 300); feed(healthy, 11, false, 300);
  assert.equal(healthy.allows(0), false, 'only the last 20 count: a good morning must not delay the breaker in the afternoon');
});
test('a call of exactly 1,000 ms is already slow', () => {
  const slow = new Breaker();
  feed(slow, 20, true, 1000);
  assert.equal(slow.allows(0), false);
  const quick = new Breaker();
  feed(quick, 20, true, 999);
  assert.equal(quick.allows(0), true);
});
test('a late answer during the 30 seconds changes nothing', () => {
  const b = new Breaker();
  feed(b, 20, false, 300);
  b.record(true, 300, 5000);
  assert.equal(b.allows(5001), false, 'this call began before the breaker opened, so it is not a trial');
  b.record(false, 300, 6000);
  assert.equal(b.allows(30_000), true, 'a late failure must not stretch the 30 seconds');
});
test('after 30 seconds one good trial closes it and forgets the past', () => {
  const b = new Breaker();
  feed(b, 20, false, 300);
  assert.equal(b.allows(29_999), false);
  assert.equal(b.allows(30_000), true);
  b.record(true, 300, 30_000);
  b.record(false, 300, 30_001);
  assert.equal(b.allows(30_001), true, 'one failure after closing must not reopen it');
});
test('a bad trial opens it for another 30 seconds', () => {
  const b = new Breaker();
  feed(b, 20, false, 300);
  b.allows(30_000);
  b.record(true, 1500, 30_000);
  assert.equal(b.allows(59_999), false);
  assert.equal(b.allows(60_000), true);
});
```

```ts solution
class Breaker {
  private window: boolean[] = [];
  private openUntil: number | null = null;

  allows(now: number): boolean {
    return this.openUntil === null || now >= this.openUntil;
  }

  record(ok: boolean, ms: number, now: number): void {
    const bad = !ok || ms >= 1000;
    if (this.openUntil !== null) {
      if (now < this.openUntil) return;
      this.openUntil = bad ? now + 30_000 : null;
      this.window = [];
      return;
    }
    this.window.push(bad);
    if (this.window.length > 20) this.window.shift();
    if (this.window.length === 20 && this.window.filter(Boolean).length > 10) this.openUntil = now + 30_000;
  }
}
```

```ts wrong | Counts only failures
class Breaker {
  private window: boolean[] = [];
  private openUntil: number | null = null;
  allows(now: number): boolean { return this.openUntil === null || now >= this.openUntil; }
  record(ok: boolean, ms: number, now: number): void {
    if (this.openUntil !== null) { if (now < this.openUntil) return; this.openUntil = ok ? null : now + 30_000; this.window = []; return; }
    this.window.push(!ok);
    if (this.window.length > 20) this.window.shift();
    if (this.window.length === 20 && this.window.filter(Boolean).length > 10) this.openUntil = now + 30_000;
  }
}
```

```ts wrong | Keeps the old failures after a good trial
class Breaker {
  private window: boolean[] = [];
  private openUntil: number | null = null;
  allows(now: number): boolean { return this.openUntil === null || now >= this.openUntil; }
  record(ok: boolean, ms: number, now: number): void {
    const bad = !ok || ms >= 1000;
    if (this.openUntil !== null) {
      if (now < this.openUntil) return;
      if (bad) { this.openUntil = now + 30_000; return; }
      this.openUntil = null;
    }
    this.window.push(bad);
    if (this.window.length > 20) this.window.shift();
    if (this.window.length === 20 && this.window.filter(Boolean).length > 10) this.openUntil = now + 30_000;
  }
}
```

```ts wrong | Judges all calls since the start, so a long healthy history hides an outage
class Breaker {
  private calls = 0;
  private bad = 0;
  private openUntil: number | null = null;
  allows(now: number): boolean { return this.openUntil === null || now >= this.openUntil; }
  record(ok: boolean, ms: number, now: number): void {
    const bad = !ok || ms >= 1000;
    if (this.openUntil !== null) {
      if (now < this.openUntil) return;
      this.openUntil = bad ? now + 30_000 : null;
      this.calls = 0;
      this.bad = 0;
      return;
    }
    this.calls += 1;
    if (bad) this.bad += 1;
    if (this.calls >= 20 && this.bad > this.calls / 2) this.openUntil = now + 30_000;
  }
}
```

```ts wrong | Takes a late answer for a trial and closes too early
class Breaker {
  private window: boolean[] = [];
  private openUntil: number | null = null;
  allows(now: number): boolean { return this.openUntil === null || now >= this.openUntil; }
  record(ok: boolean, ms: number, now: number): void {
    const bad = !ok || ms >= 1000;
    if (this.openUntil !== null) {
      this.openUntil = bad ? now + 30_000 : null;
      this.window = [];
      return;
    }
    this.window = [...this.window, bad].slice(-20);
    if (this.window.length === 20 && this.window.filter(Boolean).length > 10) this.openUntil = now + 30_000;
  }
}
```

hint: One field can hold the whole state: `null` when closed, or the time the cool-down ends.
why: A dependency that is slow holds threads exactly as a dead one does. Counting slow calls as bad lets the breaker act before the pool fills.

## code | fallbacks | Degrade without lying
see: step-21-degradation

Write `checkoutPage(shop, lastStock)`. Each function on `shop` may throw.

- Stock: show the live count. If it fails, show `lastStock` and set `stale` to true.
- Recommendations: if they fail, show an empty list.
- Payment: `order` is `'confirmed'` only if `shop.hold()` returns `true`. If it returns `false` it is `'declined'`, and if it throws it is `'rejected'`.
- `fallbacks` lists the names of the services that failed: `'stock'`, `'picks'`, `'payment'`.

```ts setup
interface Shop { stock(): number; picks(): string[]; hold(): boolean }
interface Page { pairs: number; stale: boolean; picks: string[]; order: 'confirmed' | 'declined' | 'rejected'; fallbacks: string[] }
```

```ts starter
function checkoutPage(shop: Shop, lastStock: number): Page {
  return { pairs: shop.stock(), stale: false, picks: shop.picks(), order: shop.hold() ? 'confirmed' : 'declined', fallbacks: [] };
}
```

```ts tests
const healthy: Shop = { stock: () => 7, picks: () => ['p01'], hold: () => true };
const fail = (): never => { throw new Error('503'); };
const page = (change: Partial<Shop>) => checkoutPage({ ...healthy, ...change }, 9);
test('a healthy page uses no fallback', () => {
  assert.deepEqual(page({}), { pairs: 7, stale: false, picks: ['p01'], order: 'confirmed', fallbacks: [] });
  assert.equal(page({ hold: () => false }).order, 'declined');
});
test('without recommendations the page is still served', () => {
  assert.deepEqual(page({ picks: fail }), { pairs: 7, stale: false, picks: [], order: 'confirmed', fallbacks: ['picks'] });
});
test('an old stock count is marked as old', () => {
  const p = page({ stock: fail });
  assert.equal(p.pairs, 9);
  assert.equal(p.stale, true);
  assert.deepEqual(p.fallbacks, ['stock']);
});
test('sold out is a live answer, not a missing one', () => {
  const p = page({ stock: () => 0 });
  assert.deepEqual([p.pairs, p.stale], [0, false], 'the page offers pairs that are gone');
});
test('payment that does not answer is never a confirmation', () => {
  const p = page({ hold: fail });
  assert.equal(p.order, 'rejected');
  assert.deepEqual(p.fallbacks, ['payment']);
});
test('everything can fail at once', () => {
  const p = checkoutPage({ stock: fail, picks: fail, hold: fail }, 9);
  assert.deepEqual([...p.fallbacks].sort(), ['payment', 'picks', 'stock']);
});
```

```ts solution
function checkoutPage(shop: Shop, lastStock: number): Page {
  const fallbacks: string[] = [];
  const attempt = <T>(name: string, work: () => T, otherwise: T): T => {
    try {
      return work();
    } catch {
      fallbacks.push(name);
      return otherwise;
    }
  };
  const pairs = attempt('stock', shop.stock, lastStock);
  const picks = attempt('picks', shop.picks, []);
  const order = attempt<Page['order']>('payment', () => (shop.hold() ? 'confirmed' : 'declined'), 'rejected');
  return { pairs, stale: fallbacks.includes('stock'), picks, order, fallbacks };
}
```

```ts wrong | Confirms the order and hopes to charge later
function checkoutPage(shop: Shop, lastStock: number): Page {
  const fallbacks: string[] = [];
  const attempt = <T>(name: string, work: () => T, otherwise: T): T => { try { return work(); } catch { fallbacks.push(name); return otherwise; } };
  const pairs = attempt('stock', shop.stock, lastStock);
  const picks = attempt('picks', shop.picks, []);
  const order = attempt<Page['order']>('payment', () => (shop.hold() ? 'confirmed' : 'declined'), 'confirmed');
  return { pairs, stale: fallbacks.includes('stock'), picks, order, fallbacks };
}
```

```ts wrong | Shows the old count when the live one is zero
function checkoutPage(shop: Shop, lastStock: number): Page {
  const fallbacks: string[] = [];
  let live: number | undefined;
  let picks: string[] = [];
  let order: Page['order'] = 'rejected';
  try { live = shop.stock(); } catch { fallbacks.push('stock'); }
  try { picks = shop.picks(); } catch { fallbacks.push('picks'); }
  try { order = shop.hold() ? 'confirmed' : 'declined'; } catch { fallbacks.push('payment'); }
  return { pairs: live || lastStock, stale: fallbacks.includes('stock'), picks, order, fallbacks };
}
```

hint: One small helper that runs a function, and on an error records the name and returns a substitute, covers all three.
why: Each dependency gets the best honest answer: old data marked as old, a missing extra, or a clear refusal. A confirmation is never a fallback.

## number | pools | Size the bulkhead for a bigger peak
see: step-20-bulkheads

The peak grows to 150 checkouts a second. Each checkout makes one recommendation call (1,800 ms) and one payment call (300 ms).

field: Threads that recommendations would hold in a shared pool || 270 || 0 || threads
field: Threads that payment needs on average || 45 || 0 || threads
field: Recommendation calls served per second by a pool of 30 || 16.7 || 2% || calls/s

hint: Threads busy equals calls per second times seconds per call.
hint: Each of the 30 threads finishes one call every 1.8 seconds.
why: Recommendations alone would want more than the 200 threads there are. A pool of 30 turns most suggestions away on purpose, and payment keeps its room.

## sort | pages | Page someone, or put it on a dashboard
see: step-22-observability

The shop collects all of these. Decide which should wake somebody at 3 a.m.

item: The oldest unsent outbox row is 10 minutes old || Page || Work is being lost, whatever the relay's health check says.
item: The dead-letter queue went from 0 to 1 || Page || An order will never be done unless a person looks.
item: The payment breaker is open || Page || Customers feel it at once: no checkout succeeds.
item: The recommendations breaker is open || Dashboard || It costs a few suggestions.
item: A few duplicate events were rejected || Dashboard || The protection is doing its job.
item: A queue is deep but draining || Dashboard || No customer has been hurt and no work lost.

hint: Ask whether a customer feels it, or whether work is lost.
why: Pages that need no action teach people to ignore pages, and then the one that matters is missed.
