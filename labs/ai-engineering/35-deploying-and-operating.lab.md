---
title: Roll out a new model without betting every user on it
minutes: 45
goal: Put policy checks before routing, keep each user on one version and roll a bad canary back.
---
Version `v1.1.0-rc` of the assistant is ready. You will give it to a slice of users, and take it away again if it misbehaves. Tenant Acme's data may not leave the EU.

Releases are plain objects and calls are scripted. Nothing is deployed.

## code | bucket | One user, one version
see: check-yourself

Write `inCanary(userId, percent)`. It must give the same answer every time for the same user, give about `percent` in 100 users `true`, and **keep** everyone already in the canary when the percentage grows. Use `hash(userId)`, which returns an unsigned integer.

```ts setup
function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}
const users = Array.from({ length: 2000 }, (_, i) => `user-${i}`);
```

```ts starter
function inCanary(userId: string, percent: number): boolean {
  return Math.random() * 100 < percent;
}
```

```ts tests
test('a user gets the same answer on every turn', () => {
  for (const u of users.slice(0, 200)) assert.equal(inCanary(u, 50), inCanary(u, 50), u + ' flipped');
});
test('about 10% of users are in a 10% canary', () => {
  const n = users.filter((u) => inCanary(u, 10)).length;
  assert.ok(n > 140 && n < 260, `${n} of 2000`);
});
test('raising 10% to 25% removes nobody', () => {
  assert.ok(users.filter((u) => inCanary(u, 10)).every((u) => inCanary(u, 25)));
});
test('0% means nobody and 100% means everybody', () => {
  assert.ok(users.every((u) => !inCanary(u, 0) && inCanary(u, 100)));
});
```

```ts solution
function inCanary(userId: string, percent: number): boolean {
  return hash(userId) % 100 < percent;
}
```

```ts wrong | Uses the percentage as the number of buckets, so growing the canary reshuffles people
function inCanary(userId: string, percent: number): boolean {
  if (percent <= 0) return false;
  return hash(userId) % Math.round(100 / percent) === 0;
}
```

hint: Give each user a fixed bucket from 0 to 99 and compare it with the percentage.
why: A user whose answers change style between turn one and turn two files a bug you cannot reproduce.

## code | route | Policy first, then the canary
see: check-yourself

Write `route(req, rolledBack)`. Releases are tried as follows: users in the canary (`req.bucket < 10`) prefer `candidate`, everyone else and everyone after a rollback gets `baseline`. A release may only be used if its region is allowed by the tenant and, when the tenant needs zero data retention, it offers it. If the preferred release is not allowed, use the baseline if **that** is allowed. Otherwise return `'rejected'`.

```ts setup
interface Release { version: string; region: string; zdr: boolean }
interface Req { bucket: number; regions: string[]; needsZdr: boolean; baseline: Release; candidate: Release }
const eu: Release = { version: 'v1.0.0', region: 'eu', zdr: true };
const us: Release = { version: 'v1.1.0-rc', region: 'us', zdr: true };
const euRc: Release = { version: 'v1.1.0-rc', region: 'eu', zdr: false };
const acme = (bucket: number, candidate: Release, needsZdr = true): Req => ({ bucket, regions: ['eu'], needsZdr, baseline: eu, candidate });
```

```ts starter
function route(req: Req, rolledBack: boolean): string {
  return req.bucket < 10 ? req.candidate.version : req.baseline.version;
}
```

```ts tests
test('a canary user gets the candidate when policy allows it', () => {
  assert.equal(route(acme(3, euRc, false), false), 'v1.1.0-rc');
});
test('data never leaves the region, whatever the bucket says', () => {
  assert.equal(route(acme(3, us), false), 'v1.0.0');
});
test('zero data retention is checked too', () => {
  assert.equal(route(acme(3, euRc), false), 'v1.0.0');
});
test('after a rollback nobody reaches the candidate', () => {
  assert.equal(route(acme(3, euRc, false), true), 'v1.0.0');
});
test('when no release is allowed, reject', () => {
  const r = { ...acme(50, us), regions: ['ap'] };
  assert.equal(route(r, false), 'rejected');
});
test('a blocked baseline does not send other users to the candidate', () => {
  const req: Req = { bucket: 50, regions: ['eu'], needsZdr: false, baseline: us, candidate: euRc };
  assert.equal(route(req, false), 'rejected');
  assert.equal(route({ ...req, bucket: 3 }, true), 'rejected');
});
```

```ts solution
function route(req: Req, rolledBack: boolean): string {
  const allowed = (r: Release) => req.regions.includes(r.region) && (!req.needsZdr || r.zdr);
  const canary = !rolledBack && req.bucket < 10 && allowed(req.candidate);
  const chosen = canary ? req.candidate : req.baseline;
  return allowed(chosen) ? chosen.version : 'rejected';
}
```

```ts wrong | Checks the region but takes zero data retention for granted
function route(req: Req, rolledBack: boolean): string {
  const allowed = (r: Release) => req.regions.includes(r.region);
  const chosen = !rolledBack && req.bucket < 10 && allowed(req.candidate) ? req.candidate : req.baseline;
  return allowed(chosen) ? chosen.version : 'rejected';
}
```
```ts wrong | Falls back to the candidate when the baseline is blocked
function route(req: Req, rolledBack: boolean): string {
  const ok = (r: Release) => req.regions.includes(r.region) && (!req.needsZdr || r.zdr);
  const pref = !rolledBack && req.bucket < 10 ? req.candidate : req.baseline;
  if (ok(pref)) return pref.version;
  return ok(req.baseline) ? req.baseline.version : ok(req.candidate) ? req.candidate.version : 'rejected';
}
```

hint: Write one `allowed(release)` function and apply it to whatever you are about to return.
why: A residency rule is a legal limit, so no traffic weight may override it, and the check belongs before the model call.

## code | rollback | Abort on evidence, not on one unlucky call
see: failure-modes

Write `rolledBackAfter(results)`. `results` are the candidate's calls in order: `'ok'`, `'error'` (the call failed) or `'invalid'` (HTTP 200, but the output fails its schema). Return the number of the call (from 1) that triggers a rollback, or `0` if none does. Trigger when at least **5** calls have been seen and **more than 20%** of all calls so far were bad.

```ts starter
function rolledBackAfter(results: ('ok' | 'error' | 'invalid')[]): number {
  return results.indexOf('error') + 1;
}
```

```ts tests
const run = (s: string) => rolledBackAfter([...s].map((c) => (c === 'e' ? 'error' : c === 'i' ? 'invalid' : 'ok')));
test('one early failure is not enough evidence', () => {
  assert.equal(run('eoooooooo'), 0);
});
test('two bad calls in the first five trigger at call five', () => {
  assert.equal(run('eeooooo'), 5);
});
test('a model that returns broken JSON with 200 OK is rolled back', () => {
  assert.equal(run('oooooioi'), 8);
});
test('exactly 20% does not trigger', () => {
  assert.equal(run('ooooeooooe'), 0);
});
```

```ts solution
function rolledBackAfter(results: ('ok' | 'error' | 'invalid')[]): number {
  let bad = 0;
  for (let i = 0; i < results.length; i++) {
    if (results[i] !== 'ok') bad++;
    if (i + 1 >= 5 && bad / (i + 1) > 0.2) return i + 1;
  }
  return 0;
}
```

```ts wrong | Counts transport errors only
function rolledBackAfter(results: ('ok' | 'error' | 'invalid')[]): number {
  let bad = 0;
  for (let i = 0; i < results.length; i++) {
    if (results[i] === 'error') bad++;
    if (i + 1 >= 5 && bad / (i + 1) > 0.2) return i + 1;
  }
  return 0;
}
```

hint: Keep a running count of everything that is not `'ok'`.
why: Silent semantic faults answer 200. A rollback that only reads status codes leaves them running.

## number | burn | Page, ticket or sleep?
see: monitoring

Kestrel's SLO is that 99% of answers are good over 30 days, so 1% may be bad. A bad answer is an error **or** an HTTP 200 answer that fails the online checks. A new release started refusing billing questions an hour ago.

In the last hour the service gave 12,000 answers and 1,800 were bad. In the last 5 minutes it gave 1,000 answers and 150 were bad. The page rule is: the 1-hour **and** the 5-minute burn rates are both above 14.4.

field: Burn rate over the last hour || 15 || 0.05
field: Burn rate over the last 5 minutes || 15 || 0.05
field: Days until the 30-day budget is gone if this rate holds || 2 || 0.05 || days
field: Burn rate if only the 24 HTTP errors in that hour were counted || 0.2 || 0.005
hint: Burn rate is the bad share divided by the budget: 1,800 / 12,000 is 15%, and 15% / 1% is 15. At a burn rate of 1 the budget lasts exactly 30 days.
why: Both windows are over 14.4, so this pages. A dashboard of status codes shows a burn rate of 0.2 for the same hour and stays green while the budget empties in two days.
