---
title: Guard the front door of A'xoShop
minutes: 40
goal: Close the holes in a gateway, build an account page that does not wait for its slowest part, limit callers fairly, and choose between a call and an event.
---
The shop is now several services behind one gateway. Four pieces of the second module are yours to get right.

## code | gateway | Close the holes in the gateway
see: step-05-gateway

`gateway(req)` returns the status code. It has two planted bugs: a stranger can reach a customer's order, and a path that merely starts like a route is accepted.

Fix it. A route matches whole path segments only, and a query string is not part of the path. Under `/orders`, a customer may `POST /orders`, or `GET` an order they own, and nothing else. A request with no valid token gets 401, an unknown path 404, a forbidden one 403, the rest 200.

```ts setup
interface Req { method: 'GET' | 'POST'; path: string; token?: string }
const OWNERS: Record<string, string> = { 'o-1001': 'c01', 'o-1002': 'c02' };
const ROUTES = ['/orders', '/products', '/recommendations'];
const userOf = (token?: string) => (token === 'tok-c01' ? 'c01' : token === 'tok-c02' ? 'c02' : null);
```

```ts starter
function gateway(req: Req): number {
  const user = userOf(req.token);
  if (req.path.startsWith('/recommendations')) return 200;
  if (!user) return 401;
  const route = ROUTES.find((r) => req.path.startsWith(r));
  if (!route) return 404;
  const owner = OWNERS[req.path.split('/')[2]];
  if (owner && owner !== user) return 403;
  return 200;
}
```

```ts tests
const get = (path: string, token: string | null = 'tok-c01') => gateway({ method: 'GET', path, token: token ?? undefined });
test('no route is open to a caller without a token', () => {
  for (const path of ['/recommendations', '/products', '/orders/o-1001']) assert.equal(get(path, null), 401, path);
});
test('a route matches whole segments only', () => {
  assert.equal(get('/productsale'), 404);
  assert.equal(get('/ordersall'), 404);
  assert.equal(get('/products/p07?size=42'), 200);
  assert.equal(get('/products?page=2'), 200);
});
test('a customer reads their own order and no other', () => {
  assert.equal(get('/orders/o-1001'), 200);
  assert.equal(get('/orders/o-1001?full=1'), 200);
  assert.equal(get('/orders/o-1002'), 403);
  assert.equal(get('/orders/o-1002?full=1'), 403, 'a query string must not hide whose order it is');
});
test('anything under /orders that names no owned order is refused', () => {
  for (const path of ['/orders', '/orders/', '/orders/o-9999']) assert.equal(get(path), 403, path);
  assert.equal(gateway({ method: 'POST', path: '/orders', token: 'tok-c01' }), 200, 'placing an order is allowed');
});
test('an order that exists can only be read, not posted to', () => {
  assert.equal(gateway({ method: 'POST', path: '/orders/o-1001', token: 'tok-c01' }), 403);
  assert.equal(gateway({ method: 'POST', path: '/orders/o-1002', token: 'tok-c01' }), 403);
});
```

```ts solution
function gateway(req: Req): number {
  const user = userOf(req.token);
  if (!user) return 401;
  const path = req.path.split('?')[0];
  const route = ROUTES.find((r) => path === r || path.startsWith(`${r}/`));
  if (!route) return 404;
  if (route === '/orders') {
    if (req.method === 'POST' && path === '/orders') return 200;
    return req.method === 'GET' && OWNERS[path.slice('/orders/'.length)] === user ? 200 : 403;
  }
  return 200;
}
```

```ts wrong | Refuses only orders that have another owner, so unknown paths pass
function gateway(req: Req): number {
  const user = userOf(req.token);
  if (!user) return 401;
  const path = req.path.split('?')[0];
  if (!ROUTES.some((r) => path === r || path.startsWith(`${r}/`))) return 404;
  const owner = OWNERS[path.split('/')[2]];
  return owner && owner !== user ? 403 : 200;
}
```

hint: Strip the query string before you compare anything.
hint: For orders, ask "is this allowed?" and refuse everything else, instead of asking "is this forbidden?".
why: A rule that lists what is allowed fails closed: a path nobody thought about is refused. A rule that lists what is forbidden lets it through.

## code | page | Answer before the slowest service does
see: step-06-aggregation-bff

The account page needs orders, the saved card and recommendations. Write `accountPage(sim, limitMs)`: ask all three at once, and give each `limitMs`. A call that is late or fails becomes `null`, and the page goes out without it.

`sim.call(name)` returns a promise that resolves or rejects after that service's latency. `sim.sleep(ms)` resolves after `ms`. Time here is simulated.

```ts setup
type Name = 'orders' | 'card' | 'picks';
interface Page { orders: string | null; card: string | null; picks: string | null }
class Sim {
  now = 0;
  private queue: { at: number; fire: () => void }[] = [];
  constructor(public latency: Record<Name, number> = { orders: 120, card: 80, picks: 1800 }, private down: Name[] = []) {}
  sleep(ms: number): Promise<void> {
    return new Promise((resolve) => this.queue.push({ at: this.now + ms, fire: resolve }));
  }
  async call(name: Name): Promise<string> {
    await this.sleep(this.latency[name]);
    if (this.down.includes(name)) throw new Error(`${name} 503`);
    return `${name} data`;
  }
  /** Moves the clock until the promise settles. */
  async run<T>(work: Promise<T>): Promise<T> {
    let settled = false;
    work.then(() => (settled = true), () => (settled = true));
    for (;;) {
      for (let i = 0; i < 50; i += 1) await null;
      if (settled || this.queue.length === 0) return work;
      this.queue.sort((a, b) => a.at - b.at);
      const next = this.queue.shift()!;
      this.now = next.at;
      next.fire();
    }
  }
}
```

```ts starter
async function accountPage(sim: Sim, limitMs: number): Promise<Page> {
  const orders = await sim.call('orders');
  const card = await sim.call('card');
  const picks = await sim.call('picks');
  return { orders, card, picks };
}
```

```ts tests
test('a slow service is left out and the page goes at the limit', async () => {
  const sim = new Sim();
  const page = await sim.run(accountPage(sim, 300));
  assert.deepEqual(page, { orders: 'orders data', card: 'card data', picks: null });
  assert.ok(sim.now <= 300, `the page was ready after ${sim.now} ms`);
});
test('when all three are quick, the page does not wait for the limit', async () => {
  const sim = new Sim({ orders: 120, card: 80, picks: 90 });
  const page = await sim.run(accountPage(sim, 300));
  assert.equal(page.picks, 'picks data');
  assert.equal(sim.now, 120, 'the calls should run together and finish with the slowest');
});
test('a failing service costs only its own part', async () => {
  const sim = new Sim({ orders: 120, card: 80, picks: 90 }, ['card']);
  const page = await sim.run(accountPage(sim, 300));
  assert.deepEqual(page, { orders: 'orders data', card: null, picks: 'picks data' });
});
```

```ts solution
async function accountPage(sim: Sim, limitMs: number): Promise<Page> {
  const piece = (name: Name): Promise<string | null> =>
    Promise.race([sim.call(name).catch(() => null), sim.sleep(limitMs).then(() => null)]);
  const [orders, card, picks] = await Promise.all([piece('orders'), piece('card'), piece('picks')]);
  return { orders, card, picks };
}
```

```ts wrong | Calls in parallel but sets no limit
async function accountPage(sim: Sim, limitMs: number): Promise<Page> {
  const [orders, card, picks] = await Promise.all([sim.call('orders'), sim.call('card'), sim.call('picks')].map((p) => p.catch(() => null)));
  return { orders, card, picks };
}
```

```ts wrong | Sets a limit but asks one service after another
async function accountPage(sim: Sim, limitMs: number): Promise<Page> {
  const piece = (name: Name): Promise<string | null> =>
    Promise.race([sim.call(name).catch(() => null), sim.sleep(limitMs).then(() => null)]);
  return { orders: await piece('orders'), card: await piece('card'), picks: await piece('picks') };
}
```

hint: `Promise.race` takes whichever settles first: the call, or a `sim.sleep(limitMs)` that gives `null`.
hint: Start all three before awaiting any of them, then use `Promise.all`.
why: The page now takes as long as its slowest part that made it, never longer than the limit. The screen has to hide a shelf that is missing, not show it as empty.

## code | limiter | Limit each caller, and charge search more
see: step-07-rate-limiting

Write `Limiter`. Every caller has their own token bucket that holds `capacity` tokens, starts full and refills at `perMinute`. `take(caller, nowMs, cost)` spends `cost` tokens and returns `0`, or spends nothing and returns the `Retry-After` value: the whole seconds, rounded up, until `cost` tokens will be there.

```ts starter
class Limiter {
  constructor(private capacity: number, private perMinute: number) {}

  take(caller: string, nowMs: number, cost = 1): number {
    return 0;
  }
}
```

```ts tests
const many = (l: Limiter, n: number, at: number, who = 'a') => Array.from({ length: n }, () => l.take(who, at)).filter((r) => r === 0).length;
test('a burst of 20 passes and the next is told to wait', () => {
  const l = new Limiter(20, 100);
  assert.equal(many(l, 20, 0), 20);
  assert.equal(l.take('a', 0), 1);
});
test('one caller does not spend another’s tokens', () => {
  const l = new Limiter(20, 100);
  many(l, 30, 0);
  assert.equal(many(l, 20, 0, 'b'), 20);
});
test('no minute boundary gives a second allowance', () => {
  const l = new Limiter(20, 100);
  assert.equal(many(l, 100, 59_000) + many(l, 100, 61_000), 23);
});
test('the bucket never holds more than its capacity', () => {
  const l = new Limiter(20, 100);
  many(l, 20, 0);
  assert.equal(many(l, 100, 3_600_000), 20);
});
test('an expensive request spends more, and a refusal spends nothing', () => {
  const l = new Limiter(10, 60);
  assert.equal(l.take('a', 0, 8), 0);
  assert.equal(l.take('a', 0, 5), 3, '3 tokens are missing at 1 a second');
  assert.equal(l.take('a', 0, 2), 0, 'the refused request must not have used tokens');
});
```

```ts solution
class Limiter {
  private buckets = new Map<string, { tokens: number; last: number }>();
  constructor(private capacity: number, private perMinute: number) {}

  take(caller: string, nowMs: number, cost = 1): number {
    const b = this.buckets.get(caller) ?? { tokens: this.capacity, last: nowMs };
    b.tokens = Math.min(this.capacity, b.tokens + ((nowMs - b.last) * this.perMinute) / 60_000);
    b.last = nowMs;
    this.buckets.set(caller, b);
    if (b.tokens >= cost) {
      b.tokens -= cost;
      return 0;
    }
    return Math.ceil(((cost - b.tokens) * 60) / this.perMinute);
  }
}
```

```ts wrong | Keeps one bucket for everybody
class Limiter {
  private tokens: number;
  private last = 0;
  constructor(private capacity: number, private perMinute: number) { this.tokens = capacity; }
  take(caller: string, nowMs: number, cost = 1): number {
    this.tokens = Math.min(this.capacity, this.tokens + ((nowMs - this.last) * this.perMinute) / 60_000);
    this.last = nowMs;
    if (this.tokens >= cost) { this.tokens -= cost; return 0; }
    return Math.ceil(((cost - this.tokens) * 60) / this.perMinute);
  }
}
```

```ts wrong | Lets the refill pile up past the capacity
class Limiter {
  private buckets = new Map<string, { tokens: number; last: number }>();
  constructor(private capacity: number, private perMinute: number) {}
  take(caller: string, nowMs: number, cost = 1): number {
    const b = this.buckets.get(caller) ?? { tokens: this.capacity, last: nowMs };
    b.tokens += ((nowMs - b.last) * this.perMinute) / 60_000;
    b.last = nowMs;
    this.buckets.set(caller, b);
    if (b.tokens >= cost) { b.tokens -= cost; return 0; }
    return Math.ceil(((cost - b.tokens) * 60) / this.perMinute);
  }
}
```

hint: Store the tokens and the time of the last request for each caller. Add the refill first, then decide.
hint: `perMinute / 60000` tokens arrive every millisecond.
why: The burst is the capacity and the lasting rate is the refill. With several gateway copies this map would have to live in one shared store, or each copy would hand out the allowance again.

## sort | call-or-event | A call or an event
see: step-10-call-or-event

The shop is adding features. Decide how the order service should reach each one.

item: A fraud score that decides whether the order may be accepted at all || Call || The checkout cannot go on without the answer.
item: Checking that a discount code is still valid before showing the total || Call || The total depends on it.
item: A sales dashboard that counts orders || Event || It can lag, and its failure must not fail an order.
item: A text message telling the customer the order was received || Event || A side effect that can wait, sent by someone else.
item: Telling analytics, loyalty and the warehouse planner that an order exists || Event || Several services react to one fact, and more will.
item: Reading the current price of the shoe being bought || Call || The order stores the price, so it needs it now.

hint: Ask first whether the caller needs the answer to continue.
why: A call ties the order to the other service's health. An event frees it, at the price of work that happens later and may be delivered twice.
