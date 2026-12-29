---
title: Break and repair the races in the photo service
minutes: 45
goal: Predict the event loop, stop five uploads from passing one quota check, limit concurrent calls and move photos between albums without a deadlock.
---
Each request handler in the photo service reads as if it were alone. It is not. You will first say what order one thread runs things in, then fix three places where overlapping calls go wrong.

## order | loop-order | Say what runs when
see: loop

The script below runs on Node.js. Put its log lines in the order they appear.

```ts
setTimeout(() => log('timer'), 0);
Promise.resolve().then(() => log('then'));
(async () => {
  log('before await');
  await null;
  log('after await');
})();
log('last line');
```

step: before await
step: last line
step: then
step: after await
step: timer

hint: An async function runs at once, up to its first `await`.
why: The script runs to its end, then every microtask in the order it was queued, and only then the next task. A timer of zero waits behind all of them.

## code | quota | Stop five uploads passing one check
see: races

Each user may store 100 MB. Write the class `Quota`. `add(user, bytes)` resolves to `true` if the upload fits and was saved with `save`, and to `false`, without saving, if it does not fit. If `save` fails, the error comes out and the space is free again. `used(user)` returns the total.

```ts starter
class Quota {
  private totals = new Map<string, number>();
  private readonly limit: number;
  private readonly save: (bytes: number) => Promise<void>;
  constructor(limit: number, save: (bytes: number) => Promise<void>) {
    this.limit = limit;
    this.save = save;
  }

  used(user: string): number {
    return this.totals.get(user) ?? 0;
  }

  async add(user: string, bytes: number): Promise<boolean> {
    if (this.used(user) + bytes > this.limit) return false;
    await this.save(bytes);
    this.totals.set(user, this.used(user) + bytes);
    return true;
  }
}
```

```ts tests
const pause = async () => { for (let i = 0; i < 3; i += 1) await null; };
test('five uploads of 30 started together: three fit in 100', async () => {
  let saves = 0;
  const q = new Quota(100, async () => { saves += 1; await pause(); });
  const results = await Promise.all([1, 2, 3, 4, 5].map(() => q.add('ana', 30)));
  assert.equal(results.filter(Boolean).length, 3, 'uploads accepted');
  assert.equal(q.used('ana'), 90);
  assert.equal(saves, 3, 'a refused upload must not be saved');
});
test('each user has their own limit', async () => {
  const q = new Quota(100, pause);
  const results = await Promise.all([q.add('ana', 80), q.add('ben', 80)]);
  assert.deepEqual(results, [true, true]);
});
test('a failed save gives the space back', async () => {
  let fail = true;
  const q = new Quota(100, async () => {
    await pause();
    if (fail) throw new Error('disk full');
  });
  await assert.rejects(() => q.add('ana', 70));
  assert.equal(q.used('ana'), 0, 'the space is still claimed');
  fail = false;
  assert.equal(await q.add('ana', 70), true);
});
test('one failed save does not wipe another upload', async () => {
  const q = new Quota(100, async (bytes) => {
    await pause();
    if (bytes === 30) throw new Error('disk full');
  });
  const results = await Promise.allSettled([q.add('ana', 30), q.add('ana', 40)]);
  assert.deepEqual(results.map((r) => r.status), ['rejected', 'fulfilled']);
  assert.equal(q.used('ana'), 40, 'only the failed upload gives its space back');
});
```

```ts solution
class Quota {
  private totals = new Map<string, number>();
  private readonly limit: number;
  private readonly save: (bytes: number) => Promise<void>;
  constructor(limit: number, save: (bytes: number) => Promise<void>) {
    this.limit = limit;
    this.save = save;
  }

  used(user: string): number {
    return this.totals.get(user) ?? 0;
  }

  async add(user: string, bytes: number): Promise<boolean> {
    if (this.used(user) + bytes > this.limit) return false;
    this.totals.set(user, this.used(user) + bytes);
    try {
      await this.save(bytes);
      return true;
    } catch (error) {
      this.totals.set(user, this.used(user) - bytes);
      throw error;
    }
  }
}
```

```ts wrong | Claims the space first and never gives it back
class Quota {
  private totals = new Map<string, number>();
  private readonly limit: number;
  private readonly save: (bytes: number) => Promise<void>;
  constructor(limit: number, save: (bytes: number) => Promise<void>) {
    this.limit = limit;
    this.save = save;
  }
  used(user: string): number { return this.totals.get(user) ?? 0; }
  async add(user: string, bytes: number): Promise<boolean> {
    if (this.used(user) + bytes > this.limit) return false;
    this.totals.set(user, this.used(user) + bytes);
    await this.save(bytes);
    return true;
  }
}
```

```ts wrong | Checks again after saving, when the bytes are already stored
class Quota {
  private totals = new Map<string, number>();
  private readonly limit: number;
  private readonly save: (bytes: number) => Promise<void>;
  constructor(limit: number, save: (bytes: number) => Promise<void>) {
    this.limit = limit;
    this.save = save;
  }
  used(user: string): number { return this.totals.get(user) ?? 0; }
  async add(user: string, bytes: number): Promise<boolean> {
    if (this.used(user) + bytes > this.limit) return false;
    await this.save(bytes);
    if (this.used(user) + bytes > this.limit) return false;
    this.totals.set(user, this.used(user) + bytes);
    return true;
  }
}
```

```ts wrong | Puts the old total back after a failed save
class Quota {
  private totals = new Map<string, number>();
  private readonly limit: number;
  private readonly save: (bytes: number) => Promise<void>;
  constructor(limit: number, save: (bytes: number) => Promise<void>) {
    this.limit = limit;
    this.save = save;
  }

  used(user: string): number {
    return this.totals.get(user) ?? 0;
  }

  async add(user: string, bytes: number): Promise<boolean> {
    const before = this.used(user);
    if (before + bytes > this.limit) return false;
    this.totals.set(user, before + bytes);
    try {
      await this.save(bytes);
    } catch (error) {
      this.totals.set(user, before);
      throw error;
    }
    return true;
  }
}
```

hint: Which line makes the claim visible to the other four calls? Move it above the `await`.
hint: Undo the claim in a `catch`, subtracting from the current total, not from a value you read earlier.
why: With no `await` between the check and the claim, nothing can get in. This protects one process only. With three instances of the service, the same check has to become one conditional update in the database.

## code | map-limit | Run at most a few calls at a time
see: await

Write `mapLimit(items, limit, fn)`. It resolves to the results in the order of `items`, keeps at most `limit` calls of `fn` in flight, and keeps that many busy while items remain: when one call finishes, the next starts at once.

```ts starter
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  return Promise.all(items.map(fn));
}
```

```ts tests
const pause = async (n: number) => { for (let i = 0; i < n; i += 1) await null; };
function tracked(cost: (n: number) => number) {
  const t = { now: 0, peak: 0, started: [] as number[], fn: async (n: number) => {
    t.started.push(n);
    t.now += 1;
    t.peak = Math.max(t.peak, t.now);
    await pause(cost(n));
    t.now -= 1;
    return n * 10;
  } };
  return t;
}
test('results come back in the order of the items', async () => {
  const t = tracked((n) => 100 - n * 9);
  assert.deepEqual(await mapLimit([1, 2, 3, 4, 5, 6], 3, t.fn), [10, 20, 30, 40, 50, 60]);
});
test('never more than three in flight', async () => {
  const t = tracked(() => 5);
  await mapLimit([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3, t.fn);
  assert.equal(t.peak, 3);
});
test('one slow call does not hold up the other lanes', async () => {
  const t = tracked((n) => (n === 1 ? 500 : 5));
  const done = mapLimit([1, 2, 3, 4, 5, 6, 7], 3, t.fn);
  await pause(200);
  assert.equal(t.started.length, 7, 'items are waiting for a batch to finish');
  await done;
});
test('an empty list, and a limit larger than the list', async () => {
  assert.deepEqual(await mapLimit([] as number[], 3, async (n) => n), []);
  assert.deepEqual(await mapLimit([1], 3, async (n) => n), [1]);
});
```

```ts solution
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runner = async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runner));
  return results;
}
```

```ts wrong | Works in batches, so every batch waits for its slowest call
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += limit) results.push(...(await Promise.all(items.slice(i, i + limit).map(fn))));
  return results;
}
```

```ts wrong | Collects results in the order they finish
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const runner = async () => {
    while (next < items.length) results.push(await fn(items[next++]));
  };
  await Promise.all(Array.from({ length: limit }, runner));
  return results;
}
```

hint: Start `limit` runners. Each one takes the next index, waits for that call, and takes another.
hint: Take the index before the `await`, and write the result to that position.
why: A limit keeps most of the speed of "all at once" while the database or the other service sees a steady load and not a spike.

## code | move-photo | Move a photo without losing it or locking up
see: deadlock

Write `move(from, to, photo, save)`. If `photo` is in `from`, it is saved with `save()`, ends up in `to` only, and the result is `true`. Otherwise the result is `false`. If `save` fails, the error comes out and the photo stays where it was.

Moves run at the same time: two of the same photo, two in opposite directions, and a move from an album to itself must all behave.

```ts setup
class Mutex {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.tail.then(fn);
    this.tail = result.catch(() => undefined);
    return result;
  }
}
type Album = { id: string; photos: Set<string>; lock: Mutex };
```

```ts starter
async function move(from: Album, to: Album, photo: string, save: () => Promise<void>): Promise<boolean> {
  return from.lock.run(() =>
    to.lock.run(async () => {
      if (!from.photos.has(photo)) return false;
      await save();
      from.photos.delete(photo);
      to.photos.add(photo);
      return true;
    }),
  );
}
```

```ts tests
const pause = async (n = 3) => { for (let i = 0; i < n; i += 1) await null; };
const album = (id: string, ...photos: string[]): Album => ({ id, photos: new Set(photos), lock: new Mutex() });
const finishes = async <T,>(work: Promise<T>): Promise<T> => {
  const stuck = pause(500).then(() => 'stuck' as const);
  const result = await Promise.race([work, stuck]);
  assert.ok(result !== 'stuck', 'the moves are still waiting for each other: deadlock');
  return result as T;
};
const where = (photo: string, ...albums: Album[]) => albums.filter((a) => a.photos.has(photo)).map((a) => a.id);

test('a move takes the photo to the other album', async () => {
  const a = album('a', 'p1');
  const b = album('b');
  assert.equal(await finishes(move(a, b, 'p1', pause)), true);
  assert.deepEqual(where('p1', a, b), ['b']);
  assert.equal(await finishes(move(a, b, 'p1', pause)), false);
});
test('opposite moves at the same moment both finish', async () => {
  const a = album('a', 'p1');
  const b = album('b', 'p2');
  await finishes(Promise.all([move(a, b, 'p1', pause), move(b, a, 'p2', pause)]));
  assert.deepEqual([where('p1', a, b), where('p2', a, b)], [['b'], ['a']]);
});
test('two moves of one photo cannot both succeed', async () => {
  const a = album('a', 'p1');
  const b = album('b');
  const c = album('c');
  const results = await finishes(Promise.all([move(a, b, 'p1', pause), move(a, c, 'p1', pause)]));
  assert.equal(results.filter(Boolean).length, 1, 'the photo was moved twice');
  assert.equal(where('p1', a, b, c).length, 1, 'the photo is in two albums, or none');
});
test('a move to the same album does not hang', async () => {
  const a = album('a', 'p1');
  await finishes(move(a, a, 'p1', pause));
  assert.deepEqual(where('p1', a), ['a']);
});
test('a failed save leaves the photo where it was', async () => {
  const a = album('a', 'p1');
  const b = album('b');
  await assert.rejects(() => move(a, b, 'p1', async () => { await pause(); throw new Error('database down'); }));
  assert.deepEqual(where('p1', a, b), ['a']);
});
```

```ts solution
async function move(from: Album, to: Album, photo: string, save: () => Promise<void>): Promise<boolean> {
  const work = async () => {
    if (!from.photos.has(photo)) return false;
    await save();
    from.photos.delete(photo);
    to.photos.add(photo);
    return true;
  };
  if (from === to) return from.lock.run(work).then((found) => { if (found) to.photos.add(photo); return found; });
  const [first, second] = from.id < to.id ? [from, to] : [to, from];
  return first.lock.run(() => second.lock.run(work));
}
```

```ts wrong | Drops the locks to escape the deadlock
async function move(from: Album, to: Album, photo: string, save: () => Promise<void>): Promise<boolean> {
  if (!from.photos.has(photo)) return false;
  await save();
  from.photos.delete(photo);
  to.photos.add(photo);
  return true;
}
```

```ts wrong | Orders the locks and takes the same one twice for a single album
async function move(from: Album, to: Album, photo: string, save: () => Promise<void>): Promise<boolean> {
  const [first, second] = from.id < to.id ? [from, to] : [to, from];
  return first.lock.run(() =>
    second.lock.run(async () => {
      if (!from.photos.has(photo)) return false;
      await save();
      from.photos.delete(photo);
      to.photos.add(photo);
      return true;
    }),
  );
}
```

hint: Take the two locks in an order that does not depend on the direction of the move, such as by `id`.
hint: This lock is not reentrant: asking for it again while you hold it waits forever. Handle `from === to` apart.
why: One agreed order makes a circle of waiting impossible. The single-album case is the same deadlock with one task, and it hides until a user drags a photo onto the album it came from.
