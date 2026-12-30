---
title: Build the gateway's side of the limiter
minutes: 40
goal: Keep a key's limits on one shard, check two limits in one atomic script, probe a dead store without stalling requests, and see what one hot key does to a shard.
---
Ana's plan allows 100 requests a second and 3,000 a minute, checked by 50 gateways against a sharded counter store. You will write the three small pieces that make that work, then size the case that sharding cannot fix.

## code | hash-tag | Keep one key's counters on one shard
see: data

Ana's two counters are named `{key_ana}:per-second` and `{key_ana}:per-minute:29340127`. One script can read both only if they are on the same shard. Write `hashedPart(key)`, the part of a key name that a Redis Cluster hashes to pick the shard:

- If there is a `{`, and a `}` somewhere after that first `{`, with **at least one character** between them, hash only what is between the first `{` and the first `}` after it.
- Otherwise hash the whole name.

```ts starter
function hashedPart(key: string): string {
  return key;
}
```

```ts tests
test('both of Ana’s counters hash the same text', () => {
  assert.equal(hashedPart('{key_ana}:per-second'), 'key_ana');
  assert.equal(hashedPart('{key_ana}:per-minute:29340127'), 'key_ana');
});
test('a name without braces is hashed whole', () => {
  assert.equal(hashedPart('rules:plan-pro'), 'rules:plan-pro');
  assert.equal(hashedPart('a{b'), 'a{b');
  assert.equal(hashedPart('a}b{c'), 'a}b{c');
});
test('empty braces do not count, or every such key would share one shard', () => {
  assert.equal(hashedPart('{}:per-second'), '{}:per-second');
});
test('only the first pair counts', () => {
  assert.equal(hashedPart('{a}:{b}'), 'a');
  assert.equal(hashedPart('x{{a}}'), '{a');
});
test('a closing brace alone means nothing', () => {
  assert.equal(hashedPart('a}b'), 'a}b');
});
```

```ts solution
function hashedPart(key: string): string {
  const open = key.indexOf('{');
  if (open < 0) return key;
  const close = key.indexOf('}', open + 1);
  return close > open + 1 ? key.slice(open + 1, close) : key;
}
```

```ts wrong | Takes everything up to the last closing brace
function hashedPart(key: string): string {
  const open = key.indexOf('{');
  const close = key.lastIndexOf('}');
  return open >= 0 && close > open + 1 ? key.slice(open + 1, close) : key;
}
```

hint: `indexOf` takes a second argument: where to start looking.
why: The hash tag is what lets one script see both limits at once. Put something shared by everyone inside the braces, though, and every counter lands on one shard.

## code | both-limits | Check two limits in one script
see: counters

The script runs inside the store, so nothing else happens between its read and its write. Write its body, `decide(counts, limits, cost)`. `counts[i]` is what has been used of `limits[i]` in the current window. A request costs `cost` units (an export costs 10).

- Allow the request only if **every** limit has room for the whole cost.
- If it is allowed, charge every limit. If it is refused, charge **none**.
- `remaining` is the smallest room left over all limits, after any charge.

Return new counts. Do not change the array you were given.

```ts setup
type Result = { allowed: boolean; counts: number[]; remaining: number };
```

```ts starter
function decide(counts: number[], limits: number[], cost: number): Result {
  const next = [...counts];
  for (let i = 0; i < limits.length; i += 1) {
    if (next[i] + cost > limits[i]) return { allowed: false, counts: next, remaining: 0 };
    next[i] += cost;
  }
  return { allowed: true, counts: next, remaining: limits[0] - next[0] };
}
```

```ts tests
const limits = [100, 3000];
test('a request with room is charged to both limits', () => {
  assert.deepEqual(decide([0, 0], limits, 1), { allowed: true, counts: [1, 1], remaining: 99 });
});
test('a refusal by the second limit charges neither', () => {
  const r = decide([5, 3000], limits, 1);
  assert.equal(r.allowed, false);
  assert.deepEqual(r.counts, [5, 3000], 'a request that is refused must not use up the other limit');
});
test('remaining is the tightest limit, not the first', () => {
  assert.equal(decide([10, 2990], limits, 1).remaining, 9);
});
test('the whole cost must fit, and exactly fitting is fine', () => {
  assert.equal(decide([95, 0], limits, 10).allowed, false);
  assert.equal(decide([95, 0], limits, 10).remaining, 5, 'say what is really left after a refusal');
  assert.equal(decide([90, 0], limits, 10).allowed, true);
});
test('the input is left alone', () => {
  const counts = [1, 1];
  decide(counts, limits, 1);
  assert.deepEqual(counts, [1, 1]);
});
```

```ts solution
function decide(counts: number[], limits: number[], cost: number): Result {
  const allowed = limits.every((limit, i) => counts[i] + cost <= limit);
  const next = counts.map((n) => (allowed ? n + cost : n));
  const remaining = Math.min(...limits.map((limit, i) => limit - next[i]));
  return { allowed, counts: next, remaining };
}
```

```ts wrong | Charges each limit as it goes, so a refusal still uses up the earlier ones
function decide(counts: number[], limits: number[], cost: number): Result {
  const next = [...counts];
  let allowed = true;
  for (let i = 0; i < limits.length; i += 1) {
    if (next[i] + cost > limits[i]) allowed = false;
    else next[i] += cost;
  }
  return { allowed, counts: next, remaining: Math.min(...limits.map((l, i) => l - next[i])) };
}
```

hint: Ask all the limits first. Only then change anything.
hint: `Math.min(...limits.map(...))` gives the tightest room.
why: If refused requests used up the per-second limit, a client over its minute would also look over its second, and the headers would report nonsense.

## code | one-probe | Probe a dead store with one request
see: store-down

In the simulation, the breaker still let 2.4% of requests wait out the 5 ms timeout. A gateway there gets only about 50 requests a second, so most of these were the probes themselves, one a second. The rest arrived while a probe was unanswered and went to the store too. At 10,000 requests a second that is 50 requests for each probe. Fix that.

`Breaker` answers one question: may this request try the store?

- **Closed** (normal): yes. After 5 failures in a row it opens for 1,000 ms.
- **Open**: no.
- Once 1,000 ms have passed: yes for **one** request, the probe, and no for the others until the probe reports. A probe that succeeds closes the breaker. One that fails opens it for another 1,000 ms.

```ts starter
class Breaker {
  private failures = 0;
  private openUntil = -1;

  allow(now: number): boolean {
    return now >= this.openUntil;
  }

  success() {
    this.failures = 0;
  }

  failure(now: number) {
    this.failures += 1;
    if (this.failures >= 5) this.openUntil = now + 1000;
  }
}
```

```ts tests
function opened() {
  const b = new Breaker();
  for (let i = 0; i < 5; i += 1) { assert.equal(b.allow(0), true); b.failure(0); }
  return b;
}
test('four failures do not open it, and a success starts the count again', () => {
  const b = new Breaker();
  for (let i = 0; i < 4; i += 1) b.failure(0);
  b.success();
  for (let i = 0; i < 4; i += 1) b.failure(0);
  assert.equal(b.allow(0), true);
});
test('five failures in a row open it for a second', () => {
  const b = opened();
  assert.equal(b.allow(1), false);
  assert.equal(b.allow(999), false);
});
test('after a second exactly one request probes', () => {
  const b = opened();
  assert.equal(b.allow(1000), true);
  assert.equal(b.allow(1001), false, 'a second request went to the store while the probe was out');
  assert.equal(b.allow(1004), false);
});
test('a failed probe opens it again, and the next second brings a new probe', () => {
  const b = opened();
  b.allow(1000);
  b.failure(1005);
  assert.equal(b.allow(1500), false);
  assert.equal(b.allow(2005), true);
  assert.equal(b.allow(2006), false);
});
test('a successful probe closes it for everyone', () => {
  const b = opened();
  b.allow(1000);
  b.success();
  assert.equal(b.allow(1001), true);
  assert.equal(b.allow(1002), true);
});
test('after a recovery, the next outage gets its probe too', () => {
  const b = opened();
  b.allow(1000);
  b.success();
  for (let i = 0; i < 5; i += 1) b.failure(3000);
  assert.equal(b.allow(3500), false);
  assert.equal(b.allow(4000), true, 'the first probe was over long ago');
});
```

```ts solution
class Breaker {
  private failures = 0;
  private openUntil = -1;
  private probing = false;

  allow(now: number): boolean {
    if (this.failures < 5) return true;
    if (now < this.openUntil || this.probing) return false;
    this.probing = true;
    return true;
  }

  success() {
    this.failures = 0;
    this.probing = false;
  }

  failure(now: number) {
    this.failures += 1;
    this.probing = false;
    if (this.failures >= 5) this.openUntil = now + 1000;
  }
}
```

```ts wrong | Lets everything through once the second is over, until a failure comes back
class Breaker {
  private failures = 0;
  private openUntil = -1;
  allow(now: number): boolean { return now >= this.openUntil; }
  success() { this.failures = 0; }
  failure(now: number) {
    this.failures += 1;
    if (this.failures >= 5) this.openUntil = now + 1000;
  }
}
```

hint: You need one more piece of state: is a probe out?
hint: Both `success` and `failure` end a probe.
why: With one probe a second, at most one request a second on each gateway pays the timeout, at any traffic level. Everyone else gets the local share at once.

## number | hot-shard | Size the store for a hot key
see: local-global

The API grows to **2,000,000** decisions a second at peak. A shard runs 100,000 commands a second and you plan to use 50% of it. One key sends **3%** of all requests; the other requests spread evenly over the shards.

field: Shards needed for the throughput || 40 || 0 || shards
field: Load on the shard that holds the hot key, as a percentage of what a shard can run || 108.5 || 1% || %

hint: Shards: total commands divided by 50,000.
hint: The hot shard carries the hot key's 60,000 commands plus an even share of the other 1,940,000.
why: Forty shards are half idle on average, and one of them is over its limit. Adding shards barely helps, so that key has to be counted locally with a sync, or split into parts.
