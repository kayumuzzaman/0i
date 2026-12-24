---
title: Cache without lying to anyone
minutes: 50
goal: Repair a cache-aside class with four planted bugs, close the race that leaves a stale value behind, and serve a popular key through its expiry with one query.
---
A cache makes a correct system subtly wrong in ways that no error message shows. In this lab the database counts its queries and a second user turns up at the worst moment, so the mistakes become visible.

## code | aside | Find four bugs in cache-aside
see: aside

`Photos` caches photo pages in English (`en`) and Bangla (`bn`). It has four bugs, one for each rule below that it breaks:

- a page is served only in the language that was asked for
- entries live 300 to 360 seconds, chosen at random, so that entries created together do not expire together
- "not found" is remembered too, for at most 60 seconds
- after `rename`, no reader gets the old caption from the cache, even if someone reads **while** the database is being written

`cache.set(key, value, seconds)` stores text, and `cache.get` returns `null` on a miss. `random()` gives a number from 0 up to 1.

```ts setup
type Lang = 'en' | 'bn';
const LANGS: Lang[] = ['en', 'bn'];
interface Page { id: number; text: string }
class Cache {
  now = 0;
  entries = new Map<string, { value: string; until: number }>();
  async get(key: string): Promise<string | null> { const e = this.entries.get(key); return e && e.until > this.now ? e.value : null; }
  async set(key: string, value: string, seconds = Infinity) { this.entries.set(key, { value, until: this.now + seconds }); }
  async del(key: string) { this.entries.delete(key); }
}
class Database {
  queries = 0;
  duringUpdate: () => Promise<unknown> = async () => {};
  private captions = new Map<number, string>(Array.from({ length: 500 }, (_, i) => [i + 1, `Photo ${i + 1}`]));
  async page(id: number, lang: Lang): Promise<Page | null> {
    this.queries += 1;
    const caption = this.captions.get(id);
    return caption === undefined ? null : { id, text: `${lang}: ${caption}` };
  }
  async setCaption(id: number, caption: string) { await this.duringUpdate(); this.captions.set(id, caption); }
}
```

```ts starter
class Photos {
  constructor(private cache: Cache, private db: Database, private random: () => number) {}

  async get(id: number, lang: Lang): Promise<Page | null> {
    const key = `photo:v1:${id}`;
    const cached = await this.cache.get(key);
    if (cached !== null) return JSON.parse(cached);
    const page = await this.db.page(id, lang);
    if (page) await this.cache.set(key, JSON.stringify(page), 300);
    return page;
  }

  async rename(id: number, caption: string): Promise<void> {
    await this.cache.del(`photo:v1:${id}`);
    await this.db.setCaption(id, caption);
  }
}
```

```ts tests
const app = () => { const cache = new Cache(); const db = new Database(); return { cache, db, photos: new Photos(cache, db, seeded(3)) }; };
test('the second read does not ask the database', async () => {
  const { db, photos } = app();
  await photos.get(7, 'en');
  assert.equal((await photos.get(7, 'en'))?.text, 'en: Photo 7');
  assert.equal(db.queries, 1, 'queries for two reads');
});
test('a Bangla reader does not get the English page', async () => {
  const { photos } = app();
  await photos.get(7, 'en');
  assert.equal((await photos.get(7, 'bn'))?.text, 'bn: Photo 7');
});
test('500 pages loaded together do not expire together', async () => {
  const { cache, photos } = app();
  for (let id = 1; id <= 500; id += 1) await photos.get(id, 'en');
  const ends = [...cache.entries.values()].map((e) => e.until);
  assert.ok(ends.every((t) => t >= 300 && t <= 360), `lifetimes run from ${Math.min(...ends)} to ${Math.max(...ends)} seconds`);
  const perSecond = new Map<number, number>();
  for (const t of ends) perSecond.set(Math.floor(t), (perSecond.get(Math.floor(t)) ?? 0) + 1);
  assert.ok(Math.max(...perSecond.values()) < 50, `${Math.max(...perSecond.values())} entries expire in the same second, and the database gets all of those reads at once`);
});
test('a photo that does not exist costs one query, not one per request', async () => {
  const { cache, db, photos } = app();
  for (let i = 0; i < 100; i += 1) assert.equal(await photos.get(999, 'en'), null);
  assert.equal(db.queries, 1, 'queries for 100 requests');
  cache.now = 61;
  await photos.get(999, 'en');
  assert.equal(db.queries, 2, 'after a minute it looks again, because the photo may exist by now');
});
test('after a rename nobody gets the old caption, in any language', async () => {
  const { db, photos } = app();
  for (const lang of LANGS) await photos.get(7, lang);
  db.duringUpdate = () => photos.get(7, 'en'); // a reader arrives before the write has landed
  await photos.rename(7, 'Harbor');
  for (const lang of LANGS) assert.equal((await photos.get(7, lang))?.text, `${lang}: Harbor`);
});
```

```ts solution
class Photos {
  constructor(private cache: Cache, private db: Database, private random: () => number) {}

  private key(id: number, lang: Lang) { return `photo:v1:${id}:${lang}`; }

  async get(id: number, lang: Lang): Promise<Page | null> {
    const key = this.key(id, lang);
    const cached = await this.cache.get(key);
    if (cached !== null) return JSON.parse(cached);
    const page = await this.db.page(id, lang);
    await this.cache.set(key, JSON.stringify(page), page ? 300 + this.random() * 60 : 30);
    return page;
  }

  async rename(id: number, caption: string): Promise<void> {
    await this.db.setCaption(id, caption);
    for (const lang of LANGS) await this.cache.del(this.key(id, lang));
  }
}
```

```ts wrong | Still deletes before the write, so a reader puts the old caption back
class Photos {
  constructor(private cache: Cache, private db: Database, private random: () => number) {}
  async get(id: number, lang: Lang): Promise<Page | null> {
    const key = `photo:v1:${id}:${lang}`;
    const cached = await this.cache.get(key);
    if (cached !== null) return JSON.parse(cached);
    const page = await this.db.page(id, lang);
    await this.cache.set(key, JSON.stringify(page), page ? 300 + this.random() * 60 : 30);
    return page;
  }
  async rename(id: number, caption: string): Promise<void> {
    for (const lang of LANGS) await this.cache.del(`photo:v1:${id}:${lang}`);
    await this.db.setCaption(id, caption);
  }
}
```

```ts wrong | Adds the language to the key and then deletes only one of the two entries
class Photos {
  constructor(private cache: Cache, private db: Database, private random: () => number) {}
  async get(id: number, lang: Lang): Promise<Page | null> {
    const key = `photo:v1:${id}:${lang}`;
    const cached = await this.cache.get(key);
    if (cached !== null) return JSON.parse(cached);
    const page = await this.db.page(id, lang);
    await this.cache.set(key, JSON.stringify(page), page ? 300 + this.random() * 60 : 30);
    return page;
  }
  async rename(id: number, caption: string): Promise<void> {
    await this.db.setCaption(id, caption);
    await this.cache.del(`photo:v1:${id}:en`);
  }
}
```

hint: The key has to name everything that the value depends on.
hint: `JSON.stringify(null)` is the text `null`, which is different from a miss. So "not found" can go through the same code as a photo.
hint: In `rename`, think about the reader who arrives between your two lines.
why: Fixing the key made a new problem: one write now has two entries to delete, and a third language would make it three. That is why explicit deletion is harder than it looks, and why every entry still has a lifetime that ends the damage.

## code | lease | Refuse the late arrival
see: race

One race is left. Request A misses and reads 100. Request B writes 101 and deletes the key, which is already empty. Then A stores its 100, and the cache is wrong until the entry expires.

Finish `LeaseCache`. The idea comes from Facebook's Memcached: a reader who misses gets a token, and a delete makes all tokens for that key worthless.

- `get(key)` returns `{ value }` on a hit and `{ token }` on a miss.
- `set(key, value, token)` stores the value and returns `true`. If the key was deleted since the token was given out, it stores nothing and returns `false`.
- `del(key)` removes the entry. It has no effect on other keys.

```ts starter
class LeaseCache {
  private values = new Map<string, string>();

  get(key: string): { value: string } | { token: number } {
    const value = this.values.get(key);
    return value === undefined ? { token: 0 } : { value };
  }

  set(key: string, value: string, token: number): boolean {
    this.values.set(key, value);
    return true;
  }

  del(key: string): void {
    this.values.delete(key);
  }
}
```

```ts tests
const miss = (cache: LeaseCache, key: string): number => {
  const answer = cache.get(key);
  if (!('token' in answer)) throw new Error(`expected a miss for ${key}, got ${JSON.stringify(answer)}`);
  return answer.token;
};
test('the usual case: miss, load, store, hit', () => {
  const cache = new LeaseCache();
  assert.equal(cache.set('likes:871', '100', miss(cache, 'likes:871')), true);
  assert.deepEqual(cache.get('likes:871'), { value: '100' });
});
test('the race of the figure: the late 100 is refused', () => {
  const cache = new LeaseCache();
  const a = miss(cache, 'likes:871'); // A reads 100 from the database
  cache.del('likes:871'); //            B has written 101
  assert.equal(cache.set('likes:871', '100', a), false, "A's value is older than the delete");
  assert.equal(cache.set('likes:871', '101', miss(cache, 'likes:871')), true, 'the next reader can store the new value');
  assert.deepEqual(cache.get('likes:871'), { value: '101' });
});
test('a late value does not replace a newer one either', () => {
  const cache = new LeaseCache();
  const a = miss(cache, 'likes:871');
  cache.del('likes:871');
  cache.set('likes:871', '101', miss(cache, 'likes:871'));
  cache.set('likes:871', '100', a);
  assert.deepEqual(cache.get('likes:871'), { value: '101' });
});
test('a write to another photo changes nothing for this one', () => {
  const cache = new LeaseCache();
  const a = miss(cache, 'likes:871');
  cache.del('likes:5');
  assert.equal(cache.set('likes:871', '100', a), true, 'nobody deleted likes:871');
});
test('an entry can be deleted and filled again and again', () => {
  const cache = new LeaseCache();
  const old = miss(cache, 'k');
  for (let i = 0; i < 5; i += 1) { cache.del('k'); assert.equal(cache.set('k', `v${i}`, miss(cache, 'k')), true, `round ${i + 1}`); }
  cache.del('k');
  assert.equal(cache.set('k', 'very old', old), false, 'a token from before six deletes');
});
test('a second reader who misses does not cancel the first one', () => {
  const cache = new LeaseCache();
  const a = miss(cache, 'k');
  miss(cache, 'k');
  assert.equal(cache.set('k', 'v', a), true, 'nothing was deleted since A got its token');
});
```

```ts solution
class LeaseCache {
  private values = new Map<string, string>();
  private deletes = new Map<string, number>();

  get(key: string): { value: string } | { token: number } {
    const value = this.values.get(key);
    return value === undefined ? { token: this.deletes.get(key) ?? 0 } : { value };
  }

  set(key: string, value: string, token: number): boolean {
    if (token !== (this.deletes.get(key) ?? 0)) return false;
    this.values.set(key, value);
    return true;
  }

  del(key: string): void {
    this.values.delete(key);
    this.deletes.set(key, (this.deletes.get(key) ?? 0) + 1);
  }
}
```

```ts wrong | Stores only if the key is empty, which it is after the delete
class LeaseCache {
  private values = new Map<string, string>();
  get(key: string): { value: string } | { token: number } {
    const value = this.values.get(key);
    return value === undefined ? { token: 0 } : { value };
  }
  set(key: string, value: string, token: number): boolean {
    if (this.values.has(key)) return false;
    this.values.set(key, value);
    return true;
  }
  del(key: string): void { this.values.delete(key); }
}
```

```ts wrong | Uses one counter for all keys, so any write anywhere refuses every reader
class LeaseCache {
  private values = new Map<string, string>();
  private deletes = 0;
  get(key: string): { value: string } | { token: number } {
    const value = this.values.get(key);
    return value === undefined ? { token: this.deletes } : { value };
  }
  set(key: string, value: string, token: number): boolean {
    if (token !== this.deletes) return false;
    this.values.set(key, value);
    return true;
  }
  del(key: string): void { this.values.delete(key); this.deletes += 1; }
}
```
```ts wrong | keeps only the newest token, so a second miss cancels the first
class LeaseCache {
  private values = new Map<string, string>();
  private tokens = new Map<string, Set<number>>();
  private n = 0;
  get(key: string): { value: string } | { token: number } {
    const value = this.values.get(key);
    if (value !== undefined) return { value };
    const t = ++this.n;
    let s = this.tokens.get(key); if (!s) { s = new Set(); this.tokens.set(key, s); }
    s.clear(); s.add(t);
    return { token: t };
  }
  set(key: string, value: string, token: number): boolean {
    if (!this.tokens.get(key)?.has(token)) return false;
    this.values.set(key, value);
    return true;
  }
  del(key: string): void { this.values.delete(key); this.tokens.delete(key); }
}
```
hint: The cache has to remember something about a key after the key is gone. What is the smallest thing that tells "before the delete" from "after"?
hint: Count the deletes of each key. The token is the count at the time of the miss.
why: Comparing the stored value would not help, because after B's delete there is nothing to compare with. The delete itself has to leave a trace. A real cache keeps that trace for a short time only, so the lifetime of the entry stays as the last safety net.

## code | swr | Survive the expiry of a popular key
see: stampede

A thousand people look at one photo, and its entry expires. Write a cache that asks the database **once**.

`get(key)` returns a promise for the value. `load(key)` is the slow query, and `now()` is the time in seconds.

- Up to 60 seconds old: return the stored value.
- Up to 360 seconds old: return the stored value at once **and** refresh it in the background.
- Older, or never loaded: everyone waits for the same load.
- There is never more than one load per key at a time. If a load fails, whoever waited for it gets the error, an old value that is still allowed keeps being served, and the next `get` tries again.

```ts starter
class PopularCache {
  private entries = new Map<string, { value: string; at: number }>();

  constructor(private load: (key: string) => Promise<string>, private now: () => number) {}

  async get(key: string): Promise<string> {
    const entry = this.entries.get(key);
    if (entry && this.now() - entry.at <= 60) return entry.value;
    const value = await this.load(key);
    this.entries.set(key, { value, at: this.now() });
    return value;
  }
}
```

```ts tests
/** A database whose answers arrive only when the test says so. */
function slowDatabase() {
  const waiting: { ok: (v: string) => void; fail: (e: Error) => void }[] = [];
  const db = { loads: 0, load: () => { db.loads += 1; return new Promise<string>((ok, fail) => { waiting.push({ ok, fail }); }); } };
  const settle = async () => { for (let i = 0; i < 30; i += 1) await null; };
  return { db, answer: async (v: string) => { waiting.splice(0).forEach((w) => w.ok(v)); await settle(); }, fail: async () => { waiting.splice(0).forEach((w) => w.fail(new Error('database is down'))); await settle(); }, settle };
}
const crowd = (cache: PopularCache, n = 1000) => Array.from({ length: n }, () => cache.get('photo:871'));
async function warm() {
  const s = slowDatabase(); const clock = fakeClock(1000);
  const cache = new PopularCache(s.db.load, clock.now);
  const first = cache.get('photo:871'); await s.settle(); await s.answer('v1'); await first;
  return { ...s, clock, cache };
}
/** The value if the promise is settled now, or "still waiting". */
const atOnce = async (p: Promise<string>, settle: () => Promise<void>) => { let got = 'still waiting'; p.then((v) => { got = v; }, () => { got = 'an error'; }); await settle(); return got; };

test('a cold key: 1,000 requests, one query, one answer for all', async () => {
  const s = slowDatabase();
  const all = crowd(new PopularCache(s.db.load, fakeClock(0).now));
  await s.settle();
  assert.equal(s.db.loads, 1, 'queries');
  await s.answer('v1');
  assert.ok((await Promise.all(all)).every((v) => v === 'v1'));
});
test('a fresh value costs no query', async () => {
  const { cache, clock, db } = await warm();
  clock.tick(60);
  assert.equal(await cache.get('photo:871'), 'v1');
  assert.equal(db.loads, 1);
});
test('after 90 seconds nobody waits, and one query refreshes the value', async () => {
  const { cache, clock, db, settle, answer } = await warm();
  clock.tick(90);
  const all = crowd(cache);
  assert.equal(await atOnce(all[0], settle), 'v1', 'what the first visitor gets while the query is still running');
  assert.equal(await atOnce(all[999], settle), 'v1', 'what the last visitor gets');
  assert.equal(db.loads, 2, 'queries in total: the first load and one refresh');
  await answer('v2');
  assert.equal(await atOnce(cache.get('photo:871'), settle), 'v2', 'after the refresh');
});
test('after 400 seconds the old value is too old, and everyone waits for one query', async () => {
  const { cache, clock, db, settle, answer } = await warm();
  clock.tick(400);
  const all = crowd(cache);
  assert.equal(await atOnce(all[0], settle), 'still waiting');
  assert.equal(db.loads, 2);
  await answer('v2');
  assert.ok((await Promise.all(all)).every((v) => v === 'v2'));
});
test('a failed refresh keeps the old value, and the next request tries again', async () => {
  const { cache, clock, db, settle, fail, answer } = await warm();
  clock.tick(90);
  assert.equal(await atOnce(cache.get('photo:871'), settle), 'v1');
  await fail();
  assert.equal(await atOnce(cache.get('photo:871'), settle), 'v1', 'during the outage');
  assert.equal(db.loads, 3, 'first load, failed refresh, new try');
  await answer('v2');
  assert.equal(await atOnce(cache.get('photo:871'), settle), 'v2');
});
test('a failed first load is reported and not remembered', async () => {
  const s = slowDatabase();
  const cache = new PopularCache(s.db.load, fakeClock(0).now);
  const first = cache.get('photo:871'); const result = atOnce(first, s.settle);
  await s.settle(); await s.fail();
  assert.notEqual(await result, 'v1');
  await assert.rejects(first, /database is down/);
  const second = cache.get('photo:871'); await s.settle(); await s.answer('v1');
  assert.equal(await atOnce(second, s.settle), 'v1', 'the next request');
});
test('one key does not wait for the load of another', async () => {
  const s = slowDatabase();
  const cache = new PopularCache((key) => s.db.load().then((v) => `${v} of ${key}`), fakeClock(0).now);
  const a = cache.get('a'); const b = cache.get('b');
  await s.settle();
  assert.equal(s.db.loads, 2, 'one load for each key');
  await s.answer('v1');
  assert.deepEqual(await Promise.all([a, b]), ['v1 of a', 'v1 of b']);
});
```

```ts solution
class PopularCache {
  private entries = new Map<string, { value: string; at: number }>();
  private inFlight = new Map<string, Promise<string>>();

  constructor(private load: (key: string) => Promise<string>, private now: () => number) {}

  private refresh(key: string): Promise<string> {
    const running = this.inFlight.get(key);
    if (running) return running;
    const promise = this.load(key)
      .then((value) => { this.entries.set(key, { value, at: this.now() }); return value; })
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, promise);
    return promise;
  }

  async get(key: string): Promise<string> {
    const entry = this.entries.get(key);
    const age = entry ? this.now() - entry.at : Infinity;
    if (!entry || age > 360) return this.refresh(key);
    if (age > 60) this.refresh(key).catch(() => {}); // nobody waits for this one
    return entry.value;
  }
}
```

```ts wrong | Shares the load, but makes everyone wait for it although an old value is there
class PopularCache {
  private entries = new Map<string, { value: string; at: number }>();
  private inFlight = new Map<string, Promise<string>>();
  constructor(private load: (key: string) => Promise<string>, private now: () => number) {}
  async get(key: string): Promise<string> {
    const entry = this.entries.get(key);
    if (entry && this.now() - entry.at <= 60) return entry.value;
    const running = this.inFlight.get(key);
    if (running) return running;
    const promise = this.load(key).then((value) => { this.entries.set(key, { value, at: this.now() }); return value; }).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, promise);
    return promise;
  }
}
```

```ts wrong | Serves the old value and starts one refresh per visitor
class PopularCache {
  private entries = new Map<string, { value: string; at: number }>();
  private first = new Map<string, Promise<string>>();
  constructor(private load: (key: string) => Promise<string>, private now: () => number) {}
  private refresh(key: string) { return this.load(key).then((value) => { this.entries.set(key, { value, at: this.now() }); return value; }); }
  async get(key: string): Promise<string> {
    const entry = this.entries.get(key);
    const age = entry ? this.now() - entry.at : Infinity;
    if (entry && age <= 360) { if (age > 60) this.refresh(key).catch(() => {}); return entry.value; }
    const running = this.first.get(key) ?? this.refresh(key).finally(() => this.first.delete(key));
    this.first.set(key, running);
    return running;
  }
}
```
```ts wrong | shares one load between all keys
class PopularCache {
  private entries = new Map<string, { value: string; at: number }>();
  private loading = new Map<string, Promise<string>>();
  constructor(private load: (key: string) => Promise<string>, private now: () => number) {}
  private refresh(key: string): Promise<string> {
    let p = this.loading.values().next().value;
    if (!p) {
      p = this.load(key).then((value) => { this.entries.set(key, { value, at: this.now() }); return value; }).finally(() => this.loading.delete(key));
      this.loading.set(key, p);
    }
    return p;
  }
  async get(key: string): Promise<string> {
    const e = this.entries.get(key);
    if (e) {
      const age = this.now() - e.at;
      if (age <= 60) return e.value;
      if (age <= 360) { this.refresh(key).catch(() => {}); return e.value; }
    }
    return this.refresh(key);
  }
}
```
hint: Start from the chapter's `singleFlight`. It answers the last two rules.
hint: Put the load into its own method that returns the running promise if there is one. `get` either waits for it or only starts it.
hint: A promise that nobody waits for still needs a `catch`, or its error has nowhere to go.
why: With an old value at hand the crowd never feels the expiry, and a database outage of five minutes passes unseen for popular keys. This holds inside one process. Forty application servers still send forty queries, which is when you add a short lock in the shared cache.

## number | math | What the cache is worth
see: math

A lookup in the cache takes 1 ms and the query behind it 40 ms. The service gets 20,000 lookups per second and the hit ratio is 98%.

field: Average latency || 1.8 || 1% || ms
field: 99th percentile latency || 41 || 1% || ms
field: Queries per second at the database || 400 || 1% || queries/s
field: Times more queries if the cache comes back empty || 50 || 1% || times

hint: A miss pays for the lookup and for the query: 41 ms.
hint: With 2 misses in 100 requests, the slowest 1 in 100 is still a miss.
why: The better your cache works, the harder the fall. A database that is comfortable at 400 queries per second meets 20,000 after a restart of the cache, so warm it up or let the traffic back in slowly.
