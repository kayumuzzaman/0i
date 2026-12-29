---
title: Close the gaps in the limiter
minutes: 45
goal: Make GCRA exact for any limit, decide safely against a shared store, and limit the requests a client has in progress.
---
The limiter is live, and three tickets are open. A customer on a limit of 7 a second says they only ever get 6. With two servers, clients get far more than their share. And one client with a few very slow uploads is tying up every worker while staying well under its rate.

## code | gcra | Make GCRA exact at 7 a second
see: algorithms

The state is one number. The version below divides the window by the limit, and when that does not come out whole, rounding errors refuse the last request of a full burst. Fix it so that every quantity is a whole number: keep `emptyAt` in units of one millisecond **times `limit`**, in which a request costs exactly `windowMs` units.

`decide(emptyAt, now, limit, windowMs)` takes `now` in milliseconds and returns `allowed` and the next `emptyAt`. A refusal leaves it unchanged. A new client passes `0`.

```ts starter
function decide(emptyAt: number, now: number, limit: number, windowMs: number): { allowed: boolean; emptyAt: number } {
  const interval = windowMs / limit;
  const next = Math.max(emptyAt, now) + interval;
  return next - now <= windowMs ? { allowed: true, emptyAt: next } : { allowed: false, emptyAt };
}
```

```ts tests
const T = 1_790_000_000_000;
const burst = (now: number, n: number, emptyAt = 0) => {
  let allowed = 0;
  for (let i = 0; i < n; i += 1) {
    const r = decide(emptyAt, now, 7, 1000);
    emptyAt = r.emptyAt;
    if (r.allowed) allowed += 1;
  }
  return { allowed, emptyAt };
};
test('a new client gets exactly 7 at once, at any moment', () => {
  for (let k = 0; k < 50; k += 1) assert.equal(burst(T + k * 1009, 10).allowed, 7);
});
test('the next one comes back after 143 ms and not after 142', () => {
  const { emptyAt } = burst(T, 7);
  assert.equal(decide(emptyAt, T + 142, 7, 1000).allowed, false);
  assert.equal(decide(emptyAt, T + 143, 7, 1000).allowed, true);
});
test('over ten seconds of constant demand it allows the burst plus 69', () => {
  let emptyAt = 0;
  let allowed = 0;
  for (let ms = 0; ms < 10000; ms += 1) {
    const r = decide(emptyAt, T + ms, 7, 1000);
    emptyAt = r.emptyAt;
    if (r.allowed) allowed += 1;
  }
  assert.equal(allowed, 7 + 69);
});
```

```ts solution
function decide(emptyAt: number, now: number, limit: number, windowMs: number): { allowed: boolean; emptyAt: number } {
  const units = now * limit;
  const next = Math.max(emptyAt, units) + windowMs;
  return next - units <= windowMs * limit ? { allowed: true, emptyAt: next } : { allowed: false, emptyAt };
}
```

```ts wrong | Rounds the interval down, which lets requests through early
function decide(emptyAt: number, now: number, limit: number, windowMs: number): { allowed: boolean; emptyAt: number } {
  const interval = Math.floor(windowMs / limit);
  const next = Math.max(emptyAt, now) + interval;
  return next - now <= windowMs ? { allowed: true, emptyAt: next } : { allowed: false, emptyAt };
}
```

hint: Convert `now` to the same units first: `now * limit`.
hint: The window is `windowMs * limit` units long, and one request adds `windowMs` of them.
why: The token bucket in the chapter counts credit in scaled integers for the same reason. A limit that is off by one is a support ticket nobody can reproduce on their own limit of 10.

## code | shared | Decide against a shared store
see: concurrency

Your store has no `update` that runs a function. It has `read`, which returns a value and its version, and `compareAndSet`, which writes only if the version is unchanged. Write `acquire(store, key, limit)` for a simple count of requests used. Return `true` and count one if fewer than `limit` are used, else `false`. If someone else wrote first, start again from a fresh read, for as long as it takes.

```ts setup
class Store {
  private rows = new Map<string, { value: number; version: number }>();
  async read(key: string) {
    const row = this.rows.get(key) ?? { value: 0, version: 0 };
    await Promise.resolve();
    return { ...row };
  }
  async compareAndSet(key: string, version: number, value: number): Promise<boolean> {
    await Promise.resolve();
    if ((this.rows.get(key)?.version ?? 0) !== version) return false;
    this.rows.set(key, { value, version: version + 1 });
    return true;
  }
}
```

```ts starter
async function acquire(store: Store, key: string, limit: number): Promise<boolean> {
  const { value, version } = await store.read(key);
  if (value >= limit) return false;
  await store.compareAndSet(key, version, value + 1);
  return true;
}
```

```ts tests
const flood = async (n: number, limit: number) => {
  const store = new Store();
  const results = await Promise.all(Array.from({ length: n }, () => acquire(store, 'ana', limit)));
  return { allowed: results.filter(Boolean).length, used: (await store.read('ana')).value };
};
test('twenty at once against a limit of ten: exactly ten pass', async () => {
  assert.deepEqual(await flood(20, 10), { allowed: 10, used: 10 });
});
test('under the limit, a lost race is retried and not refused', async () => {
  assert.deepEqual(await flood(5, 10), { allowed: 5, used: 5 });
});
test('it keeps trying however often it loses the race', async () => {
  const store = new Store();
  const results = await Promise.all(Array.from({ length: 50 }, () => acquire(store, 'ana', 50)));
  assert.equal(results.filter(Boolean).length, 50, 'there was room for every one of them');
});
```

```ts solution
async function acquire(store: Store, key: string, limit: number): Promise<boolean> {
  for (;;) {
    const { value, version } = await store.read(key);
    if (value >= limit) return false;
    if (await store.compareAndSet(key, version, value + 1)) return true;
  }
}
```

```ts wrong | Refuses whenever it loses the race, even with room to spare
async function acquire(store: Store, key: string, limit: number): Promise<boolean> {
  const { value, version } = await store.read(key);
  if (value >= limit) return false;
  return store.compareAndSet(key, version, value + 1);
}
```

```ts wrong | Gives up after a fixed number of lost races
async function acquire(store: Store, key: string, limit: number): Promise<boolean> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const { value, version } = await store.read(key);
    if (value >= limit) return false;
    if (await store.compareAndSet(key, version, value + 1)) return true;
  }
  return false;
}
```

hint: `compareAndSet` returning `false` means your decision was made on old data, so make it again.
why: Retrying is safe because the decision has no side effects until the write succeeds. Under heavy contention on one key, a script that runs inside the store wastes less work.

## code | in-progress | Limit requests in progress
see: extend

A rate does not catch slow requests. Write `class InProgress` with `acquire(user)`: if the user and the whole service both have room, count the request and return a `release` function; otherwise return `null` and count nothing. Calling `release` twice must free one place only.

There is no starter code: write it from the rules above. The checks call `new InProgress(perUser, total)` with the limit for each user and for the whole service, then `acquire` and the `release` functions it returns, and look only at the results, so any structure that keeps the rules passes.

```ts starter
// There is no starter code. Write class InProgress: new InProgress(perUser, total), and acquire(user: string): (() => void) | null.
```

```ts tests
test('each user has a limit of their own', () => {
  const g = new InProgress(2, 10);
  assert.ok(g.acquire('ana'));
  assert.ok(g.acquire('ana'));
  assert.equal(g.acquire('ana'), null);
  assert.ok(g.acquire('bo'));
});
test('a finished request frees one place, once', () => {
  const g = new InProgress(2, 10);
  const first = g.acquire('ana')!;
  g.acquire('ana');
  first();
  first();
  assert.ok(g.acquire('ana'));
  assert.equal(g.acquire('ana'), null, 'releasing twice freed two places');
});
test('a refused request takes nothing from the shared limit', () => {
  const g = new InProgress(1, 2);
  g.acquire('spam');
  for (let i = 0; i < 5; i += 1) assert.equal(g.acquire('spam'), null);
  assert.ok(g.acquire('ana'), 'refused requests used up the service limit');
  assert.equal(g.acquire('bo'), null, 'the service limit of 2 is now full');
});
test('a finished request frees a place in the service limit too', () => {
  const g = new InProgress(1, 1);
  g.acquire('ana')!();
  assert.ok(g.acquire('bo'), 'nothing is running, and the service still says it is full');
});
```

```ts solution
class InProgress {
  private users = new Map<string, number>();
  private all = 0;
  private perUser: number;
  private total: number;
  constructor(perUser: number, total: number) {
    this.perUser = perUser;
    this.total = total;
  }

  acquire(user: string): (() => void) | null {
    const mine = this.users.get(user) ?? 0;
    if (mine >= this.perUser || this.all >= this.total) return null;
    this.users.set(user, mine + 1);
    this.all += 1;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.all -= 1;
      const left = this.users.get(user)! - 1;
      if (left === 0) this.users.delete(user);
      else this.users.set(user, left);
    };
  }
}
```

```ts wrong | Takes a service place before asking the user's limit
class InProgress {
  private users = new Map<string, number>();
  private all = 0;
  private perUser: number;
  private total: number;
  constructor(perUser: number, total: number) {
    this.perUser = perUser;
    this.total = total;
  }
  acquire(user: string): (() => void) | null {
    if (this.all >= this.total) return null;
    this.all += 1;
    const mine = this.users.get(user) ?? 0;
    if (mine >= this.perUser) return null;
    this.users.set(user, mine + 1);
    let done = false;
    return () => { if (done) return; done = true; this.all -= 1; this.users.set(user, this.users.get(user)! - 1); };
  }
}
```

hint: Check both limits first. Change the counts only when both agree.
hint: A flag inside the returned function remembers that it has already run.
why: Check everything, then commit everything, is the same rule that combines rate limits. A release that can run twice slowly raises the limit until it means nothing.

## number | sizing | How many clients to remember
see: memory

In the busiest minute 300,000 clients are active, and the limit window is one minute. Each state is a token bucket of 77 bytes. A colleague proposes a cache of 100,000 entries to save memory.

field: Smallest number of entries that never forgets a limited client || 300000 || 0% || entries
field: Memory that takes || 23.1 || 2% || MB

hint: The bound must cover every client active within one window.
why: The saving of about 15 MB would have bought a limiter that forgets clients while it is still limiting them.
