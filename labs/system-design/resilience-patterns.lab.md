---
title: Keep one slow service from taking down the rest
minutes: 45
goal: Write a rate limiter that says when to come back, a breaker that sends exactly one trial, a retry budget that holds in an outage, and a server that stays useful at three times its capacity.
---
The tags service is slow again, and the photo app is about to fail because of a feature that nobody would miss. You will build four of the defenses. The tests are small simulations of a bad afternoon, so the numbers show whether your version would have held.

## code | bucket | Write a token bucket that says when to come back
see: token-bucket

Finish `take(now, cost)`. Tokens come back at `rate` per second, up to `capacity`, and the bucket starts full. If there are enough tokens, take them and return `{ ok: true, retryAfterMs: 0 }`. If not, take nothing and return `ok: false` with the number of milliseconds until the same call would pass, rounded up. A cost above the capacity can never pass, so its `retryAfterMs` is `Infinity`.

Use no timer. Work out the refill when a request arrives.

```ts starter
class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(private rate: number, private capacity: number, now: number) {
    this.tokens = capacity;
    this.last = now;
  }

  take(now: number, cost = 1): { ok: boolean; retryAfterMs: number } {
    if (this.tokens < cost) return { ok: false, retryAfterMs: 1000 };
    this.tokens -= cost;
    return { ok: true, retryAfterMs: 0 };
  }
}
```

```ts tests
test('20 tokens let a burst of 20 through and refuse the other 20', () => {
  const bucket = new TokenBucket(5, 20, 0);
  assert.equal(Array.from({ length: 40 }, () => bucket.take(0)).filter((r) => r.ok).length, 20);
});
test('at 5 tokens a second, an empty bucket says 200 ms, and that is true', () => {
  const bucket = new TokenBucket(5, 20, 0);
  for (let i = 0; i < 20; i += 1) bucket.take(0);
  assert.close(bucket.take(0).retryAfterMs, 200, 1);
  assert.equal(bucket.take(150).ok, false, 'after 150 ms');
  assert.equal(bucket.take(201).ok, true, 'after the time it named');
});
test('30 requests a second for 10 s, against 50 tokens and 10 a second: about 150 pass', () => {
  const bucket = new TokenBucket(10, 50, 0);
  let passed = 0;
  for (let i = 0; i < 300; i += 1) if (bucket.take((i * 1000) / 30).ok) passed += 1;
  assert.close(passed, 150, 2);
});
test('a quiet hour does not save up more than one full bucket', () => {
  const bucket = new TokenBucket(5, 20, 0);
  assert.equal(Array.from({ length: 100 }, () => bucket.take(3_600_000)).filter((r) => r.ok).length, 20);
});
test('an expensive request takes more, and waits for longer', () => {
  const bucket = new TokenBucket(5, 20, 0);
  assert.ok(bucket.take(0, 15).ok);
  const refused = bucket.take(0, 10);
  assert.equal(refused.ok, false);
  assert.close(refused.retryAfterMs, 1000, 1, '5 tokens are there and 10 are needed');
  assert.ok(bucket.take(0, 5).ok, 'a refused request must not take tokens');
  assert.equal(bucket.take(0, 21).retryAfterMs, Infinity, 'more than the bucket can ever hold');
});
test('a cost equal to the capacity passes when the bucket is full', () => {
  assert.equal(new TokenBucket(5, 20, 0).take(0, 20).ok, true);
});
```

```ts solution
class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(private rate: number, private capacity: number, now: number) {
    this.tokens = capacity;
    this.last = now;
  }

  take(now: number, cost = 1): { ok: boolean; retryAfterMs: number } {
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.rate);
    this.last = now;
    if (cost > this.capacity) return { ok: false, retryAfterMs: Infinity };
    if (this.tokens < cost) return { ok: false, retryAfterMs: Math.ceil(((cost - this.tokens) / this.rate) * 1000) };
    this.tokens -= cost;
    return { ok: true, retryAfterMs: 0 };
  }
}
```

```ts wrong | Forgets the cap, so an idle client saves up an hour of requests
class TokenBucket {
  private tokens: number; private last: number;
  constructor(private rate: number, private capacity: number, now: number) { this.tokens = capacity; this.last = now; }
  take(now: number, cost = 1): { ok: boolean; retryAfterMs: number } {
    this.tokens += ((now - this.last) / 1000) * this.rate;
    this.last = now;
    if (cost > this.capacity) return { ok: false, retryAfterMs: Infinity };
    if (this.tokens < cost) return { ok: false, retryAfterMs: Math.ceil(((cost - this.tokens) / this.rate) * 1000) };
    this.tokens -= cost;
    return { ok: true, retryAfterMs: 0 };
  }
}
```

```ts wrong | Always names the time for a single token
class TokenBucket {
  private tokens: number; private last: number;
  constructor(private rate: number, private capacity: number, now: number) { this.tokens = capacity; this.last = now; }
  take(now: number, cost = 1): { ok: boolean; retryAfterMs: number } {
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.rate);
    this.last = now;
    if (this.tokens >= cost) { this.tokens -= cost; return { ok: true, retryAfterMs: 0 }; }
    return { ok: false, retryAfterMs: cost > this.capacity ? Infinity : Math.ceil(1000 / this.rate) };
  }
}
```
```ts wrong | refuses a request that needs exactly the whole bucket
class TokenBucket {
  private tokens: number;
  private last: number;
  constructor(private rate: number, private capacity: number, now: number) { this.tokens = capacity; this.last = now; }
  take(now: number, cost = 1): { ok: boolean; retryAfterMs: number } {
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) * this.rate) / 1000);
    this.last = now;
    if (cost >= this.capacity) return { ok: false, retryAfterMs: Infinity };
    if (this.tokens < cost) return { ok: false, retryAfterMs: Math.ceil(((cost - this.tokens) * 1000) / this.rate) };
    this.tokens -= cost;
    return { ok: true, retryAfterMs: 0 };
  }
}
```
hint: The refill since the last call is `(now - last) / 1000 * rate`. Add it first, cap it at `capacity`, and only then decide.
hint: The missing tokens are `cost - tokens`. Divide by `rate` to get seconds.
why: `retryAfterMs` is what goes into the `Retry-After` header. A client that knows when to come back sends one more request. A client that has to guess sends many, and each of them costs you work.

## code | breaker | Let exactly one trial through
see: circuit-breaker

This is the chapter's breaker. It works as long as calls come one after another. In production, hundreds of calls are waiting when the cool-down ends, and the starter lets all of them hit a service that is only just getting up. Fix two things.

- When the cool-down is over, one call goes through as the trial. Until it has finished, every other call fails at once with `circuit open`.
- Only the trial may close an open breaker. A slow call that began before the breaker opened may still succeed, and that must not close it.

```ts starter
class CircuitBreaker {
  private state: 'closed' | 'open' | 'half-open' = 'closed';
  private failures = 0;
  private openedAt = 0;

  constructor(private threshold: number, private coolDownMs: number, private now: () => number) {}

  async call<T>(action: () => Promise<T>): Promise<T> {
    if (this.state === 'open') {
      if (this.now() - this.openedAt < this.coolDownMs) throw new Error('circuit open');
      this.state = 'half-open';
    }
    try {
      const result = await action();
      this.state = 'closed';
      this.failures = 0;
      return result;
    } catch (error) {
      this.failures += 1;
      if (this.state === 'half-open' || this.failures >= this.threshold) { this.state = 'open'; this.openedAt = this.now(); }
      throw error;
    }
  }
}
```

```ts tests
function lab() {
  const clock = fakeClock(0);
  const service = { up: false, calls: 0 };
  const breaker = new CircuitBreaker(5, 10_000, clock.now);
  const action = async () => { service.calls += 1; if (!service.up) throw new Error('503'); return 'tags'; };
  const send = async (n: number) => {
    const before = service.calls;
    const settled = await Promise.allSettled(Array.from({ length: n }, () => breaker.call(action)));
    return { reached: service.calls - before, ok: settled.filter((s) => s.status === 'fulfilled').length };
  };
  const oneByOne = async (n: number) => { for (let i = 0; i < n; i += 1) await send(1); };
  return { clock, service, breaker, send, oneByOne };
}
test('twenty calls to a dead service: five reach it, fifteen fail at once', async () => {
  const { service, oneByOne } = lab();
  await oneByOne(20);
  assert.equal(service.calls, 5);
});
test('200 calls at the end of the cool-down: one reaches the service', async () => {
  const { clock, send, oneByOne } = lab();
  await oneByOne(5);
  clock.tick(10_000);
  assert.equal((await send(200)).reached, 1, 'calls that reached the service');
});
test('after a failed trial, the breaker waits for another full cool-down', async () => {
  const { clock, send, oneByOne } = lab();
  await oneByOne(5);
  clock.tick(10_000); await send(1);
  clock.tick(9_999);
  assert.equal((await send(20)).reached, 0, 'calls just before the second cool-down ends');
  clock.tick(1);
  assert.equal((await send(20)).reached, 1, 'calls when it has ended');
});
test('a trial that succeeds opens the way for everybody', async () => {
  const { clock, service, send, oneByOne } = lab();
  await oneByOne(5);
  service.up = true;
  clock.tick(10_000);
  assert.deepEqual(await send(20), { reached: 1, ok: 1 });
  assert.deepEqual(await send(20), { reached: 20, ok: 20 });
});
test('a slow call from before the outage does not close the breaker', async () => {
  const { breaker, send, oneByOne } = lab();
  let finish = () => {};
  const slow = breaker.call(() => new Promise<string>((done) => { finish = () => done('late'); }));
  await oneByOne(5);
  finish();
  assert.equal(await slow, 'late', 'the slow call itself still gets its answer');
  assert.equal((await send(10)).reached, 0, 'calls after the late success, with the breaker open');
});
test('only failures in a row open the breaker: a success starts the count again', async () => {
  const { service, send, oneByOne } = lab();
  await oneByOne(4);
  service.up = true; await send(1);
  service.up = false; await oneByOne(4);
  assert.equal((await send(1)).reached, 1, 'after 4 failures, a success and 4 more failures the breaker is still closed');
});
```

```ts solution
class CircuitBreaker {
  private state: 'closed' | 'open' | 'half-open' = 'closed';
  private failures = 0;
  private openedAt = 0;

  constructor(private threshold: number, private coolDownMs: number, private now: () => number) {}

  async call<T>(action: () => Promise<T>): Promise<T> {
    if (this.state === 'half-open') throw new Error('circuit open');
    const trial = this.state === 'open';
    if (trial) {
      if (this.now() - this.openedAt < this.coolDownMs) throw new Error('circuit open');
      this.state = 'half-open';
    }
    try {
      const result = await action();
      if (trial || this.state === 'closed') { this.state = 'closed'; this.failures = 0; }
      return result;
    } catch (error) {
      this.failures += 1;
      if (trial || (this.state === 'closed' && this.failures >= this.threshold)) { this.state = 'open'; this.openedAt = this.now(); }
      throw error;
    }
  }
}
```

```ts wrong | Sends one trial, but lets any success close the breaker
class CircuitBreaker {
  private state: 'closed' | 'open' | 'half-open' = 'closed'; private failures = 0; private openedAt = 0;
  constructor(private threshold: number, private coolDownMs: number, private now: () => number) {}
  async call<T>(action: () => Promise<T>): Promise<T> {
    if (this.state === 'half-open' || (this.state === 'open' && this.now() - this.openedAt < this.coolDownMs)) throw new Error('circuit open');
    if (this.state === 'open') this.state = 'half-open';
    try { const r = await action(); this.state = 'closed'; this.failures = 0; return r; }
    catch (e) {
      this.failures += 1;
      if (this.state === 'half-open' || this.failures >= this.threshold) { this.state = 'open'; this.openedAt = this.now(); }
      throw e;
    }
  }
}
```

```ts wrong | Closes the breaker when the cool-down ends, without a trial
class CircuitBreaker {
  private open = false; private failures = 0; private openedAt = 0;
  constructor(private threshold: number, private coolDownMs: number, private now: () => number) {}
  async call<T>(action: () => Promise<T>): Promise<T> {
    if (this.open && this.now() - this.openedAt < this.coolDownMs) throw new Error('circuit open');
    if (this.open) { this.open = false; this.failures = 0; }
    try { const r = await action(); if (!this.open) this.failures = 0; return r; }
    catch (e) { this.failures += 1; if (this.failures >= this.threshold) { this.open = true; this.openedAt = this.now(); } throw e; }
  }
}
```

hint: While the state is `half-open`, a trial is on its way. Any other call that arrives then must be refused.
hint: Remember in a local variable whether *this* call is the trial. After the `await`, the state may have been changed by other calls.
why: `await` hides the problem: between the check and the result, any number of other calls run. A test with one call at a time will never show it. The service that is restarting will.

## code | budget | Keep a retry budget that holds in an outage
see: retries

Three layers sit above a failing service, and each tries up to three times, so one user request becomes 27 calls. Write the budget that each layer asks. `request(now)` is called for every request the layer receives. `mayRetry(now)` is called before every retry, and answering `true` spends it.

Allow a retry only while retries, this one included, are at most `ratio` times the requests. Count only the last 10,000 ms, so that a quiet day does not save up retries for the outage.

```ts setup
interface Budget { request(now: number): void; mayRetry(now: number): boolean }
// One user request passes through the layers. Each layer makes up to three attempts. Returns whether it succeeded.
function callThrough(layers: Budget[], now: number, service: () => boolean): boolean {
  const [layer, ...below] = layers;
  if (!layer) return service();
  layer.request(now);
  for (let attempt = 1; ; attempt += 1) {
    if (callThrough(below, now, service)) return true;
    if (attempt === 3 || !layer.mayRetry(now)) return false;
  }
}
```

```ts starter
class RetryBudget implements Budget {
  constructor(private ratio: number) {}
  request(now: number): void {}
  mayRetry(now: number): boolean { return true; }
}
```

```ts tests
function outage(layers: number, requests = 1000, budgets = Array.from({ length: layers }, () => new RetryBudget(0.1)), from = 0) {
  let calls = 0;
  for (let i = 0; i < requests; i += 1) callThrough(budgets, from + (i * 9_000) / requests, () => { calls += 1; return false; });
  return calls;
}
test('one layer in an outage: 1,000 requests become at most 1,100 calls', () => {
  assert.ok(outage(1) <= 1100, `the service received ${outage(1)} calls`);
});
test('three layers: at most 1,331 calls, and not 27,000', () => {
  assert.ok(outage(3) <= 1331, `the service received ${outage(3)} calls`);
});
test('the budget is there to be used: small faults are hidden from users', () => {
  const layer = new RetryBudget(0.1);
  let n = 0; let failed = 0;
  for (let i = 0; i < 5000; i += 1) if (!callThrough([layer], i * 10, () => { n += 1; return n % 50 !== 0; })) failed += 1;
  assert.ok(failed <= 2, `${failed} of 5,000 users saw an error although a single retry would have helped`);
});
test('ten quiet minutes do not save up retries for the outage', () => {
  const layer = new RetryBudget(0.1);
  for (let i = 0; i < 60_000; i += 1) callThrough([layer], i * 10, () => true);
  const calls = outage(1, 1000, [layer], 600_000 + 10_001);
  assert.ok(calls <= 1100, `the service received ${calls} calls for 1,000 requests`);
});
test('retries of an earlier outage are forgotten too', () => {
  const layer = new RetryBudget(0.1);
  outage(1, 1000, [layer]);
  const calls = outage(1, 1000, [layer], 30_000);
  assert.ok(calls >= 1090 && calls <= 1100, `the second outage caused ${calls} calls, and 100 retries were allowed again`);
});
```

```ts solution
class RetryBudget implements Budget {
  private requests: number[] = [];
  private retries: number[] = [];
  constructor(private ratio: number) {}

  private forget(now: number): void {
    while (this.requests.length > 0 && this.requests[0] <= now - 10_000) this.requests.shift();
    while (this.retries.length > 0 && this.retries[0] <= now - 10_000) this.retries.shift();
  }
  request(now: number): void {
    this.forget(now);
    this.requests.push(now);
  }
  mayRetry(now: number): boolean {
    this.forget(now);
    if (this.retries.length + 1 > this.requests.length * this.ratio) return false;
    this.retries.push(now);
    return true;
  }
}
```

```ts wrong | Counts since the start, so a quiet day pays for a storm of retries
class RetryBudget implements Budget {
  private requests = 0; private retries = 0;
  constructor(private ratio: number) {}
  request(now: number): void { this.requests += 1; }
  mayRetry(now: number): boolean {
    if (this.retries + 1 > this.requests * this.ratio) return false;
    this.retries += 1;
    return true;
  }
}
```

```ts wrong | Counts each retry as a request too, so retries earn more retries
class RetryBudget implements Budget {
  private requests: number[] = []; private retries: number[] = [];
  constructor(private ratio: number) {}
  request(now: number): void { this.requests.push(now); }
  mayRetry(now: number): boolean {
    this.requests = this.requests.filter((t) => t > now - 10_000);
    this.retries = this.retries.filter((t) => t > now - 10_000);
    if (this.retries.length + 1 > (this.requests.length + this.retries.length) * this.ratio) return false;
    this.retries.push(now);
    return true;
  }
}
```
```ts wrong | forgets old requests but remembers every retry
class RetryBudget implements Budget {
  private reqs: number[] = []; private retries: number[] = [];
  constructor(private ratio: number) {}
  private trim(now: number) { this.reqs = this.reqs.filter((t) => now - t < 10_000); }
  request(now: number): void { this.trim(now); this.reqs.push(now); }
  mayRetry(now: number): boolean { this.trim(now); if (this.retries.length + 1 > this.ratio * this.reqs.length) return false; this.retries.push(now); return true; }
}
```
hint: Keep two lists of times, one for requests and one for retries, and drop everything older than 10 seconds from the front.
hint: Count the retry you are about to allow: `retries + 1 <= requests * ratio`.
why: The budget is invisible on a normal day, when few calls fail, and it is the only thing that matters on a bad one. It holds the extra load at 10% for each layer. Retrying at a single layer is still better: three careful layers add 33%.

## code | shed | Stay useful at three times your capacity
see: load-shedding

The server finishes one request each millisecond, which is 1,000 a second. This evening 3,000 a second arrive, and each caller hangs up after 500 ms. The starter accepts everything, works at full speed, and helps almost nobody.

Write the two decisions.

- `arrive(request)` puts the request into `this.queue`, or rejects it by returning `false`.
- `next(now)` removes and returns the request to work on, or `undefined`. Never return one whose `deadline` has passed.

The simulation asks for these results at 3,000 a second: at least 950 useful answers a second, 99% of checkouts served, more of the feed than of the background refreshes, and no more than 1% of the accepted callers left hanging. On a normal day, at 800 a second, reject nobody.

```ts setup
interface Request { kind: 'checkout' | 'feed' | 'refresh'; deadline: number }
interface Server { arrive(request: Request): boolean; next(now: number): Request | undefined }
const MIX = ['checkout', 'feed', 'feed', 'feed', 'feed', 'refresh', 'refresh', 'refresh', 'refresh', 'refresh'] as const;
function simulate(server: Server, perSecond: number, stall = 0) {       // ten seconds; the server may stall at second 5
  const sent = { checkout: 0, feed: 0, refresh: 0 }; const served = { checkout: 0, feed: 0, refresh: 0 };
  let accepted = 0; let useful = 0; let wasted = 0; let n = 0;
  for (let now = 0; now < 10_000; now += 1) {
    for (; n < ((now + 1) * perSecond) / 1000; n += 1) {
      const kind = MIX[n % 10];
      sent[kind] += 1;
      if (server.arrive({ kind, deadline: now + 500 })) accepted += 1;
    }
    if (now >= 5000 && now < 5000 + stall) continue;
    const request = server.next(now);
    if (!request) continue;
    if (now > request.deadline) wasted += 1; else { useful += 1; served[request.kind] += 1; }
  }
  return { usefulPerSecond: useful / 10, wasted, rejected: n - accepted, accepted, hanging: accepted - useful,
    share: (kind: Request['kind']) => served[kind] / sent[kind] };
}
```

```ts starter
class PhotoServer implements Server {
  queue: Request[] = [];

  arrive(request: Request): boolean {
    this.queue.push(request);
    return true;
  }

  next(now: number): Request | undefined {
    return this.queue.shift();
  }
}
```

```ts tests
const percent = (x: number) => Math.round(x * 1000) / 10;
test('on a normal day nobody is rejected and everybody is served', () => {
  const r = simulate(new PhotoServer(), 800);
  assert.equal(r.rejected, 0, 'rejected at 800 a second');
  assert.ok(r.usefulPerSecond >= 799, `${r.usefulPerSecond} useful answers a second`);
});
test('at 3,000 a second, at least 950 answers a second still reach someone', () => {
  const r = simulate(new PhotoServer(), 3000);
  assert.ok(r.usefulPerSecond >= 950, `${r.usefulPerSecond} useful answers a second, and ${r.wasted} for callers who had gone`);
});
test('checkouts come first: 99% are served', () => {
  const r = simulate(new PhotoServer(), 3000);
  assert.ok(r.share('checkout') >= 0.99, `${percent(r.share('checkout'))}% of checkouts were served`);
});
test('background refreshes are shed before the feed', () => {
  const r = simulate(new PhotoServer(), 3000);
  assert.ok(r.share('feed') > 2 * r.share('refresh'), `served: ${percent(r.share('feed'))}% of feed, ${percent(r.share('refresh'))}% of refresh`);
});
test('whoever is accepted gets an answer: the rest hear "no" at once', () => {
  const r = simulate(new PhotoServer(), 3000);
  assert.ok(r.hanging <= r.accepted * 0.01, `${r.hanging} of ${r.accepted} accepted callers were never answered`);
});
test('after a stall of one second, no work is done for callers who have gone', () => {
  const r = simulate(new PhotoServer(), 3000, 1000);
  assert.equal(r.wasted, 0, 'requests worked on after their deadline');
  assert.ok(r.usefulPerSecond >= 850, `${r.usefulPerSecond} useful answers a second, with one second lost`);
});
```

```ts solution
class PhotoServer implements Server {
  queue: Request[] = [];
  // A request is accepted only while the queue is shorter than the limit for its kind.
  private limits = { checkout: 400, feed: 100, refresh: 50 };

  arrive(request: Request): boolean {
    if (this.queue.length >= this.limits[request.kind]) return false;
    this.queue.push(request);
    return true;
  }

  next(now: number): Request | undefined {
    while (this.queue.length > 0 && this.queue[0].deadline < now) this.queue.shift();
    return this.queue.shift();
  }
}
```

```ts wrong | Limits the queue for everybody alike, so checkouts are rejected with the rest
class PhotoServer implements Server {
  queue: Request[] = [];
  arrive(request: Request): boolean { if (this.queue.length >= 100) return false; this.queue.push(request); return true; }
  next(now: number): Request | undefined {
    while (this.queue.length > 0 && this.queue[0].deadline < now) this.queue.shift();
    return this.queue.shift();
  }
}
```

```ts wrong | Serves checkouts first and accepts everything, so thousands wait for an answer that never comes
class PhotoServer implements Server {
  queue: Request[] = [];
  arrive(request: Request): boolean { this.queue.push(request); return true; }
  next(now: number): Request | undefined {
    this.queue = this.queue.filter((r) => r.deadline >= now);
    for (const kind of ['checkout', 'feed', 'refresh']) {
      const i = this.queue.findIndex((r) => r.kind === kind);
      if (i >= 0) return this.queue.splice(i, 1)[0];
    }
    return undefined;
  }
}
```

hint: With one request each millisecond, a queue of 100 is a wait of 100 ms. Decide how long a wait is acceptable, and refuse beyond it.
hint: Use a limit for each kind. If refreshes are refused at a short queue and checkouts only at a long one, the room between the limits is reserved for checkouts.
hint: In `next`, throw away expired requests in a loop before you take one.
why: The server does the same amount of work as before. What has changed is that each piece of work has somebody waiting for it. A rejection in one millisecond is a better answer than silence for half a second, and it gives the caller time to show the page without that part.
