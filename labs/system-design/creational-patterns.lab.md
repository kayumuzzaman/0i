---
title: Create things once, completely and independently
minutes: 35
goal: Share one slow connection safely, even when it fails, build a query that can never become invalid, and copy a preset without tying it to the original.
---
Most objects in the photo app can simply be made at startup and passed in. Three cannot: a database pool that takes time to open, a search query assembled from whatever the user typed, and an editing preset copied from another one. Each has a trap.

## code | once | Open the pool once, and try again after a failure
see: async-singleton

Write `once(create)`. It returns a function that gives back the result of the asynchronous `create`.

- Calls that overlap, and all later calls, share **one** run of `create`.
- If `create` fails, everyone waiting gets the error, and the **next** call runs `create` again.

```ts starter
function once<T>(create: () => Promise<T>): () => Promise<T> {
  let value: T | undefined;
  return async () => {
    if (value === undefined) value = await create();
    return value;
  };
}
```

```ts tests
const tick = () => Promise.resolve().then(() => {});
function database(failures = 0) {
  const db = {
    opened: 0,
    connect: async () => {
      db.opened += 1;
      const n = db.opened;
      await tick();
      if (n <= failures) throw new Error('connection refused');
      return { id: n };
    },
  };
  return db;
}
test('two requests at the same moment open one pool', async () => {
  const db = database();
  const pool = once(db.connect);
  const [a, b] = await Promise.all([pool(), pool()]);
  assert.equal(db.opened, 1, 'pools opened');
  assert.equal(a, b);
  assert.equal(await pool(), a, 'a later call should get the same pool');
});
test('everyone waiting sees a failure', async () => {
  const db = database(1);
  const pool = once(db.connect);
  const results = await Promise.allSettled([pool(), pool()]);
  assert.deepEqual(results.map((r) => r.status), ['rejected', 'rejected']);
  assert.equal(db.opened, 1);
});
test('the next call after a failure tries again', async () => {
  const db = database(1);
  const pool = once(db.connect);
  await assert.rejects(() => pool());
  const second = await pool();
  assert.equal(second.id, 2);
  assert.equal(await pool(), second);
  assert.equal(db.opened, 2);
});
test('a create that gives back nothing still runs once', async () => {
  let runs = 0;
  const migrate = once(async () => { runs += 1; });
  await migrate();
  await migrate();
  assert.equal(runs, 1, 'do not use the value to decide whether create has run: undefined is a result too');
});
```

```ts solution
function once<T>(create: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () => {
    pending ??= create().catch((error: unknown) => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
}
```

```ts wrong | Remembers the promise, failures included
function once<T>(create: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () => (pending ??= create());
}
```

```ts wrong | Remembers the result only after waiting for it
function once<T>(create: () => Promise<T>): () => Promise<T> {
  let value: T | undefined;
  return async () => {
    value ??= await create();
    return value;
  };
}
```

```ts wrong | Shares the run in progress and then judges by the value whether it happened
function once<T>(create: () => Promise<T>): () => Promise<T> {
  let value: T | undefined;
  let running: Promise<T> | undefined;
  return async () => {
    if (value !== undefined) return value;
    running ??= create();
    try {
      value = await running;
      return value;
    } finally {
      running = undefined;
    }
  };
}
```

hint: Store the promise the moment `create` is called, without awaiting it.
hint: Attach a `catch` to that promise which forgets it and throws the error again.
why: Storing the promise closes the gap between "not started" and "finished". Forgetting a failed one matters just as much: without it, a database that was down for one second at startup leaves the process broken until someone restarts it.

## code | query | Build a query that stays valid
see: builder

Write `searchQuery(options)`. Defaults: `tags` empty, `limit` 50. `limit` must be from 1 to 200, and `from` must not be after `to`. Throw when a rule is broken.

The result must be frozen, its `tags` too, and nothing may be able to change it afterward: not the arrays and dates the caller passed in, and not anything reached through the query itself. That is why the query keeps each date as a number, milliseconds since 1970, and not as a `Date`.

```ts setup
type Options = { owner: string; from?: Date; to?: Date; tags?: string[]; limit?: number };
type Query = Readonly<{ owner: string; from: number | null; to: number | null; tags: readonly string[]; limit: number }>;
```

```ts starter
function searchQuery(options: Options): Query {
  return { from: null, to: null, tags: [], limit: 50, ...options } as unknown as Query;
}
```

```ts tests
const may = (day: number) => new Date(Date.UTC(2026, 4, day));
test('left-out options get their defaults', () => {
  assert.deepEqual(searchQuery({ owner: 'ana' }), { owner: 'ana', from: null, to: null, tags: [], limit: 50 });
});
test('invalid choices are refused', () => {
  assert.throws(() => searchQuery({ owner: 'ana', limit: 10_000 }));
  assert.throws(() => searchQuery({ owner: 'ana', limit: 0 }));
  assert.throws(() => searchQuery({ owner: 'ana', from: may(31), to: may(1) }));
});
test('the result and its tags are frozen', () => {
  const q = searchQuery({ owner: 'ana', tags: ['lisbon'] });
  assert.ok(Object.isFrozen(q) && Object.isFrozen(q.tags), 'something can still be written to');
});
test('adding to the array you passed in does not change the query', () => {
  const tags = ['lisbon'];
  const q = searchQuery({ owner: 'ana', tags });
  tags.push('porto');
  assert.deepEqual([...q.tags], ['lisbon']);
});
test('the dates are kept as numbers, which nothing can move', () => {
  const from = may(1);
  const q = searchQuery({ owner: 'ana', from, to: may(31) });
  assert.equal(q.from, Date.UTC(2026, 4, 1), 'from should be milliseconds: a Date inside a frozen object can still be moved with setTime');
  assert.equal(q.to, Date.UTC(2026, 4, 31), 'to should be milliseconds: a Date inside a frozen object can still be moved with setTime');
  from.setUTCFullYear(2030);
  assert.equal(q.from, Date.UTC(2026, 4, 1), 'changing the Date you passed in changed the query');
});
test('the edges of both rules are allowed', () => {
  assert.equal(searchQuery({ owner: 'ana', limit: 1 }).limit, 1);
  assert.equal(searchQuery({ owner: 'ana', limit: 200 }).limit, 200);
  const day = searchQuery({ owner: 'ana', from: may(1), to: may(1) });
  assert.equal(day.from, day.to, 'from may equal to: it must only not be after it');
});
```

```ts solution
function searchQuery(options: Options): Query {
  const limit = options.limit ?? 50;
  const from = options.from ? options.from.getTime() : null;
  const to = options.to ? options.to.getTime() : null;
  if (limit < 1 || limit > 200) throw new Error('the limit must be between 1 and 200');
  if (from !== null && to !== null && from > to) throw new Error('the start date is after the end date');
  return Object.freeze({ owner: options.owner, from, to, limit, tags: Object.freeze([...(options.tags ?? [])]) });
}
```

```ts wrong | Freezes the object and shares what is inside it
function searchQuery(options: Options): Query {
  const q = { owner: options.owner, from: options.from?.getTime() ?? null, to: options.to?.getTime() ?? null, tags: options.tags ?? [], limit: options.limit ?? 50 };
  if (q.limit < 1 || q.limit > 200) throw new Error('limit');
  if (q.from !== null && q.to !== null && q.from > q.to) throw new Error('range');
  Object.freeze(q.tags);
  return Object.freeze(q);
}
```

```ts wrong | Copies each Date, and a copied Date can still be moved through the query
function searchQuery(options: Options): Query {
  const from = options.from ? new Date(options.from) : null;
  const to = options.to ? new Date(options.to) : null;
  const q = { owner: options.owner, from, to, tags: Object.freeze([...(options.tags ?? [])]), limit: options.limit ?? 50 };
  if (q.limit < 1 || q.limit > 200) throw new Error('limit');
  if (q.from && q.to && q.from > q.to) throw new Error('range');
  return Object.freeze(q) as unknown as Query;
}
```

```ts wrong | Converts the first date and keeps the second as a Date
function searchQuery(options: Options): Query {
  const q = { owner: options.owner, from: options.from?.getTime() ?? null, to: options.to ?? null, tags: Object.freeze([...(options.tags ?? [])]), limit: options.limit ?? 50 };
  if (q.limit < 1 || q.limit > 200) throw new Error('limit');
  if (q.from !== null && q.to && q.from > q.to.getTime()) throw new Error('range');
  return Object.freeze(q) as unknown as Query;
}
```

hint: Convert first, then check the converted values, then freeze.
hint: `Object.freeze` is shallow and does nothing to what a `Date` holds: `q.from.setTime(...)` still works on a frozen query. `date.getTime()` gives a number, which cannot change.
why: Checking once is enough only if nothing can change afterward. A shared array, or any Date at all, is a back door into an object that looks frozen.

## code | preset | Clone a preset with its filters
see: prototype

A preset now has a list of filters, each with its own `amount`. Write `clone(name)`: a new `Preset` with that name, whose crop and filters can be changed without touching the original. It must still be a `Preset`, with its methods.

```ts setup
type Filter = { kind: string; amount: number };
```

```ts starter
class Preset {
  name: string;
  crop: { width: number; height: number };
  filters: Filter[];
  constructor(name: string, crop: { width: number; height: number }, filters: Filter[]) {
    this.name = name;
    this.crop = crop;
    this.filters = filters;
  }

  clone(name: string): Preset {
    return new Preset(name, this.crop, this.filters);
  }

  describe(): string {
    return `${this.name}: ${this.crop.width}x${this.crop.height}, ${this.filters.map((f) => `${f.kind} ${f.amount}`).join(', ')}`;
  }
}
```

```ts tests
const portrait = () => new Preset('Portrait', { width: 1080, height: 1350 }, [{ kind: 'warm', amount: 3 }]);
test('the clone is a Preset with the new name', () => {
  const copy = portrait().clone('Story');
  assert.ok(copy instanceof Preset, 'the methods were lost');
  assert.equal(copy.describe(), 'Story: 1080x1350, warm 3');
});
test('changing the crop and adding a filter leave the original alone', () => {
  const original = portrait();
  const copy = original.clone('Story');
  copy.crop.height = 1920;
  copy.filters.push({ kind: 'grain', amount: 1 });
  assert.equal(original.describe(), 'Portrait: 1080x1350, warm 3');
});
test('turning up one filter leaves the original alone', () => {
  const original = portrait();
  original.clone('Story').filters[0].amount = 9;
  assert.equal(original.filters[0].amount, 3, 'the two presets share a filter object');
});
```

```ts solution
class Preset {
  name: string;
  crop: { width: number; height: number };
  filters: Filter[];
  constructor(name: string, crop: { width: number; height: number }, filters: Filter[]) {
    this.name = name;
    this.crop = crop;
    this.filters = filters;
  }

  clone(name: string): Preset {
    return new Preset(name, { ...this.crop }, this.filters.map((f) => ({ ...f })));
  }

  describe(): string {
    return `${this.name}: ${this.crop.width}x${this.crop.height}, ${this.filters.map((f) => `${f.kind} ${f.amount}`).join(', ')}`;
  }
}
```

```ts wrong | Copies the array and shares the filters inside it
class Preset {
  name: string;
  crop: { width: number; height: number };
  filters: Filter[];
  constructor(name: string, crop: { width: number; height: number }, filters: Filter[]) {
    this.name = name;
    this.crop = crop;
    this.filters = filters;
  }
  clone(name: string): Preset { return new Preset(name, { ...this.crop }, [...this.filters]); }
  describe(): string {
    return `${this.name}: ${this.crop.width}x${this.crop.height}, ${this.filters.map((f) => `${f.kind} ${f.amount}`).join(', ')}`;
  }
}
```

```ts wrong | Uses structuredClone on the whole instance
class Preset {
  name: string;
  crop: { width: number; height: number };
  filters: Filter[];
  constructor(name: string, crop: { width: number; height: number }, filters: Filter[]) {
    this.name = name;
    this.crop = crop;
    this.filters = filters;
  }
  clone(name: string): Preset { return Object.assign(structuredClone(this), { name }) as Preset; }
  describe(): string {
    return `${this.name}: ${this.crop.width}x${this.crop.height}, ${this.filters.map((f) => `${f.kind} ${f.amount}`).join(', ')}`;
  }
}
```

hint: Every level you might change needs a new container: the crop, the array, and each filter.
hint: `structuredClone` is fine for the plain parts, `this.crop` and `this.filters`. Pass the results to `new Preset`.
why: A copy is independent only as far down as it was copied. The class is the right place for this, because when someone adds a nested field, `clone` is in the same file.

## sort | which-pattern | Pick the pattern, or none
see: wiring

For each need in the photo app, pick the lightest thing that solves it.

item: The thumbnail code to use depends on the type of the file that arrives || Factory || Which class to create is known only at run time.
item: On a laptop the store and the queue must both be local, in the cloud both cloud || Abstract factory || Several products must come from one matching family.
item: A search whose filters are added by several screens before it runs || Builder || Choices accumulate across different pieces of code.
item: One mail client for the whole process, known at startup || Create it at startup and pass it in || One instance is needed, and global access is not.
item: A user record created from a name and an email, one class only || A constructor, no pattern || There is no choice to hide.

why: A pattern is an answer to a problem. Most objects have none of these problems, and a few lines near the entry point create them.
