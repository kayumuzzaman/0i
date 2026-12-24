---
title: Keep the gateway up when the provider is not
minutes: 45
goal: Write a three-state circuit breaker, key an answer cache so it cannot leak and retry without a stampede.
---
Your gateway sends requests to a primary model, with a cheaper one behind it. Today the primary starts answering 503, and at the same time finance notices the bill.

Time is a number you pass in. No provider is called.

## code | breaker | Trip, cool down, probe
see: mental-model

Write `breaker()` with `allow(now)` and `record(ok, now)`, and a `state` of `'closed'`, `'open'` or `'half-open'`. Times are in milliseconds.

- closed: every call is allowed. **3 failures in a row** open it
- open: `allow` is false until 1,000 ms have passed since it opened. Then it becomes half-open and allows the call
- half-open: **2 successes in a row** close it. Any failure opens it again, with a new cooldown

```ts setup
interface Breaker { state: 'closed' | 'open' | 'half-open'; allow(now: number): boolean; record(ok: boolean, now: number): void }
```

```ts starter
function breaker(): Breaker {
  return {
    state: 'closed',
    allow: () => true,
    record: () => {},
  };
}
```

```ts tests
const fail = (b: Breaker, now: number, n = 1) => { for (let i = 0; i < n; i++) b.record(false, now); };
test('three failures in a row open it', () => {
  const b = breaker();
  fail(b, 0, 3);
  assert.equal(b.state, 'open');
  assert.equal(b.allow(999), false);
});
test('a success in between resets the count', () => {
  const b = breaker();
  fail(b, 0, 2);
  b.record(true, 0);
  fail(b, 0, 2);
  assert.equal(b.state, 'closed');
});
test('after the cooldown it probes, and two successes close it', () => {
  const b = breaker();
  fail(b, 0, 3);
  assert.equal(b.allow(1000), true);
  assert.equal(b.state, 'half-open');
  b.record(true, 1000);
  assert.equal(b.state, 'half-open');
  b.record(true, 1001);
  assert.equal(b.state, 'closed');
});
test('one failed probe opens it for a full new cooldown', () => {
  const b = breaker();
  fail(b, 0, 3);
  b.allow(1000);
  fail(b, 1200);
  assert.equal(b.state, 'open');
  assert.equal(b.allow(2100), false);
  assert.equal(b.allow(2200), true);
});
test('a closed breaker that recovered needs three new failures', () => {
  const b = breaker();
  fail(b, 0, 3);
  b.allow(1000);
  b.record(true, 1000);
  b.record(true, 1000);
  fail(b, 1100, 2);
  assert.equal(b.state, 'closed');
});
test('each probe round needs two new successes', () => {
  const b = breaker();
  fail(b, 0, 3);
  b.allow(1000);
  b.record(true, 1000);
  fail(b, 1001);
  b.allow(2001);
  b.record(true, 2001);
  assert.equal(b.state, 'half-open');
});
```

```ts solution
function breaker(): Breaker {
  let failures = 0;
  let successes = 0;
  let openedAt = 0;
  return {
    state: 'closed',
    allow(now) {
      if (this.state === 'open' && now - openedAt >= 1000) {
        this.state = 'half-open';
        successes = 0;
      }
      return this.state !== 'open';
    },
    record(ok, now) {
      if (ok) {
        failures = 0;
        if (this.state === 'half-open' && ++successes >= 2) this.state = 'closed';
        return;
      }
      failures++;
      if (this.state === 'half-open' || failures >= 3) {
        this.state = 'open';
        openedAt = now;
      }
    },
  };
}
```

```ts wrong | Treats a failed probe like any other failure, so it takes three to reopen
function breaker(): Breaker {
  let failures = 0;
  let successes = 0;
  let openedAt = 0;
  return {
    state: 'closed',
    allow(now) {
      if (this.state === 'open' && now - openedAt >= 1000) {
        this.state = 'half-open';
        successes = 0;
        failures = 0;
      }
      return this.state !== 'open';
    },
    record(ok, now) {
      if (ok) {
        failures = 0;
        if (this.state === 'half-open' && ++successes >= 2) this.state = 'closed';
        return;
      }
      if (++failures >= 3) {
        this.state = 'open';
        openedAt = now;
      }
    },
  };
}
```
```ts wrong | Carries probe successes over to the next half-open round
function breaker(): Breaker {
  let fails = 0, oks = 0, openedAt = 0;
  return {
    state: 'closed',
    allow(now) {
      if (this.state === 'open') { if (now - openedAt < 1000) return false; this.state = 'half-open'; }
      return true;
    },
    record(ok, now) {
      if (this.state === 'closed') { fails = ok ? 0 : fails + 1; if (fails >= 3) { this.state = 'open'; openedAt = now; } }
      else if (this.state === 'half-open') {
        if (!ok) { this.state = 'open'; openedAt = now; }
        else if (++oks >= 2) { this.state = 'closed'; fails = 0; }
      }
    },
  };
}
```

hint: Keep a failure count, a probe success count and the time it opened.
why: While it is open, users get the fallback at once instead of waiting for the primary to time out, and the primary gets room to recover.

## code | key | A cache key that cannot leak
see: mental-model

Write `cacheKey(req)` for the answer cache. Two requests must share a key only if they have the same question (ignoring case and spaces at both ends), the same tenant and the same **set** of access groups.

```ts setup
interface Req { query: string; tenant: string; groups: string[] }
const base: Req = { query: 'Summarise the Q4 bonus plan', tenant: 'kestrel', groups: ['hr', 'staff'] };
```

```ts starter
function cacheKey(req: Req): string {
  return req.query.trim().toLowerCase();
}
```

```ts tests
test('the same request written differently shares a key', () => {
  assert.equal(cacheKey(base), cacheKey({ ...base, query: '  summarise the q4 BONUS plan ', groups: ['staff', 'hr'] }));
});
test('a user with fewer rights gets a different key', () => {
  assert.notEqual(cacheKey(base), cacheKey({ ...base, groups: ['staff'] }));
});
test('another tenant gets a different key', () => {
  assert.notEqual(cacheKey(base), cacheKey({ ...base, tenant: 'acme' }));
});
test('a different quarter is a different question', () => {
  assert.notEqual(cacheKey(base), cacheKey({ ...base, query: 'Summarise the Q3 bonus plan' }));
});
test('field boundaries cannot be forged', () => {
  assert.notEqual(cacheKey({ ...base, groups: ['a', 'b'] }), cacheKey({ ...base, groups: ['a,b'] }));
});
```

```ts solution
function cacheKey(req: Req): string {
  return JSON.stringify([req.tenant, [...req.groups].sort(), req.query.trim().toLowerCase()]);
}
```

```ts wrong | Adds the tenant but forgets the access groups
function cacheKey(req: Req): string {
  return JSON.stringify([req.tenant, req.query.trim().toLowerCase()]);
}
```

```ts wrong | Glues the parts together with a separator that can appear inside them
function cacheKey(req: Req): string {
  return `${req.tenant}|${[...req.groups].sort().join(',')}|${req.query.trim().toLowerCase()}`;
}
```

hint: `JSON.stringify` of an array keeps the parts apart. Sort a copy of the groups.
why: A cache hit skips retrieval, and with it every permission check. The key is the permission check.

## code | jitter | Retry without a stampede
see: failure-modes

A hundred callers get a 429 at the same moment. Write `delay(attempt, random)` for **full jitter**: a wait chosen evenly between 0 and the exponential ceiling. The ceiling is 100 ms for attempt 0, doubles each attempt and never exceeds 5,000 ms. `random` returns a number from 0 up to 1.

```ts starter
function delay(attempt: number, random: () => number): number {
  return 100 * 2 ** attempt;
}
```

```ts tests
test('the ceiling doubles', () => {
  assert.equal(delay(0, () => 0.5), 50);
  assert.equal(delay(3, () => 0.5), 400);
});
test('the ceiling stops at five seconds', () => {
  assert.equal(delay(20, () => 0.5), 2500);
});
test('callers spread over the whole range', () => {
  const random = seeded(7);
  const waits = Array.from({ length: 100 }, () => delay(4, random));
  assert.ok(Math.min(...waits) < 400 && Math.max(...waits) > 1200, 'they still arrive together');
  assert.ok(waits.every((w) => w >= 0 && w <= 1600));
});
```

```ts solution
function delay(attempt: number, random: () => number): number {
  return random() * Math.min(5000, 100 * 2 ** attempt);
}
```

```ts wrong | Adds a little noise on top, so everyone still retries in one clump
function delay(attempt: number, random: () => number): number {
  return Math.min(5000, 100 * 2 ** attempt) + random() * 100;
}
```

hint: Work out the ceiling first, then multiply it by `random()`.
why: Without jitter the hundred callers return together and cause the next 429. If the response carries a Retry-After header, wait at least that long.
