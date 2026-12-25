---
title: Ship a change without taking the site down
minutes: 40
goal: Release by percentage, survive two versions reading each other's data, and write the judge that stops a bad canary.
---
The photo app wants a new feed. The code can reach the servers long before users see it, and every step on the way has to be reversible. You build the three guards: a flag, a cache entry that two versions can share, and an automatic verdict.

## code | rollout | A percentage rollout that only adds users
see: flags

Write `evaluate(flag, userId)`:

- a killed flag is off for everyone, staff included
- a user in `flag.allow` is on
- otherwise the user is on when their bucket is below `flag.percent` of the 10,000 buckets. A percentage may be a fraction, such as 0.5

`hash(text)` is given. A user's answer must be stable, raising the percentage must only add users, and two flags must not pick the same users.

```ts setup
type Flag = { key: string; percent: number; allow: Set<string>; killed: boolean };
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 16; h = Math.imul(h, 2246822507);
  h ^= h >>> 13; h = Math.imul(h, 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
```

```ts starter
function evaluate(flag: Flag, userId: string): boolean {
  return flag.allow.has(userId);
}
```

```ts tests
const users = Array.from({ length: 20000 }, (_, i) => `user-${i}`);
const flag = (percent: number, key = 'new-feed', killed = false): Flag => ({ key, percent, allow: new Set(['staff-1']), killed });
const on = (f: Flag) => users.filter((u) => evaluate(f, u));

test('the kill switch beats everything, staff included', () => {
  assert.equal(evaluate(flag(100, 'new-feed', true), 'staff-1'), false);
});
test('staff see the feature at 0% and nobody else does', () => {
  assert.equal(evaluate(flag(0), 'staff-1'), true);
  assert.equal(on(flag(0)).length, 0);
});
test('10% means about one user in ten', () => {
  assert.close(on(flag(10)).length / users.length, 0.1, 0.01);
  assert.equal(on(flag(100)).length, users.length);
  assert.close(on(flag(0.5)).length / users.length, 0.005, 0.002, 'a careful first step of half a percent');
});
test('raising the percentage only adds users', () => {
  const later = new Set(on(flag(50)));
  assert.ok(on(flag(10)).every((u) => later.has(u)), 'someone lost the feature when the rollout grew');
});
test('two flags at 10% share about one user in ten, not all of them', () => {
  const other = new Set(on(flag(10, 'dark-mode')));
  const first = on(flag(10));
  assert.ok(first.filter((u) => other.has(u)).length / first.length < 0.2, 'the same users receive every experiment: what else should go into the hash?');
});
```

```ts solution
function evaluate(flag: Flag, userId: string): boolean {
  if (flag.killed) return false;
  if (flag.allow.has(userId)) return true;
  return hash(`${flag.key}:${userId}`) % 10000 < flag.percent * 100;
}
```

```ts wrong | Hashes the user alone, so every flag picks the same people
function evaluate(flag: Flag, userId: string): boolean {
  if (flag.killed) return false;
  if (flag.allow.has(userId)) return true;
  return hash(userId) % 10000 < flag.percent * 100;
}
```

```ts wrong | Lets staff through before looking at the kill switch
function evaluate(flag: Flag, userId: string): boolean {
  if (flag.allow.has(userId)) return true;
  return !flag.killed && hash(`${flag.key}:${userId}`) % 10000 < flag.percent * 100;
}
```

```ts wrong | Uses 100 buckets, so half a percent becomes a whole one
function evaluate(flag: Flag, userId: string): boolean { return !flag.killed && (flag.allow.has(userId) || hash(`${flag.key}:${userId}`) % 100 < flag.percent); }
```

hint: Check the kill switch first, then the allow list, then the bucket.
hint: Hash the flag key and the user id together, and take the remainder by 10,000.
why: Deploying put the code on the servers. This function is what releases it, and undoing a release is now a setting changed in seconds rather than a deployment.

## code | two-versions | Read what the other version wrote
see: compatibility

The cached like count of a photo used to be a bare number, `7`. The new release wants an object, `{"count": 7, "updatedBy": "v2"}`. During a rolling update both versions share one cache, and a rollback brings the old one back afterwards.

You are writing the **first** of the expand and contract releases. It must read both forms and still write the old one. Write `readLikes(raw)` and `writeLikes(count)`.

```ts setup
// The release that is running now. It cannot be changed: it is already in production.
function oldRead(raw: string): number {
  const value: unknown = JSON.parse(raw);
  if (typeof value !== 'number') throw new Error('cache entry is not a number');
  return value;
}
```

```ts starter
function readLikes(raw: string): number {
  return (JSON.parse(raw) as { count: number }).count;
}

function writeLikes(count: number): string {
  return JSON.stringify({ count, updatedBy: 'v2' });
}
```

```ts tests
test('the new code reads entries written by the old code', () => {
  assert.equal(readLikes('7'), 7);
  assert.equal(readLikes('0'), 0);
});
test('the new code also reads the new form, for the release after this one', () => {
  assert.equal(readLikes('{"count":9,"updatedBy":"v2"}'), 9);
  assert.equal(readLikes('{"count":0,"updatedBy":"v2"}'), 0, 'a new photo has no likes yet');
});
test('the old code, still running, reads what the new code writes', () => {
  assert.equal(oldRead(writeLikes(12)), 12);
});
```

```ts solution
function readLikes(raw: string): number {
  const value = JSON.parse(raw) as number | { count: number };
  return typeof value === 'number' ? value : value.count;
}

function writeLikes(count: number): string {
  return JSON.stringify(count);
}
```

```ts wrong | Reads both forms but already writes the new one
function readLikes(raw: string): number {
  const value = JSON.parse(raw) as number | { count: number };
  return typeof value === 'number' ? value : value.count;
}
function writeLikes(count: number): string {
  return JSON.stringify({ count, updatedBy: 'v2' });
}
```

```ts wrong | Writes the old form but cannot read the new one
function readLikes(raw: string): number {
  return JSON.parse(raw) as number;
}
function writeLikes(count: number): string {
  return JSON.stringify(count);
}
```

```ts wrong | Takes a count of 0 for a missing one
function readLikes(raw: string): number { const v = JSON.parse(raw); return v.count || v; }
function writeLikes(count: number): string { return JSON.stringify(count); }
```

hint: `typeof value === 'number'` tells the two forms apart.
hint: The old code is still reading. What may you write while that is true?
why: Once this release is everywhere, the next one can start writing objects, because every running copy can already read them. One risky change became two dull ones, and each can be rolled back.

## code | judge | Judge the canary
see: canary

Write `judge(baseline, canary, minRequests)`. Return `'wait'` until both groups have at least `minRequests` requests. After that, return `'rollback'` when the canary's error rate is significantly worse than the baseline's, and `'promote'` otherwise.

"Significantly worse" is a one-sided test. With `p` the error rate of both groups pooled, `se = sqrt(p × (1 − p) × (1/n1 + 1/n2))`, and the canary is worse when `(canaryRate − baselineRate) / se > 1.645`. If `se` is 0 there is nothing to tell apart.

```ts setup
type Counts = { requests: number; errors: number };
type Verdict = 'promote' | 'rollback' | 'wait';
```

```ts starter
function judge(baseline: Counts, canary: Counts, minRequests: number): Verdict {
  return 'promote';
}
```

```ts tests
const c = (requests: number, errors: number): Counts => ({ requests, errors });
test('too little traffic means wait, however bad it looks', () => {
  assert.equal(judge(c(2000, 2), c(100, 50), 1268), 'wait');
});
test('five times the error rate is rolled back', () => {
  assert.equal(judge(c(1268, 1), c(1268, 7), 1268), 'rollback');
});
test('the rates are pooled by requests, not averaged', () => {
  assert.equal(judge(c(20000, 20), c(1268, 4), 1268), 'rollback', 'pooled, z is 2.2. The plain average of the two rates gives 1.63 and lets it through');
});
test('one extra error is chance, not a regression', () => {
  assert.equal(judge(c(1268, 1), c(1268, 2), 1268), 'promote');
});
test('a canary that is better than the baseline is promoted', () => {
  assert.equal(judge(c(5000, 40), c(5000, 5), 1268), 'promote');
});
test('two groups without a single error are promoted', () => {
  assert.equal(judge(c(1500, 0), c(1500, 0), 1268), 'promote');
});
test('a baseline that is too small means wait too', () => {
  assert.equal(judge(c(100, 0), c(2000, 40), 1268), 'wait');
});
```

```ts solution
function judge(baseline: Counts, canary: Counts, minRequests: number): Verdict {
  if (baseline.requests < minRequests || canary.requests < minRequests) return 'wait';
  const p = (baseline.errors + canary.errors) / (baseline.requests + canary.requests);
  const se = Math.sqrt(p * (1 - p) * (1 / baseline.requests + 1 / canary.requests));
  if (se === 0) return 'promote';
  const z = (canary.errors / canary.requests - baseline.errors / baseline.requests) / se;
  return z > 1.645 ? 'rollback' : 'promote';
}
```

```ts wrong | Rolls back whenever the canary has any more errors
function judge(baseline: Counts, canary: Counts, minRequests: number): Verdict {
  if (baseline.requests < minRequests || canary.requests < minRequests) return 'wait';
  return canary.errors / canary.requests > baseline.errors / baseline.requests ? 'rollback' : 'promote';
}
```

```ts wrong | Treats any large difference as bad, including an improvement
function judge(baseline: Counts, canary: Counts, minRequests: number): Verdict {
  if (baseline.requests < minRequests || canary.requests < minRequests) return 'wait';
  const p = (baseline.errors + canary.errors) / (baseline.requests + canary.requests);
  const se = Math.sqrt(p * (1 - p) * (1 / baseline.requests + 1 / canary.requests));
  const z = (canary.errors / canary.requests - baseline.errors / baseline.requests) / se;
  return Math.abs(z) > 1.645 ? 'rollback' : 'promote';
}
```

```ts wrong | Averages the two error rates, so a small canary weighs as much as a large baseline
function judge(baseline: Counts, canary: Counts, minRequests: number): Verdict {
  if (baseline.requests < minRequests || canary.requests < minRequests) return 'wait';
  const p = (baseline.errors / baseline.requests + canary.errors / canary.requests) / 2;
  const se = Math.sqrt(p * (1 - p) * (1 / baseline.requests + 1 / canary.requests)); if (!se) return 'promote';
  return (canary.errors / canary.requests - baseline.errors / baseline.requests) / se > 1.645 ? 'rollback' : 'promote';
}
```

hint: Handle the two early exits first: too little traffic, then a standard error of zero.
hint: Keep the sign of the difference. Only "worse" matters.
why: The comparison and the automatic stop are what make a canary worth running. Without them it is a slow rolling update, and with a naive comparison it rolls back good releases until people switch it off.

## number | canary-time | How long must it run
see: canary

To tell an error rate of 0.2% from the usual 0.1%, a canary needs about 11,940 requests. The service receives 20 requests a second and the canary takes 10% of them.

field: Requests per second reaching the canary || 2 || 0 || requests/s
field: Minutes until it has seen enough || 99.5 || 2% || minutes

hint: Divide the requests needed by the canary's rate, then by 60.
why: A small regression on a quiet service takes well over an hour and a half to see. There you lean on tests, synthetic requests and a longer watch, or accept that only large regressions will be caught.
