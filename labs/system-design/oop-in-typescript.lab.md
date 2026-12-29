---
title: Repair three designs inside the photos service
minutes: 40
goal: Make a class that cannot break its own rules, replace a fragile subclass with composition, and combine behaviors from small wrappers.
---
The photos service has grown, and three of its classes are causing trouble. One lets callers break it, one counts wrongly because of what it extends, and the third does not exist yet because nobody wants to write a class for every combination.

## code | guard-album | Make the album keep its rules
see: encapsulation

An album holds at most `limit` photos, holds no photo twice, and if it has any photos, exactly one of them is its cover. The class below states those rules and enforces none of them for long.

Fix it. Keep `add(id)`, `remove(id)`, `setCover(id)`, the getter `cover` and `list()`. `add` of a photo already there does nothing, and `remove` of one that is not there does nothing either. `add` to a full album and `setCover` of a photo that is not there throw. The first photo becomes the cover, and when the cover is removed another photo takes its place.

```ts starter
class Album {
  private photos: string[] = [];
  private coverId: string | null = null;

  readonly limit: number;
  constructor(limit = 1000) {
    this.limit = limit;
  }

  add(id: string) {
    this.photos.push(id);
    if (!this.coverId) this.coverId = id;
  }

  remove(id: string) {
    this.photos.splice(this.photos.indexOf(id), 1);
  }

  setCover(id: string) {
    this.coverId = id;
  }

  get cover(): string | null {
    return this.coverId;
  }

  list(): string[] {
    return this.photos;
  }
}
```

```ts tests
const album = (...ids: string[]) => {
  const a = new Album(3);
  for (const id of ids) a.add(id);
  return a;
};
test('the first photo becomes the cover, and the cover can be changed', () => {
  const a = album('p1', 'p2');
  assert.equal(a.cover, 'p1');
  a.setCover('p2');
  assert.equal(a.cover, 'p2');
});
test('removing the cover picks another photo, and an empty album has none', () => {
  const a = album('p1', 'p2');
  a.remove('p1');
  assert.equal(a.cover, 'p2');
  a.remove('p2');
  assert.equal(a.cover, null);
});
test('removing a photo that is not there changes nothing', () => {
  const a = album('p1', 'p2');
  a.remove('p9');
  assert.deepEqual([...a.list()], ['p1', 'p2']);
});
test('a full album refuses a new photo and ignores a repeated one', () => {
  const a = album('p1', 'p2', 'p3');
  assert.throws(() => a.add('p4'));
  a.add('p2');
  assert.deepEqual([...a.list()], ['p1', 'p2', 'p3']);
});
test('the cover must be a photo in the album', () => {
  const a = album('p1');
  assert.throws(() => a.setCover('p9'));
  assert.equal(a.cover, 'p1', 'a refused request must not change anything');
});
test('emptying the list you were given does not empty the album', () => {
  const a = album('p1', 'p2');
  const list = a.list() as string[];
  try {
    list.length = 0;
  } catch {
    // a frozen copy is fine too
  }
  assert.deepEqual([...a.list()], ['p1', 'p2']);
});
```

```ts solution
class Album {
  private readonly photos = new Set<string>();
  private coverId: string | null = null;

  readonly limit: number;
  constructor(limit = 1000) {
    this.limit = limit;
  }

  add(id: string) {
    if (this.photos.has(id)) return;
    if (this.photos.size >= this.limit) throw new Error('the album is full');
    this.photos.add(id);
    this.coverId ??= id;
  }

  remove(id: string) {
    if (!this.photos.delete(id)) return;
    if (this.coverId === id) this.coverId = this.photos.values().next().value ?? null;
  }

  setCover(id: string) {
    if (!this.photos.has(id)) throw new Error('not in the album');
    this.coverId = id;
  }

  get cover(): string | null {
    return this.coverId;
  }

  list(): string[] {
    return [...this.photos];
  }
}
```

```ts wrong | Guards every method and then hands out the private collection
class Album {
  private photos: string[] = [];
  private coverId: string | null = null;
  readonly limit: number;
  constructor(limit = 1000) {
    this.limit = limit;
  }
  add(id: string) {
    if (this.photos.includes(id)) return;
    if (this.photos.length >= this.limit) throw new Error('full');
    this.photos.push(id);
    this.coverId ??= id;
  }
  remove(id: string) {
    if (!this.photos.includes(id)) return;
    this.photos.splice(this.photos.indexOf(id), 1);
    if (this.coverId === id) this.coverId = this.photos[0] ?? null;
  }
  setCover(id: string) {
    if (!this.photos.includes(id)) throw new Error('not here');
    this.coverId = id;
  }
  get cover(): string | null { return this.coverId; }
  list(): string[] { return this.photos; }
}
```

```ts wrong | Deletes the cover photo and leaves the cover pointing at it
class Album {
  private readonly photos = new Set<string>();
  private coverId: string | null = null;
  readonly limit: number;
  constructor(limit = 1000) {
    this.limit = limit;
  }
  add(id: string) {
    if (this.photos.has(id)) return;
    if (this.photos.size >= this.limit) throw new Error('full');
    this.photos.add(id);
    this.coverId ??= id;
  }
  remove(id: string) { this.photos.delete(id); }
  setCover(id: string) {
    if (!this.photos.has(id)) throw new Error('not here');
    this.coverId = id;
  }
  get cover(): string | null { return this.coverId; }
  list(): string[] { return [...this.photos]; }
}
```

hint: A `Set` refuses duplicates by itself and keeps the order photos were added.
hint: `splice(-1, 1)` removes the last photo. That is what `indexOf` of a missing id does to you.
hint: Return `[...this.photos]`, never the collection itself.
why: Each rule now lives in the one class that can see every change. The bug from the chapter, a cover pointing at a photo that is gone, can no longer be written by a caller, only by the author of this file.

## code | meter | Count uploaded bytes without inheriting
see: inheritance

`DiskStore.saveMany` happens to be built on `save`, so the subclass below counts every file twice in one call. A second store, `BulkStore`, writes a batch directly, so fixing the count inside the subclass would break there.

Write the class `Metered` instead. It takes **any** `Store`, is itself a `Store`, passes every call on, and keeps `bytes`, the total length of everything saved.

```ts setup
type File = { id: string; size: number };
interface Store {
  save(file: File): void;
  saveMany(files: File[]): void;
  has(id: string): boolean;
}
class DiskStore implements Store {
  protected readonly ids = new Set<string>();
  save(file: File) { this.ids.add(file.id); }
  saveMany(files: File[]) { for (const f of files) this.save(f); }
  has(id: string) { return this.ids.has(id); }
}
class BulkStore implements Store {
  private readonly ids = new Set<string>();
  save(file: File) { this.ids.add(file.id); }
  saveMany(files: File[]) { for (const f of files) this.ids.add(f.id); }
  has(id: string) { return this.ids.has(id); }
}
```

```ts starter
class Metered extends DiskStore {
  bytes = 0;
  override save(file: File) {
    this.bytes += file.size;
    super.save(file);
  }
  override saveMany(files: File[]) {
    for (const f of files) this.bytes += f.size;
    super.saveMany(files);
  }
}
```

```ts tests
const files = [{ id: 'a', size: 100 }, { id: 'b', size: 20 }, { id: 'c', size: 3 }];
const Make = Metered as unknown as new (inner: Store) => Metered;
test('a batch is counted once over a store that saves one at a time', () => {
  const inner = new DiskStore();
  const metered = new Make(inner);
  metered.saveMany(files);
  assert.equal(metered.bytes, 123);
  assert.ok(inner.has('a') && inner.has('c'), 'the files never reached the store you were given');
});
test('a batch is counted once over a store that writes in bulk', () => {
  const inner = new BulkStore();
  const metered = new Make(inner);
  metered.saveMany(files);
  metered.save({ id: 'd', size: 7 });
  assert.equal(metered.bytes, 130);
  assert.ok(inner.has('d') && inner.has('b'), 'the files never reached the store you were given');
});
test('has asks the wrapped store', () => {
  const inner = new BulkStore();
  inner.save({ id: 'old', size: 1 });
  assert.equal(new Make(inner).has('old'), true);
});
test('a batch reaches the wrapped store as one batch', () => {
  const calls: string[] = [];
  const inner: Store = {
    save: () => { calls.push('save'); },
    saveMany: (batch) => { calls.push(`saveMany of ${batch.length}`); },
    has: () => false,
  };
  const metered = new Make(inner);
  metered.saveMany(files);
  assert.deepEqual(calls, ['saveMany of 3'], 'pass the call on as it came: a store that writes in bulk is there to be used in bulk');
  assert.equal(metered.bytes, 123);
});
```

```ts solution
class Metered implements Store {
  bytes = 0;
  private readonly inner: Store;
  constructor(inner: Store) {
    this.inner = inner;
  }
  save(file: File) {
    this.bytes += file.size;
    this.inner.save(file);
  }
  saveMany(files: File[]) {
    for (const f of files) this.bytes += f.size;
    this.inner.saveMany(files);
  }
  has(id: string) {
    return this.inner.has(id);
  }
}
```

```ts wrong | Keeps the subclass and stops counting in saveMany
class Metered extends DiskStore {
  bytes = 0;
  override save(file: File) {
    this.bytes += file.size;
    super.save(file);
  }
}
```

```ts wrong | Wraps the store but turns a batch into single saves and counts both
class Metered implements Store {
  bytes = 0;
  private readonly inner: Store;
  constructor(inner: Store) {
    this.inner = inner;
  }
  save(file: File) { this.bytes += file.size; this.inner.save(file); }
  saveMany(files: File[]) {
    for (const f of files) { this.bytes += f.size; this.save(f); }
  }
  has(id: string) { return this.inner.has(id); }
}
```

```ts wrong | Counts correctly but breaks every batch into single saves
class Metered implements Store {
  bytes = 0;
  private readonly inner: Store;
  constructor(inner: Store) {
    this.inner = inner;
  }
  save(file: File) { this.bytes += file.size; this.inner.save(file); }
  saveMany(files: File[]) { for (const f of files) this.save(f); }
  has(id: string) { return this.inner.has(id); }
}
```

hint: A field `private readonly inner: Store`, set in the constructor, keeps a reference. No `extends` is needed.
hint: In `saveMany`, call `this.inner.saveMany`. What it does inside cannot call back into your class.
why: The wrapper sees only the public methods of what it holds, so nothing the store does internally can reach your counter. It also works for every store, including ones written next year.

## code | wrappers | Combine retrying and logging
see: composition

Sending sometimes fails. Write two wrappers, each a `Notifier` that holds another `Notifier`.

`Retrying(inner, attempts)` calls `inner.send` until it does not throw, at most `attempts` times in total. If all fail, the last error comes out. `Logging(inner, lines)` calls `inner.send` and then pushes `ok <text>` to `lines`. If the send throws, it pushes `failed <text>` and lets the error out.

```ts setup
interface Notifier { send(text: string): void }
class Flaky implements Notifier {
  calls = 0;
  private readonly failures: number;
  constructor(failures: number) {
    this.failures = failures;
  }
  send(text: string) {
    this.calls += 1;
    if (this.calls <= this.failures) throw new Error(`attempt ${this.calls} failed for ${text}`);
  }
}
```

```ts starter
class Retrying implements Notifier {
  private readonly inner: Notifier;
  private readonly attempts: number;
  constructor(inner: Notifier, attempts: number) {
    this.inner = inner;
    this.attempts = attempts;
  }
  send(text: string) {
    this.inner.send(text);
  }
}

class Logging implements Notifier {
  private readonly inner: Notifier;
  private readonly lines: string[];
  constructor(inner: Notifier, lines: string[]) {
    this.inner = inner;
    this.lines = lines;
  }
  send(text: string) {
    this.inner.send(text);
  }
}
```

```ts tests
test('two failures and then success within three attempts', () => {
  const email = new Flaky(2);
  new Retrying(email, 3).send('hi');
  assert.equal(email.calls, 3);
});
test('a send that works is sent once', () => {
  const email = new Flaky(0);
  new Retrying(email, 3).send('hi');
  assert.equal(email.calls, 1, 'the message went out more than once');
});
test('after the last attempt the error comes out', () => {
  const email = new Flaky(9);
  assert.throws(() => new Retrying(email, 3).send('hi'), /attempt 3/);
  assert.equal(email.calls, 3);
});
test('logging outside retrying records one line for the message', () => {
  const lines: string[] = [];
  new Logging(new Retrying(new Flaky(2), 3), lines).send('hi');
  assert.deepEqual(lines, ['ok hi']);
});
test('logging inside retrying records every attempt', () => {
  const lines: string[] = [];
  new Retrying(new Logging(new Flaky(2), lines), 3).send('hi');
  assert.deepEqual(lines, ['failed hi', 'failed hi', 'ok hi']);
});
```

```ts solution
class Retrying implements Notifier {
  private readonly inner: Notifier;
  private readonly attempts: number;
  constructor(inner: Notifier, attempts: number) {
    this.inner = inner;
    this.attempts = attempts;
  }
  send(text: string) {
    for (let i = 1; ; i += 1) {
      try {
        return this.inner.send(text);
      } catch (error) {
        if (i >= this.attempts) throw error;
      }
    }
  }
}

class Logging implements Notifier {
  private readonly inner: Notifier;
  private readonly lines: string[];
  constructor(inner: Notifier, lines: string[]) {
    this.inner = inner;
    this.lines = lines;
  }
  send(text: string) {
    try {
      this.inner.send(text);
    } catch (error) {
      this.lines.push(`failed ${text}`);
      throw error;
    }
    this.lines.push(`ok ${text}`);
  }
}
```

```ts wrong | Retries even after a success
class Retrying implements Notifier {
  private readonly inner: Notifier;
  private readonly attempts: number;
  constructor(inner: Notifier, attempts: number) {
    this.inner = inner;
    this.attempts = attempts;
  }
  send(text: string) {
    let last: unknown;
    for (let i = 0; i < this.attempts; i += 1) {
      try { this.inner.send(text); last = undefined; } catch (error) { last = error; }
    }
    if (last) throw last;
  }
}
class Logging implements Notifier {
  private readonly inner: Notifier;
  private readonly lines: string[];
  constructor(inner: Notifier, lines: string[]) {
    this.inner = inner;
    this.lines = lines;
  }
  send(text: string) {
    try { this.inner.send(text); } catch (error) { this.lines.push(`failed ${text}`); throw error; }
    this.lines.push(`ok ${text}`);
  }
}
```

```ts wrong | Swallows the error once the attempts run out
class Retrying implements Notifier {
  private readonly inner: Notifier;
  private readonly attempts: number;
  constructor(inner: Notifier, attempts: number) {
    this.inner = inner;
    this.attempts = attempts;
  }
  send(text: string) {
    for (let i = 0; i < this.attempts; i += 1) {
      try { return this.inner.send(text); } catch {}
    }
  }
}
class Logging implements Notifier {
  private readonly inner: Notifier;
  private readonly lines: string[];
  constructor(inner: Notifier, lines: string[]) {
    this.inner = inner;
    this.lines = lines;
  }
  send(text: string) {
    try { this.inner.send(text); } catch (error) { this.lines.push(`failed ${text}`); throw error; }
    this.lines.push(`ok ${text}`);
  }
}
```

hint: A `for` loop with `try` inside: `return` as soon as a send works.
hint: `Logging` needs `catch`, a line, then `throw error` again, so that whatever wraps it still sees the failure.
why: Neither class knows the other exists, yet the order you nest them in chooses between two behaviors: one line for each message, or one for each attempt. With subclasses that choice would have been two more classes.

## sort | which-tool | Classes or a union
see: unions

For each part of the photo app, choose the tool the chapter would reach for.

item: Payment providers, with more added each year || Classes behind an interface || They act and hold connections, and new kinds arrive often.
item: Messages read from a queue, which new reports keep summarizing in new ways || A union and functions || They are data, and new operations arrive often: each is one new function.
item: Places to keep files: disk, memory, object storage || Classes behind an interface || They do things and hold resources, and callers should not care which they have.
item: The nodes of a parsed search query: word, and, or, not || A union and functions || A tree of data with a fixed set of kinds that several functions walk.
item: The result of an upload: stored, too large, or duplicate || A union and functions || A value that is something. The `never` check makes every reader handle all three.
item: Channels that deliver a notification || Classes behind an interface || Each does its sending its own way, and a new channel should be one new class.

why: Ask what will be added. New kinds favor classes, because nothing else is edited. New operations favor a union, because the compiler lists every place when a kind does arrive.

## number | count-classes | How fast combinations grow
see: composition

Notifications go over 4 channels. Each can be retried, logged and rate-limited, each independently on or off.

field: Classes with a subclass for every combination || 32 || 0 || classes
field: Classes with one for each channel and one wrapper for each behavior || 7 || 0 || classes

hint: Three switches give 2 × 2 × 2 combinations for each channel.
why: A fourth behavior takes the first number to 64 and the second to 8. That is the difference between a product and a sum.
