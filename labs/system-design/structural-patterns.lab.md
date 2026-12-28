---
title: Wrap a vendor, order the layers and keep a tree's totals
minutes: 40
goal: Translate a foreign storage client, stack a cache and a permission check without leaking photos, and keep folder sizes without walking the tree.
---
The photo app is changing storage vendors, adding a cache, and showing a size beside every folder. All three are a matter of how objects are fitted together, and one of them can show Ben a photo that only Ana may see.

## code | adapter | Fit the new vendor to your interface
see: adapter

The new vendor's client never throws for a missing file. It answers with a status, and it carries bytes as base64 text. Your application speaks `PhotoStore`: bytes as an array of numbers, and `null` for a photo that does not exist.

Write `BlobPhotoStore`. Files go under `photos/<id>`. Status 200 is success, and 404 on a `get` means missing. **Any other status is an error and must be thrown.**

```ts setup
interface PhotoStore {
  save(id: string, bytes: number[]): Promise<void>;
  load(id: string): Promise<number[] | null>;
}
interface BlobClient {
  put(path: string, base64: string): Promise<{ status: number }>;
  get(path: string): Promise<{ status: number; base64?: string }>;
}
```

```ts starter
class BlobPhotoStore implements PhotoStore {
  private readonly client: BlobClient;
  constructor(client: BlobClient) {
    this.client = client;
  }

  async save(id: string, bytes: number[]) {
    await this.client.put(id, btoa(String.fromCharCode(...bytes)));
  }

  async load(id: string): Promise<number[] | null> {
    const reply = await this.client.get(id);
    return Array.from(atob(reply.base64 ?? ''), (c) => c.charCodeAt(0));
  }
}
```

```ts tests
function vendor(forced?: number) {
  const files = new Map<string, string>();
  const client: BlobClient = {
    async put(path, base64) {
      if (forced) return { status: forced };
      files.set(path, base64);
      return { status: 200 };
    },
    async get(path) {
      if (forced) return { status: forced };
      return files.has(path) ? { status: 200, base64: files.get(path) } : { status: 404 };
    },
  };
  return { files, client };
}
test('a saved photo comes back byte for byte', async () => {
  const store = new BlobPhotoStore(vendor().client);
  await store.save('p1', [0, 127, 255]);
  assert.deepEqual(await store.load('p1'), [0, 127, 255]);
  await store.save('empty', []);
  assert.deepEqual(await store.load('empty'), [], 'a file with no bytes in it exists: the status says so');
});
test('files are laid out under photos/', async () => {
  const v = vendor();
  await new BlobPhotoStore(v.client).save('p1', [1]);
  assert.deepEqual([...v.files.keys()], ['photos/p1']);
});
test('a missing photo is null, not an empty photo', async () => {
  assert.equal(await new BlobPhotoStore(vendor().client).load('nope'), null);
});
test('a failing vendor is not reported as a missing photo', async () => {
  const store = new BlobPhotoStore(vendor(503).client);
  await assert.rejects(() => store.load('p1'), undefined, 'a 503 on get must throw');
  await assert.rejects(() => store.save('p1', [1]), undefined, 'a 503 on put means nothing was stored');
});
test('every other status is an error too, not only the ones from 500 up', async () => {
  await assert.rejects(() => new BlobPhotoStore(vendor(403).client).load('p1'), undefined, 'a 403 on get must throw');
  await assert.rejects(() => new BlobPhotoStore(vendor(403).client).save('p1', [1]), undefined, 'a 403 on put must throw');
  await assert.rejects(() => new BlobPhotoStore(vendor(404).client).save('p1', [1]), undefined, 'a 404 means missing only on a get: on a put, nothing was stored');
});
```

```ts solution
class BlobPhotoStore implements PhotoStore {
  private readonly client: BlobClient;
  constructor(client: BlobClient) {
    this.client = client;
  }

  async save(id: string, bytes: number[]) {
    const reply = await this.client.put(`photos/${id}`, btoa(String.fromCharCode(...bytes)));
    if (reply.status !== 200) throw new Error(`could not save ${id}: ${reply.status}`);
  }

  async load(id: string): Promise<number[] | null> {
    const reply = await this.client.get(`photos/${id}`);
    if (reply.status === 404) return null;
    if (reply.status !== 200) throw new Error(`could not load ${id}: ${reply.status}`);
    return Array.from(atob(reply.base64 ?? ''), (c) => c.charCodeAt(0));
  }
}
```

```ts wrong | Turns every failure into a missing photo
class BlobPhotoStore implements PhotoStore {
  private readonly client: BlobClient;
  constructor(client: BlobClient) {
    this.client = client;
  }
  async save(id: string, bytes: number[]) {
    const reply = await this.client.put(`photos/${id}`, btoa(String.fromCharCode(...bytes)));
    if (reply.status !== 200) throw new Error('save failed');
  }
  async load(id: string): Promise<number[] | null> {
    const reply = await this.client.get(`photos/${id}`);
    if (reply.status !== 200) return null;
    return Array.from(atob(reply.base64 ?? ''), (c) => c.charCodeAt(0));
  }
}
```

```ts wrong | Treats only a status of 500 or more as a failure
class BlobPhotoStore implements PhotoStore {
  private readonly client: BlobClient;
  constructor(client: BlobClient) {
    this.client = client;
  }
  async save(id: string, bytes: number[]) {
    const reply = await this.client.put(`photos/${id}`, btoa(String.fromCharCode(...bytes)));
    if (reply.status >= 500) throw new Error('save failed');
  }
  async load(id: string): Promise<number[] | null> {
    const reply = await this.client.get(`photos/${id}`);
    if (reply.status === 404) return null;
    if (reply.status >= 500) throw new Error('load failed');
    return Array.from(atob(reply.base64 ?? ''), (c) => c.charCodeAt(0));
  }
}
```

hint: An adapter translates conventions as well as names. Here the vendor reports failure in a field you have to look at.
why: If an outage reads as "no such photo", the app may tell users their photos are gone, or a cleanup job may delete the records. One adapter is the one place to get this right.

## code | cache-order | Add a cache without opening a hole
see: proxy

`Guarded` refuses photos a user may not see. All users share one cache. Write `Caching`, a reader that remembers what `inner` returned, and `readerFor(user, disk, maySee, cache)`, which assembles the layers for one request.

- Two loads of the same photo, even at the same moment, reach the disk once.
- A failed load is not remembered.
- Nobody ever receives a photo that `maySee` refuses them, whoever loaded it first.

```ts setup
interface Reader { load(id: string): Promise<string | null> }
type MaySee = (user: string, id: string) => boolean;
class Guarded implements Reader {
  private readonly inner: Reader;
  private readonly user: string;
  private readonly maySee: MaySee;
  constructor(inner: Reader, user: string, maySee: MaySee) {
    this.inner = inner;
    this.user = user;
    this.maySee = maySee;
  }
  async load(id: string) {
    return this.maySee(this.user, id) ? this.inner.load(id) : null;
  }
}
type Cache = Map<string, Promise<string | null>>;
```

```ts starter
class Caching implements Reader {
  private readonly inner: Reader;
  private readonly cache: Cache;
  constructor(inner: Reader, cache: Cache) {
    this.inner = inner;
    this.cache = cache;
  }
  async load(id: string): Promise<string | null> {
    return this.inner.load(id);
  }
}

function readerFor(user: string, disk: Reader, maySee: MaySee, cache: Cache): Reader {
  return new Caching(new Guarded(disk, user, maySee), cache);
}
```

```ts tests
const maySee: MaySee = (user) => user !== 'ben';
function world(failures = 0) {
  const disk = {
    reads: 0,
    async load(id: string) {
      disk.reads += 1;
      const n = disk.reads;
      await Promise.resolve();
      if (n <= failures) throw new Error('disk timeout');
      return `bytes of ${id}`;
    },
  };
  const cache: Cache = new Map();
  return { disk, reader: (user: string) => readerFor(user, disk, maySee, cache) };
}
test('Ana reads her photo, and a second view costs no disk read', async () => {
  const w = world();
  assert.equal(await w.reader('ana').load('p1'), 'bytes of p1');
  assert.equal(await w.reader('ana').load('p1'), 'bytes of p1');
  assert.equal(w.disk.reads, 1);
});
test('two views at the same moment share one read', async () => {
  const w = world();
  await Promise.all([w.reader('ana').load('p1'), w.reader('ana').load('p1')]);
  assert.equal(w.disk.reads, 1);
});
test('Chi, who may see the photo too, is served from the same cache', async () => {
  const w = world();
  await w.reader('ana').load('p1');
  assert.equal(await w.reader('chi').load('p1'), 'bytes of p1');
  assert.equal(w.disk.reads, 1, 'one cache for all users means one read, not one for each user');
});
test('Ben gets nothing, even after Ana has warmed the cache', async () => {
  const w = world();
  await w.reader('ana').load('p1');
  assert.equal(await w.reader('ben').load('p1'), null, 'the cache handed Ben the photo of Ana');
});
test('Ben asking first does not hide the photo from Ana', async () => {
  const w = world();
  assert.equal(await w.reader('ben').load('p1'), null);
  assert.equal(await w.reader('ana').load('p1'), 'bytes of p1', 'the refusal of Ben was cached for everyone');
});
test('a failed read is tried again', async () => {
  const w = world(1);
  await assert.rejects(() => w.reader('ana').load('p1'));
  assert.equal(await w.reader('ana').load('p1'), 'bytes of p1');
});
test('a failed read of one photo leaves the others in the cache', async () => {
  const reads: string[] = [];
  const disk: Reader = { async load(id) { reads.push(id); if (id === 'broken') throw new Error('disk timeout'); return `bytes of ${id}`; } };
  const cache: Cache = new Map();
  const load = (id: string) => readerFor('ana', disk, maySee, cache).load(id);
  await load('p1');
  await assert.rejects(() => load('broken'));
  await load('p1');
  assert.deepEqual(reads, ['p1', 'broken'], 'forget the photo that failed, not the whole cache');
});
```

```ts solution
class Caching implements Reader {
  private readonly inner: Reader;
  private readonly cache: Cache;
  constructor(inner: Reader, cache: Cache) {
    this.inner = inner;
    this.cache = cache;
  }
  load(id: string): Promise<string | null> {
    let found = this.cache.get(id);
    if (!found) {
      found = this.inner.load(id).catch((error: unknown) => {
        this.cache.delete(id);
        throw error;
      });
      this.cache.set(id, found);
    }
    return found;
  }
}

function readerFor(user: string, disk: Reader, maySee: MaySee, cache: Cache): Reader {
  return new Guarded(new Caching(disk, cache), user, maySee);
}
```

```ts wrong | Caches outside the permission check
class Caching implements Reader {
  private readonly inner: Reader;
  private readonly cache: Cache;
  constructor(inner: Reader, cache: Cache) {
    this.inner = inner;
    this.cache = cache;
  }
  load(id: string): Promise<string | null> {
    let found = this.cache.get(id);
    if (!found) {
      found = this.inner.load(id).catch((error: unknown) => { this.cache.delete(id); throw error; });
      this.cache.set(id, found);
    }
    return found;
  }
}
function readerFor(user: string, disk: Reader, maySee: MaySee, cache: Cache): Reader {
  return new Caching(new Guarded(disk, user, maySee), cache);
}
```

```ts wrong | Orders the layers correctly and keeps failures in the cache
class Caching implements Reader {
  private readonly inner: Reader;
  private readonly cache: Cache;
  constructor(inner: Reader, cache: Cache) {
    this.inner = inner;
    this.cache = cache;
  }
  load(id: string): Promise<string | null> {
    const found = this.cache.get(id) ?? this.inner.load(id);
    this.cache.set(id, found);
    return found;
  }
}
function readerFor(user: string, disk: Reader, maySee: MaySee, cache: Cache): Reader {
  return new Guarded(new Caching(disk, cache), user, maySee);
}
```

```ts wrong | Keeps the cache outside and gives every user entries of their own
class Caching implements Reader {
  private readonly inner: Reader;
  private readonly cache: Cache;
  private readonly user: string;
  constructor(inner: Reader, cache: Cache, user: string) {
    this.inner = inner;
    this.cache = cache;
    this.user = user;
  }
  load(id: string): Promise<string | null> {
    const key = `${this.user}/${id}`;
    let found = this.cache.get(key);
    if (!found) {
      found = this.inner.load(id).catch((error: unknown) => { this.cache.delete(key); throw error; });
      this.cache.set(key, found);
    }
    return found;
  }
}
function readerFor(user: string, disk: Reader, maySee: MaySee, cache: Cache): Reader {
  return new Caching(new Guarded(disk, user, maySee), cache, user);
}
```

hint: Ask what each layer would see. A shared cache must sit where every request has not yet been decided, or behind the point where it is decided?
hint: Store the promise in the map at once. Attach a `catch` that deletes the entry and throws again.
why: With the check outside, every request is authorized and the cache only saves disk reads. The other order is the same two classes and the same lines of code, and it serves private photos to strangers.

## code | totals | Keep folder sizes without walking the tree
see: composite

A folder with a million photos cannot add them up on every page view. Give each `Folder` a stored total that `add` keeps up to date, **including in every folder above it**. `bytes()` must answer without asking any child. `add` throws, and changes nothing, when the item is already in a folder, or when a folder would end up inside itself or one of its own descendants.

```ts setup
interface Item {
  parent: Item | null;
  bytes(): number;
}
class Photo implements Item {
  parent: Item | null = null;
  asked = 0;
  private readonly size: number;
  constructor(size: number) {
    this.size = size;
  }
  bytes() { this.asked += 1; return this.size; }
}
```

```ts starter
class Folder implements Item {
  parent: Folder | null = null;
  private children: Item[] = [];

  add(item: Item): this {
    this.children.push(item);
    item.parent = this;
    return this;
  }

  bytes(): number {
    return this.children.reduce((sum, child) => sum + child.bytes(), 0);
  }
}
```

```ts tests
test('sizes add up through the tree', () => {
  const lisbon = new Folder().add(new Photo(4)).add(new Photo(8));
  const trips = new Folder().add(lisbon).add(new Photo(1));
  assert.deepEqual([lisbon.bytes(), trips.bytes(), new Folder().bytes()], [12, 13, 0]);
});
test('a photo added deep down updates every folder above', () => {
  const lisbon = new Folder();
  const trips = new Folder().add(lisbon);
  const root = new Folder().add(trips);
  lisbon.add(new Photo(5));
  assert.deepEqual([lisbon.bytes(), trips.bytes(), root.bytes()], [5, 5, 5]);
});
test('reading a size asks no child', () => {
  const photo = new Photo(3);
  const root = new Folder().add(new Folder().add(photo));
  const asked = photo.asked;
  for (let i = 0; i < 100; i += 1) root.bytes();
  assert.equal(photo.asked, asked, 'bytes() walked down to the photo');
});
test('a folder cannot go inside itself, or have two parents', () => {
  const a = new Folder();
  const b = new Folder();
  a.add(b);
  assert.throws(() => b.add(a));
  assert.throws(() => a.add(a));
  assert.throws(() => new Folder().add(b));
});
test('the check looks all the way up, and holds for photos too', () => {
  const top = new Folder();
  const middle = new Folder();
  const bottom = new Folder();
  top.add(middle);
  middle.add(bottom);
  // Reading top.parent a thousand times in one add means the code is walking in a circle: stop it.
  let parent: Folder | null = null;
  let reads = 0;
  Object.defineProperty(top, 'parent', {
    get() { reads += 1; if (reads > 1000) throw new Error('walking in a circle'); return parent; },
    set(value: Folder | null) { parent = value; },
  });
  assert.throws(() => bottom.add(top), undefined, 'top is two levels above bottom, not only one');
  assert.ok(reads <= 1000 && parent === null, 'top was put inside bottom, which is two levels below it');
  const photo = new Photo(6);
  top.add(photo);
  assert.throws(() => bottom.add(photo), undefined, 'this photo would be counted twice');
});
test('a refused add leaves every total as it was', () => {
  const top = new Folder();
  const inner = new Folder().add(new Photo(4));
  top.add(inner);
  try { inner.add(top); } catch { /* refused, as it should be */ }
  try { top.add(inner); } catch { /* refused, as it should be */ }
  assert.deepEqual([inner.bytes(), top.bytes()], [4, 4], 'check first, and only then change anything');
});
```

```ts solution
class Folder implements Item {
  parent: Folder | null = null;
  private total = 0;

  add(item: Item): this {
    for (let f: Folder | null = this; f; f = f.parent) {
      if (f === item) throw new Error('a folder cannot contain itself');
    }
    if (item.parent) throw new Error('already in a folder');
    item.parent = this;
    const size = item.bytes();
    for (let f: Folder | null = this; f; f = f.parent) f.total += size;
    return this;
  }

  bytes(): number {
    return this.total;
  }
}
```

```ts wrong | Updates only the folder the item went into
class Folder implements Item {
  parent: Folder | null = null;
  private total = 0;
  add(item: Item): this {
    for (let f: Folder | null = this; f; f = f.parent) if (f === item) throw new Error('cycle');
    if (item.parent) throw new Error('two parents');
    item.parent = this;
    this.total += item.bytes();
    return this;
  }
  bytes(): number { return this.total; }
}
```

```ts wrong | Looks for a cycle only one level up
class Folder implements Item {
  parent: Folder | null = null;
  private total = 0;
  add(item: Item): this {
    if (item === this || item === this.parent) throw new Error('cycle');
    if (item.parent) throw new Error('two parents');
    item.parent = this;
    const size = item.bytes();
    for (let f: Folder | null = this; f; f = f.parent) f.total += size;
    return this;
  }
  bytes(): number { return this.total; }
}
```

hint: Start at `this` and follow `parent` until it is `null`. That loop finds cycles and also updates totals.
hint: The size of what you add is `item.bytes()`, which for a folder is already a stored number.
why: A read now costs nothing and a write costs one step for each level. That trade is right for a page that is viewed far more often than it changes, and it brings a duty: every way of changing the tree, including removal and moves, must keep the totals right.

## sort | four-wrappers | Name the wrapper
see: choosing

Each of these classes holds another object and forwards to it. Name it by its interfaces and its purpose.

item: Implements your `PaymentGateway` and calls a vendor's SDK || Adapter || The interface in front differs from the one behind, and the job is translation.
item: A `Notifier` around a `Notifier` that records how long each send took || Decorator || Same interface, more behavior, and the call always goes ahead.
item: An `Image` that fetches its pixels only when first shown || Proxy || Same interface, and it controls when the real work happens.
item: `intake.accept(file)`, which scans, stores, makes a thumbnail and indexes || Facade || One new, simple call over several objects used in a set order.
item: A generated client whose methods call a service on another machine || Proxy || A local stand-in that controls where the call is carried out.

why: The code of all four looks the same. Say which interface faces the caller and why the wrapper exists, and the name follows.
