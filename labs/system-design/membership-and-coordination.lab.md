---
title: Decide who is alive and who may act
minutes: 55
goal: Judge silence by each node's own history, ask others before accusing, write a leader that stops in time, and build a lock queue that wakes one waiter.
---
The first two tasks are about opinions: is that node alive? A wrong answer costs little. The last two are about permission: who may act? There a wrong answer means two nodes doing one job.

You get a fake network and a fake clock, so every pause, lost ping and slow reply is planned.

## code | phi | Judge a silence by what is normal
see: phi

Write `phi(gaps, silence)`. `gaps` holds the times between the last heartbeats of one node, in milliseconds. `silence` is how long nothing has come.

Calculate the average and the standard deviation of the gaps. `chanceLater(z)` is given: it returns the probability that an ordinary gap is more than `z` standard deviations above the average. Phi is minus the base-10 logarithm of that probability.

A node whose gaps were all exactly equal has a deviation of 0. Never use less than `MIN_DEVIATION`.

```ts setup
const MIN_DEVIATION = 50; // ms
/** The chance that a normally distributed value lies more than z deviations above its average. */
function chanceLater(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.5 * x);
  const tail = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806
    + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return z >= 0 ? tail / 2 : 1 - tail / 2;
}
```

```ts starter
function phi(gaps: number[], silence: number): number {
  return silence > 3000 ? 16 : 0; // a fixed timeout of three seconds
}
```

```ts tests
const steady = Array.from({ length: 100 }, (_, i) => (i % 2 ? 900 : 1100)); // about 1 s, deviation 100 ms
const jittery = Array.from({ length: 100 }, (_, i) => (i % 2 ? 500 : 1500)); // about 1 s, deviation 500 ms
const downAfter = (gaps: number[]) => {
  for (let ms = 0; ms <= 20000; ms += 10) if (phi(gaps, ms) >= 8) return ms;
  return Infinity;
};
test('an ordinary silence raises no suspicion', () => {
  assert.close(phi(steady, 1000), 0.3, 0.01, 'a silence as long as the average gap: a coin flip, so phi is 0.3');
});
test('a steady node is given up after about 1.6 seconds', () => { assert.close(downAfter(steady), 1560, 20, 'silence at which phi reaches 8'); });
test('a jittery node gets about 3.8 seconds', () => { assert.close(downAfter(jittery), 3810, 20, 'silence at which phi reaches 8'); });
test('one step of phi means ten times less likely', () => {
  const at = (target: number) => { let ms = 1000; while (phi(steady, ms) < target) ms += 1; return ms; };
  const ratio = chanceLater((at(3) - 1000) / 100) / chanceLater((at(4) - 1000) / 100);
  assert.close(ratio, 10, 1.5);
});
test('perfectly regular heartbeats do not make the detector jumpy', () => {
  const perfect = Array.from({ length: 50 }, () => 1000);
  assert.ok(phi(perfect, 1050) < 1, `50 ms late, and phi is already ${phi(perfect, 1050)}`);
  assert.ok(phi(perfect, 1500) > 8, 'half a second late is suspicious for such a node');
});
```

```ts solution
function phi(gaps: number[], silence: number): number {
  const average = gaps.reduce((sum, g) => sum + g, 0) / gaps.length;
  const variance = gaps.reduce((sum, g) => sum + (g - average) ** 2, 0) / gaps.length;
  const deviation = Math.max(Math.sqrt(variance), MIN_DEVIATION);
  return -Math.log10(chanceLater((silence - average) / deviation));
}
```

```ts wrong | Compares the silence with the average only
function phi(gaps: number[], silence: number): number {
  const average = gaps.reduce((sum, g) => sum + g, 0) / gaps.length;
  return (silence / average) * 3;
}
```

```ts wrong | Has no lower limit for the deviation
function phi(gaps: number[], silence: number): number {
  const average = gaps.reduce((sum, g) => sum + g, 0) / gaps.length;
  const deviation = Math.sqrt(gaps.reduce((sum, g) => sum + (g - average) ** 2, 0) / gaps.length);
  return -Math.log10(chanceLater((silence - average) / Math.max(deviation, 1e-9)));
}
```

hint: The deviation is the square root of the average squared distance from the average.
hint: `(silence - average) / deviation` is the `z` that `chanceLater` wants.
why: Both nodes send one heartbeat a second and have the same average. A fixed timeout must be wrong for one of them. The threshold of 8 fits both, because the waiting time came from each node's own history.

## code | swim | Ask before you accuse
see: swim

Write the three rules of SWIM.

- `probe(net, me, target, helpers)` pings the target. If that fails, it asks the helpers, and one that reaches the target is enough. Return `'alive'` or `'suspected'`. `net.ping(from, to)` returns `true` if the reply came. Do not bother the helpers without need.
- `believe(mine, heard)` returns the rumor to keep about one node. The higher `version` wins. At the same version, `'suspected'` wins over `'alive'`.
- `defend(self, heard)` runs on the node that the rumor is about. If the rumor suspects it and would win over its own entry, it returns itself as `'alive'` with a version one higher than the rumor's. Otherwise it returns `self`.

```ts setup
interface Rumor { node: string; status: 'alive' | 'suspected'; version: number }
class Net {
  pings: string[] = [];
  constructor(private down: string[] = [], private brokenPaths: string[] = []) {}
  ping(from: string, to: string): boolean {
    this.pings.push(`${from}-${to}`);
    return !this.down.includes(from) && !this.down.includes(to) && !this.brokenPaths.includes(`${from}-${to}`) && !this.brokenPaths.includes(`${to}-${from}`);
  }
}
```

```ts starter
function probe(net: Net, me: string, target: string, helpers: string[]): 'alive' | 'suspected' {
  return net.ping(me, target) ? 'alive' : 'suspected';
}

function believe(mine: Rumor, heard: Rumor): Rumor {
  return heard; // the latest news is the best news
}

function defend(self: Rumor, heard: Rumor): Rumor {
  return self;
}
```

```ts tests
const B = (status: Rumor['status'], version: number): Rumor => ({ node: 'B', status, version });
test('a node that answers is alive, and nobody else is asked', () => {
  const net = new Net();
  assert.equal(probe(net, 'A', 'B', ['C', 'D']), 'alive');
  assert.deepEqual(net.pings, ['A-B']);
});
test('a broken path between A and B does not make B dead', () => {
  assert.equal(probe(new Net([], ['A-B', 'D-B']), 'A', 'B', ['C', 'D']), 'alive', 'C can reach B');
  assert.equal(probe(new Net([], ['A-B', 'C-B']), 'A', 'B', ['C', 'D']), 'alive', 'C cannot reach B, and D can');
});
test('a node that nobody reaches is suspected', () => { assert.equal(probe(new Net(['B']), 'A', 'B', ['C', 'D']), 'suspected'); });
test('rumors give the same belief in any order of arrival', () => {
  const rumors = [B('alive', 4), B('suspected', 4), B('alive', 5), B('alive', 3), B('suspected', 3)];
  const end = (order: number[]) => order.reduce((belief, i) => believe(belief, rumors[i]), B('alive', 1));
  for (const order of [[0, 1, 2, 3, 4], [4, 3, 2, 1, 0], [2, 1, 4, 0, 3]]) assert.deepEqual(end(order), B('alive', 5), `order ${order.join(', ')}`);
  assert.deepEqual(believe(B('suspected', 4), B('alive', 4)), B('suspected', 4), 'an old "alive" does not clear a suspicion');
});
test('an accused node clears itself, and everyone believes it', () => {
  const answer = defend(B('alive', 4), B('suspected', 4));
  assert.deepEqual(answer, B('alive', 5));
  assert.deepEqual(believe(B('suspected', 4), answer), B('alive', 5));
});
test('an accusation that is already out of date needs no answer', () => {
  assert.deepEqual(defend(B('alive', 6), B('suspected', 4)), B('alive', 6));
  assert.deepEqual(defend(B('alive', 6), B('alive', 6)), B('alive', 6));
});
```

```ts solution
function probe(net: Net, me: string, target: string, helpers: string[]): 'alive' | 'suspected' {
  if (net.ping(me, target)) return 'alive';
  return helpers.some((helper) => net.ping(helper, target)) ? 'alive' : 'suspected';
}

function believe(mine: Rumor, heard: Rumor): Rumor {
  if (heard.version !== mine.version) return heard.version > mine.version ? heard : mine;
  return heard.status === 'suspected' ? heard : mine;
}

function defend(self: Rumor, heard: Rumor): Rumor {
  if (heard.status !== 'suspected' || heard.version < self.version) return self;
  return { ...self, status: 'alive', version: heard.version + 1 };
}
```

```ts wrong | Requires every helper to reach the node
function probe(net: Net, me: string, target: string, helpers: string[]): 'alive' | 'suspected' {
  return net.ping(me, target) || helpers.every((h) => net.ping(h, target)) ? 'alive' : 'suspected';
}
function believe(mine: Rumor, heard: Rumor): Rumor {
  if (heard.version !== mine.version) return heard.version > mine.version ? heard : mine;
  return heard.status === 'suspected' ? heard : mine;
}
function defend(self: Rumor, heard: Rumor): Rumor {
  return heard.status === 'suspected' && heard.version >= self.version ? { ...self, version: heard.version + 1 } : self;
}
```

```ts wrong | Denies the accusation without a higher version, so nobody believes it
function probe(net: Net, me: string, target: string, helpers: string[]): 'alive' | 'suspected' {
  return net.ping(me, target) || helpers.some((h) => net.ping(h, target)) ? 'alive' : 'suspected';
}
function believe(mine: Rumor, heard: Rumor): Rumor {
  if (heard.version !== mine.version) return heard.version > mine.version ? heard : mine;
  return heard.status === 'suspected' ? heard : mine;
}
function defend(self: Rumor, heard: Rumor): Rumor { return { ...self, status: 'alive' }; }
```

hint: `some` stops at the first helper that succeeds.
hint: In `believe`, compare versions first. Look at the status only when they are equal.
why: Only the node itself may raise its version. That is what lets a true "I am alive" beat a rumor that is still travelling, with no central place to settle the argument. For a few seconds nodes will still disagree, so none of this may decide who leads.

## code | leader | Stop leading before your successor starts
see: election

Two candidates run your code. The store grants the role for `LEASE` (10 seconds) counted from the moment the request reaches it. Write the class `Candidate`.

- `tick()` is called every 3 seconds. It renews the lease if this candidate leads, and otherwise tries to acquire it.
- `leads()` may be called at any time and answers: may I act now?

`store.acquire(name)` and `store.renew(name)` return `true` or `false`. They throw if the store cannot be reached. A reply can be slow: the clock moves on while you wait for it. `now()` gives your own clock, which you may trust here.

There must never be a moment in which both candidates answer `true`.

```ts setup
const LEASE = 10_000;
class LeaseStore {
  private holder = '';
  private until = 0;
  cut = new Set<string>();
  replyDelay = 0;
  constructor(private clock: { now(): number; tick(ms: number): number }) {}
  private answer(name: string, granted: boolean): boolean {
    if (granted) { this.holder = name; this.until = this.clock.now() + LEASE; }
    this.clock.tick(this.replyDelay);
    return granted;
  }
  acquire(name: string): boolean {
    if (this.cut.has(name)) throw new Error('the store cannot be reached');
    return this.answer(name, this.clock.now() >= this.until || this.holder === name);
  }
  renew(name: string): boolean {
    if (this.cut.has(name)) throw new Error('the store cannot be reached');
    return this.answer(name, this.holder === name && this.clock.now() < this.until);
  }
}
```

```ts starter
class Candidate {
  private leading = false;
  constructor(private name: string, private store: LeaseStore, private now: () => number) {}

  tick() {
    try {
      this.leading = this.leading ? this.store.renew(this.name) : this.store.acquire(this.name);
    } catch {
      // the store is down for a moment; it will be back
    }
  }

  leads(): boolean {
    return this.leading;
  }
}
```

```ts tests
/** Runs both candidates for `seconds`. `plan` may change the world at any second. */
const run = (seconds: number, plan: (second: number, store: LeaseStore) => void) => {
  const clock = fakeClock(1_000_000);
  const store = new LeaseStore(clock);
  const a = new Candidate('A', store, clock.now);
  const b = new Candidate('B', store, clock.now);
  const log: string[] = [];
  for (let s = 0; s < seconds; s += 1) {
    plan(s, store);
    if (s % 3 === 0) a.tick();
    if (s % 3 === 1) b.tick();
    log.push(`${a.leads() ? 'A' : ''}${b.leads() ? 'B' : ''}` || '-');
    clock.tick(1000);
  }
  return log;
};
const never = (log: string[]) => assert.equal(log.indexOf('AB'), -1, `second at which both lead. Who led, second by second: ${log.join(' ')}`);
test('one candidate leads and keeps the role', () => {
  const log = run(60, () => {});
  assert.ok(log.every((x) => x === 'A'), `who led: ${log.join(' ')}`);
});
test('a leader that is cut off stops before the other one starts', () => {
  const log = run(60, (s, store) => { if (s === 7) store.cut.add('A'); });
  never(log);
  assert.equal(log[59], 'B', 'B must take over in the end');
});
test('a leader that is cut off for a moment and comes back causes no overlap', () => {
  for (let from = 1; from < 12; from += 1) {
    for (const length of [1, 4, 8, 11, 14]) {
      const log = run(60, (s, store) => { if (s === from) store.cut.add('A'); if (s === from + length) store.cut.delete('A'); });
      never(log);
      assert.notEqual(log[59], '-', `cut off from second ${from} for ${length} s: nobody leads at the end`);
    }
  }
});
test('slow replies do not make the lease look longer than it is', () => {
  for (const delay of [500, 2000, 4000]) {
    never(run(40, (s, store) => { store.replyDelay = s < 6 ? delay : 0; if (s === 6) store.cut.add('A'); }));
  }
});
```

```ts solution
class Candidate {
  private until = 0;
  constructor(private name: string, private store: LeaseStore, private now: () => number) {}

  tick() {
    const sent = this.now();
    try {
      const granted = this.leads() ? this.store.renew(this.name) : this.store.acquire(this.name);
      this.until = granted ? sent + LEASE : 0;
    } catch {
      // No answer: the lease we already have still ends when it ends.
    }
  }

  leads(): boolean {
    return this.now() < this.until;
  }
}
```

```ts wrong | Counts the lease from the moment the reply arrived
class Candidate {
  private until = 0;
  constructor(private name: string, private store: LeaseStore, private now: () => number) {}
  tick() {
    try {
      const granted = this.leads() ? this.store.renew(this.name) : this.store.acquire(this.name);
      this.until = granted ? this.now() + LEASE : 0;
    } catch { /* keep the lease we have */ }
  }
  leads(): boolean { return this.now() < this.until; }
}
```

```ts wrong | Extends the lease on its own when the store does not answer
class Candidate {
  private until = 0;
  constructor(private name: string, private store: LeaseStore, private now: () => number) {}
  tick() {
    const sent = this.now();
    try {
      const granted = this.leads() ? this.store.renew(this.name) : this.store.acquire(this.name);
      this.until = granted ? sent + LEASE : 0;
    } catch { if (this.leads()) this.until = sent + LEASE; }
  }
  leads(): boolean { return this.now() < this.until; }
}
```

hint: Keep a time and not a flag. A flag stays `true` when nothing happens, and "nothing happens" is exactly the dangerous case.
hint: You do not know when your request reached the store. You do know that it was not before you sent it, so count from there.
why: The gap in which nobody leads is the price, and it is recoverable. Your code is still not airtight: a pause between `leads()` and the write can outlast the lease, and no clock helps with that. That is what the fencing token is for.

## code | lock-queue | Wake one waiter, not a thousand
see: locks

Clients that want a lock create numbered keys, such as `lock/0007`. The lowest number holds the lock. Write `waitForLock(store, mine, held)`, where `mine` is the client's own key and `held()` must be called once the client has the lock.

- `store.list()` returns the current keys, in no particular order.
- `store.watch(mine, key, wake)` calls `wake()` once when `key` is deleted. It returns `false`, and watches nothing, if `key` no longer exists. The store forgets your watches when your own key goes.

Watch only the key just before your own. A key can also disappear because a client that was waiting has died, so being woken does not mean that you have the lock.

```ts setup
class KeyStore {
  wakes = 0;
  private keys = new Set<string>();
  private watchers = new Map<string, { mine: string; wake: () => void }[]>();
  /** Runs once, right after the next list(). */
  afterList: (() => void) | null = null;
  create(key: string) { this.keys.add(key); }
  list(): string[] {
    const out = [...this.keys].sort((a, b) => (a.split('').reverse().join('') < b.split('').reverse().join('') ? 1 : -1));
    const hook = this.afterList; this.afterList = null; hook?.();
    return out;
  }
  watch(mine: string, key: string, wake: () => void): boolean {
    if (!this.keys.has(key)) return false;
    this.watchers.set(key, [...(this.watchers.get(key) ?? []), { mine, wake }]);
    return true;
  }
  remove(key: string) {
    this.keys.delete(key);
    const list = this.watchers.get(key) ?? [];
    this.watchers.delete(key);
    for (const { mine, wake } of list) if (this.keys.has(mine)) { this.wakes += 1; wake(); }
  }
}
```

```ts starter
function waitForLock(store: KeyStore, mine: string, held: () => void) {
  const first = store.list().sort()[0];
  if (first === mine) return held();
  store.watch(mine, first, () => waitForLock(store, mine, held)); // everybody watches the holder
}
```

```ts tests
const queue = (n: number) => {
  const store = new KeyStore();
  const order: string[] = [];
  const keys = Array.from({ length: n }, (_, i) => `lock/${String(i + 1).padStart(4, '0')}`);
  for (const key of keys) store.create(key);
  for (const key of keys) waitForLock(store, key, () => { order.push(key); });
  return { store, order, keys };
};
test('the lowest number has the lock at once, and nobody else', () => { assert.deepEqual(queue(12).order, ['lock/0001']); });
test('releases hand the lock on in order', () => {
  const { store, order, keys } = queue(12);
  keys.forEach((key) => store.remove(key));
  assert.deepEqual(order, keys);
});
test('each release wakes one client', () => {
  const { store } = queue(500);
  store.remove('lock/0001');
  assert.equal(store.wakes, 1, 'clients woken by one release');
});
test('a waiter that dies does not give the lock to the next one', () => {
  const { store, order } = queue(4);
  store.remove('lock/0002');
  assert.deepEqual(order, ['lock/0001'], '0003 was woken while 0001 still holds the lock');
  store.remove('lock/0001');
  assert.deepEqual(order, ['lock/0001', 'lock/0003'], 'after 0001 released it');
});
test('a key that disappears between listing and watching does not leave you waiting forever', () => {
  const store = new KeyStore();
  const order: string[] = [];
  store.create('lock/0001'); store.create('lock/0002');
  store.afterList = () => store.remove('lock/0001');
  waitForLock(store, 'lock/0002', () => { order.push('lock/0002'); });
  assert.deepEqual(order, ['lock/0002']);
});
```

```ts solution
function waitForLock(store: KeyStore, mine: string, held: () => void) {
  while (true) {
    const ahead = store.list().filter((key) => key < mine).sort();
    if (ahead.length === 0) return held();
    if (store.watch(mine, ahead[ahead.length - 1], () => waitForLock(store, mine, held))) return;
  }
}
```

```ts wrong | Takes the lock as soon as it is woken
function waitForLock(store: KeyStore, mine: string, held: () => void) {
  const ahead = store.list().filter((key) => key < mine).sort();
  if (ahead.length === 0) return held();
  if (!store.watch(mine, ahead[ahead.length - 1], held)) waitForLock(store, mine, held);
}
```

```ts wrong | Ignores that the watched key may already be gone
function waitForLock(store: KeyStore, mine: string, held: () => void) {
  const ahead = store.list().filter((key) => key < mine).sort();
  if (ahead.length === 0) return held();
  store.watch(mine, ahead[ahead.length - 1], () => waitForLock(store, mine, held));
}
```

hint: The keys ahead of you are those smaller than `mine`. The numbers have leading zeros, so comparing text works.
hint: Being woken is a reason to look again, not an answer. Call the same function from the watcher.
hint: If `watch` returns `false`, the list you used is out of date. Read it again.
why: With 500 waiters, the starter woke 499 clients for one release, and 498 of them for nothing. At a thousand waiters and a busy lock, that is a storm on the one service that everything else depends on.
