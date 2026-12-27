---
title: Route, deduplicate and retry a notification
minutes: 35
goal: Decide at send time what a user may receive, choose what to risk when a provider does not answer, and stop calling one that is down.
---
An order shipped, a campaign is queued and the push provider is having a bad minute. You will write three pieces of the service: the router's decision, the sender's choice when it cannot know whether it sent, and the circuit breaker that keeps attempts from being spent on a dead provider.

## code | route | Decide at send time
see: design

Write `decide(item, user, hour)`, called by a router just before sending. `hour` is the hour of the day, 0 to 23, **where the user is**. It returns:

- `'expired'` if `item.expiresAt <= now`;
- `'skip'` if the user does not allow this channel for this category, or has already had today's cap for this category (`sentToday` counts them);
- `'delay'` during quiet hours, unless the priority is `'critical'`. Quiet hours start at `from` and end at `to`, and may cross midnight;
- `'send'` otherwise.

Check in that order. A category with no cap is not limited. `now` is in `item`.

There is no starter code: write it from the rules above. The checks call `decide`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Item = { category: string; channel: string; priority: 'critical' | 'normal' | 'bulk'; expiresAt: number; now: number };
type User = {
  allowed: Record<string, string[]>;      // category -> channels
  quiet: { from: number; to: number };    // hours, such as 22 and 7
  caps: Record<string, number>;           // category -> most a day
  sentToday: Record<string, number>;
};
type Decision = 'send' | 'delay' | 'skip' | 'expired';
```

```ts starter
// There is no starter code. Write decide(item: Item, user: User, hour: number): Decision.
```

```ts tests
const user: User = { allowed: { orders: ['push', 'email'], marketing: ['email'], security: ['sms'] }, quiet: { from: 22, to: 7 }, caps: { marketing: 3 }, sentToday: {} };
const item = (over: Partial<Item> = {}): Item => ({ category: 'orders', channel: 'push', priority: 'normal', expiresAt: 100, now: 0, ...over });
test('an allowed notification in the daytime is sent', () => {
  assert.equal(decide(item(), user, 14), 'send');
});
test('a channel or category the user turned off is skipped', () => {
  assert.equal(decide(item({ category: 'marketing' }), user, 14), 'skip');
  assert.equal(decide(item({ category: 'social' }), user, 14), 'skip', 'a category the user never allowed');
});
test('quiet hours that cross midnight delay it', () => {
  for (const h of [22, 23, 0, 6]) assert.equal(decide(item(), user, h), 'delay', `at ${h}:00`);
  for (const h of [7, 21]) assert.equal(decide(item(), user, h), 'send', `at ${h}:00`);
});
test('quiet hours inside one day work too', () => {
  const siesta = { ...user, quiet: { from: 13, to: 15 } };
  assert.equal(decide(item(), siesta, 14), 'delay');
  assert.equal(decide(item(), siesta, 16), 'send');
});
test('a security code goes through at night', () => {
  assert.equal(decide(item({ category: 'security', channel: 'sms', priority: 'critical' }), user, 3), 'send');
});
test('the daily cap is three, not four', () => {
  const offer = item({ category: 'marketing', channel: 'email', priority: 'bulk' });
  assert.equal(decide(offer, { ...user, sentToday: { marketing: 2 } }, 14), 'send');
  assert.equal(decide(offer, { ...user, sentToday: { marketing: 3 } }, 14), 'skip');
  assert.equal(decide(offer, { ...user, caps: { marketing: 0 } }, 14), 'skip', 'a cap of 0 means none at all, not no cap');
});
test('the cap is checked before the quiet hours, and holds for critical ones too', () => {
  const offer = item({ category: 'marketing', channel: 'email', priority: 'bulk' });
  const full = { ...user, sentToday: { marketing: 3 } };
  assert.equal(decide(offer, full, 23), 'skip', 'holding it until morning only sends it past the cap');
  assert.equal(decide({ ...offer, priority: 'critical' }, full, 23), 'skip', 'critical lifts the quiet hours and nothing else');
});
test('a stale code is dropped, not sent late', () => {
  assert.equal(decide(item({ expiresAt: 100, now: 100 }), user, 14), 'expired');
});
test('before the quiet hours start, a notification is sent', () => {
  assert.equal(decide(item(), { ...user, quiet: { from: 13, to: 15 } }, 9), 'send');
});
```

```ts solution
function decide(item: Item, user: User, hour: number): Decision {
  if (item.expiresAt <= item.now) return 'expired';
  if (!(user.allowed[item.category] ?? []).includes(item.channel)) return 'skip';
  const cap = user.caps[item.category];
  if (cap !== undefined && (user.sentToday[item.category] ?? 0) >= cap) return 'skip';
  const { from, to } = user.quiet;
  const quiet = from <= to ? hour >= from && hour < to : hour >= from || hour < to;
  return quiet && item.priority !== 'critical' ? 'delay' : 'send';
}
```

```ts wrong | Treats quiet hours as if they never cross midnight
function decide(item: Item, user: User, hour: number): Decision {
  if (item.expiresAt <= item.now) return 'expired';
  if (!(user.allowed[item.category] ?? []).includes(item.channel)) return 'skip';
  const cap = user.caps[item.category];
  if (cap !== undefined && (user.sentToday[item.category] ?? 0) >= cap) return 'skip';
  const quiet = hour >= user.quiet.from && hour < user.quiet.to;
  return quiet && item.priority !== 'critical' ? 'delay' : 'send';
}
```

```ts wrong | Takes a cap of zero for no cap
function decide(item: Item, user: User, hour: number): Decision {
  if (item.expiresAt <= item.now) return 'expired';
  if (!(user.allowed[item.category] ?? []).includes(item.channel)) return 'skip';
  const cap = user.caps[item.category];
  if (cap && (user.sentToday[item.category] ?? 0) >= cap) return 'skip';
  const { from, to } = user.quiet;
  const quiet = from <= to ? hour >= from && hour < to : hour >= from || hour < to;
  return quiet && item.priority !== 'critical' ? 'delay' : 'send';
}
```

hint: If `from` is greater than `to`, the quiet time is "at or after `from`, or before `to`".
why: An item can still wait in a channel queue after the router has decided. If the sender runs the same check of the opt-out just before the call, a user who opts out at 9:00 gets nothing that was queued at 8:59.

## code | unsure | Choose what to risk when there is no answer
see: dedup

The provider was called and did not answer within 5 seconds. Write `onTimeout(n)`, returning what the sender does:

- `'drop'` if retrying could show a second copy and a duplicate is worse than a loss (`category` is `'marketing'`);
- `'retry-with-collapse-id'` for a push, any category, since the second copy replaces the first;
- `'retry'` otherwise, when a missing message is worse than a second one. If the provider accepts a request id of its own and ignores repeats (`dedupes: true`), `'retry'` is safe for every category.

For a push, collapsing wins over every other rule.

```ts setup
type Pending = { channel: 'push' | 'email' | 'sms'; category: 'security' | 'orders' | 'marketing'; dedupes: boolean };
type Action = 'retry' | 'retry-with-collapse-id' | 'drop';
```

```ts starter
function onTimeout(n: Pending): Action {
  return 'retry';
}
```

```ts tests
test('a login code by SMS is sent again', () => {
  assert.equal(onTimeout({ channel: 'sms', category: 'security', dedupes: false }), 'retry');
});
test('a marketing email is not', () => {
  assert.equal(onTimeout({ channel: 'email', category: 'marketing', dedupes: false }), 'drop');
});
test('a push is always retried, so that the copies collapse', () => {
  for (const category of ['security', 'orders', 'marketing'] as const) {
    assert.equal(onTimeout({ channel: 'push', category, dedupes: false }), 'retry-with-collapse-id', category);
    assert.equal(onTimeout({ channel: 'push', category, dedupes: true }), 'retry-with-collapse-id', `${category}: for a push, collapsing wins over every other rule`);
  }
});
test('a provider that ignores repeats removes the dilemma', () => {
  assert.equal(onTimeout({ channel: 'email', category: 'marketing', dedupes: true }), 'retry');
});
```

```ts solution
function onTimeout(n: Pending): Action {
  if (n.channel === 'push') return 'retry-with-collapse-id';
  if (n.category === 'marketing' && !n.dedupes) return 'drop';
  return 'retry';
}
```

```ts wrong | Believes the idempotency key already prevents every duplicate, so always retries
function onTimeout(n: Pending): Action {
  return n.channel === 'push' ? 'retry-with-collapse-id' : 'retry';
}
```

```ts wrong | Never retries when unsure, and loses login codes
function onTimeout(n: Pending): Action {
  if (n.channel === 'push') return 'retry-with-collapse-id';
  return n.dedupes ? 'retry' : 'drop';
}
```

hint: Deal with push first, then ask whether a second copy would be worse than none.
why: The key records only that somebody started. After a silent provider, no amount of bookkeeping on your side can tell you whether the message left, so each category states which mistake it prefers.

## code | breaker | Stop calling a provider that is down
see: providers

Write the class `Breaker`, with time passed in as milliseconds.

- `allow(now)` says whether a call may be made. When closed, always. After `threshold` failures **in a row** it opens and refuses.
- While open, it allows one probe call once `probeAfter` ms have passed since it opened or since the last probe.
- `record(ok, now)` reports a result. A success closes the breaker and forgets the failures. A failed probe keeps it open.

```ts starter
class Breaker {
  constructor(private threshold: number, private probeAfter: number) {}

  allow(now: number): boolean {
    return true;
  }

  record(ok: boolean, now: number): void {}
}
```

```ts tests
const fail = (b: Breaker, n: number, at: number) => { for (let i = 0; i < n; i += 1) b.record(false, at); };
test('a few failures mixed with successes leave it closed', () => {
  const b = new Breaker(3, 5000);
  fail(b, 2, 0); b.record(true, 0); fail(b, 2, 0);
  assert.equal(b.allow(1), true);
});
test('three failures in a row open it', () => {
  const b = new Breaker(3, 5000);
  fail(b, 3, 1000);
  assert.equal(b.allow(1001), false);
  assert.equal(b.allow(5999), false);
});
test('one probe every five seconds during a one minute outage', () => {
  const b = new Breaker(3, 5000);
  fail(b, 3, 0);
  let calls = 0;
  for (let now = 10; now < 60000; now += 10) {
    if (b.allow(now)) { calls += 1; b.record(false, now); }
  }
  assert.ok(calls >= 10 && calls <= 12, `${calls} calls to a dead provider`);
});
test('a probe that succeeds closes it', () => {
  const b = new Breaker(3, 5000);
  fail(b, 3, 0);
  assert.equal(b.allow(5000), true);
  assert.equal(b.allow(5001), false, 'only one probe while its answer is unknown');
  b.record(true, 5200);
  assert.equal(b.allow(5201), true);
  assert.equal(b.allow(5202), true);
});
test('a late failure from an older call does not push the probe back', () => {
  const b = new Breaker(3, 5000);
  fail(b, 3, 0);
  b.record(false, 4000);
  assert.equal(b.allow(5000), true, 'five seconds have passed since it opened');
});
```

```ts solution
class Breaker {
  private failures = 0;
  private openSince: number | null = null;
  constructor(private threshold: number, private probeAfter: number) {}

  allow(now: number): boolean {
    if (this.openSince === null) return true;
    if (now - this.openSince < this.probeAfter) return false;
    this.openSince = now;
    return true;
  }

  record(ok: boolean, now: number): void {
    if (ok) {
      this.failures = 0;
      this.openSince = null;
      return;
    }
    this.failures += 1;
    if (this.failures >= this.threshold && this.openSince === null) this.openSince = now;
  }
}
```

```ts wrong | Lets every call through once the wait is over
class Breaker {
  private failures = 0;
  private openSince: number | null = null;
  constructor(private threshold: number, private probeAfter: number) {}
  allow(now: number): boolean { return this.openSince === null || now - this.openSince >= this.probeAfter; }
  record(ok: boolean, now: number): void {
    if (ok) { this.failures = 0; this.openSince = null; return; }
    this.failures += 1;
    if (this.failures >= this.threshold && this.openSince === null) this.openSince = now;
  }
}
```

```ts wrong | Counts all failures ever, not failures in a row
class Breaker {
  private failures = 0;
  private openSince: number | null = null;
  constructor(private threshold: number, private probeAfter: number) {}
  allow(now: number): boolean {
    if (this.openSince === null) return true;
    if (now - this.openSince < this.probeAfter) return false;
    this.openSince = now; return true;
  }
  record(ok: boolean, now: number): void {
    if (ok) { this.openSince = null; return; }
    this.failures += 1;
    if (this.failures >= this.threshold && this.openSince === null) this.openSince = now;
  }
}
```

hint: Remember when the breaker opened. Allowing a probe can move that time forward, so the next probe waits again.
why: In the chapter's run, retrying harder spent the attempts and lost thousands of notifications. A breaker makes a handful of calls and leaves the work in the queue with its attempts unspent.
