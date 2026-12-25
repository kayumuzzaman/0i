---
title: Build a small search engine
minutes: 55
goal: Index captions and rank them with BM25, merge a page of results from several shards, and keep the index right when changes arrive late, twice and out of order.
---
The search box of the photo app starts with `LIKE '%sunset%'`. You will replace it piece by piece: an inverted index that finds, a score that sorts, a coordinator that asks many machines, and an indexer that keeps up with the database.

## code | index | Find photos by word
see: inverted-index

Finish the class `Index`:

- `add(id, text)` stores a caption. IDs arrive in ascending order.
- `search(query)` returns the IDs of the captions that contain **every** word of the query, in ascending order. A query without any usable word returns nothing.

Captions and queries go through the same `analyze`, which you also finish: split into words, lower-case, remove accents, drop the words in `STOP`, and `stem` what is left. `stem` is given and expects lower-case words without accents.

```ts setup
const STOP = new Set(['the', 'a', 'an', 'at', 'by', 'of', 'in', 'on']);
/** A tiny English stemmer: enough for "lights", "beaches" and "runners". */
function stem(word: string): string {
  if (/(ch|sh|ss|x)es$/.test(word)) return word.slice(0, -2);
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
}
```

```ts starter
function analyze(text: string): string[] {
  // 'é'.normalize('NFD') splits a letter from its accent, and \p{M} matches the accent.
  return text.split(' ');
}

class Index {
  /** For each term, the captions that contain it. */
  postings = new Map<string, number[]>();

  add(id: number, text: string): void {
  }

  search(query: string): number[] {
    return [];
  }
}
```

```ts tests
function captions() {
  const index = new Index();
  index.add(1, 'Sunset at the beach');
  index.add(2, 'Beach volleyball at sunset');
  index.add(3, 'City lights at night');
  index.add(4, 'The Runners’ Cafés');
  index.add(5, 'Beach, beach and more beach');
  return index;
}
test('the query of the figure finds captions 1 and 2', () => {
  assert.deepEqual(captions().search('beach sunset'), [1, 2]);
});
test('the index holds terms, not the words as written', () => {
  assert.deepEqual(captions().postings.get('light'), [3], 'the postings of "light"');
  assert.equal(captions().postings.has('the'), false, '"the" is a stop word');
});
test('a caption is listed once, however often it has the word', () => {
  assert.deepEqual(captions().search('beach'), [1, 2, 5]);
});
test('case, accents, plurals and punctuation do not matter in the query either', () => {
  assert.deepEqual(captions().search('RUNNERS café'), [4]);
  assert.deepEqual(captions().search('beaches, sunsets!'), [1, 2]);
});
test('every word has to match, and stop words do not count', () => {
  assert.deepEqual(captions().search('beach night'), []);
  assert.deepEqual(captions().search('beach volcano'), [], 'no caption has the word "volcano", so no caption has every word');
  assert.deepEqual(captions().search('bea'), [], 'part of a word is another term');
  assert.deepEqual(captions().search('night at the city'), [3]);
  assert.deepEqual(captions().search('at the'), [], 'a query of stop words only');
});
```

```ts solution
function analyze(text: string): string[] {
  const plain = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const words = plain.match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.filter((w) => !STOP.has(w)).map(stem);
}

class Index {
  postings = new Map<string, number[]>();

  add(id: number, text: string): void {
    for (const term of new Set(analyze(text))) {
      this.postings.set(term, [...(this.postings.get(term) ?? []), id]);
    }
  }

  search(query: string): number[] {
    const lists = [...new Set(analyze(query))].map((term) => this.postings.get(term) ?? []);
    if (!lists.length) return [];
    return lists.reduce((both, list) => both.filter((id) => list.includes(id)));
  }
}
```

```ts wrong | Analyzes the captions and looks the query up as typed
function analyze(text: string): string[] {
  const plain = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  return (plain.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !STOP.has(w)).map(stem);
}
class Index {
  postings = new Map<string, number[]>();
  add(id: number, text: string): void { for (const t of new Set(analyze(text))) this.postings.set(t, [...(this.postings.get(t) ?? []), id]); }
  search(query: string): number[] {
    const lists = query.split(' ').map((w) => this.postings.get(w) ?? []);
    return lists.reduce((both, list) => both.filter((id) => list.includes(id)));
  }
}
```

```ts wrong | Returns captions with any of the words instead of all of them
function analyze(text: string): string[] {
  const plain = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  return (plain.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !STOP.has(w)).map(stem);
}
class Index {
  postings = new Map<string, number[]>();
  add(id: number, text: string): void { for (const t of new Set(analyze(text))) this.postings.set(t, [...(this.postings.get(t) ?? []), id]); }
  search(query: string): number[] { return [...new Set(analyze(query).flatMap((t) => this.postings.get(t) ?? []))].sort((a, b) => a - b); }
}
```

```ts wrong | Ignores a query word that the index has never seen
function analyze(text: string): string[] { return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w && !STOP.has(w)).map(stem); }
class Index {
  postings = new Map<string, number[]>();
  add(id: number, text: string): void { for (const t of new Set(analyze(text))) this.postings.set(t, [...(this.postings.get(t) ?? []), id]); }
  search(query: string): number[] { const lists = analyze(query).map((t) => this.postings.get(t)).filter((l) => l !== undefined); return lists.length ? lists[0].filter((id) => lists.every((l) => l.includes(id))) : []; }
}
```

```ts wrong | Compares the query with the start of every term, which reads the whole index
function analyze(text: string): string[] { return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w && !STOP.has(w)).map(stem); }
class Index {
  postings = new Map<string, number[]>();
  add(id: number, text: string): void { for (const t of new Set(analyze(text))) this.postings.set(t, [...(this.postings.get(t) ?? []), id]); }
  search(query: string): number[] { const lists = analyze(query).map((t) => [...new Set([...this.postings].filter(([k]) => k.startsWith(t)).flatMap(([, v]) => v))].sort((a, b) => a - b)); return lists.length ? lists[0].filter((id) => lists.every((l) => l.includes(id))) : []; }
}
```

hint: Lower-case and remove accents on the whole text first. Then `/[\p{L}\p{N}]+/gu` finds runs of letters and digits.
hint: Call `analyze` in both methods. A `Set` keeps a repeated word from adding the same ID twice.
hint: Start with the postings of the first term, and keep only the IDs that are also in the next list.
why: When a search returns nothing although the document is there, the two sides are nearly always analyzed differently. Changing `analyze` later means building the whole index again, because the old terms are stored in it.

## code | bm25 | Put the best match first
see: ranking

Write `score(terms, doc, all)`, the BM25 score of one document. A document is a list of terms. For each query term, add

`idf × tf × (k + 1) ÷ (tf + k × (1 − b + b × length ÷ average length))`

- `tf` is how often the term occurs in `doc`, and `length` is the number of terms in `doc`
- `average length` is taken over `all` documents
- `idf = ln(1 + (N − n + 0.5) ÷ (n + 0.5))`, where `N` is the number of documents and `n` the number that contain the term
- `k = 1.2` and `b = 0.75`

```ts starter
const k = 1.2;
const b = 0.75;

function score(terms: string[], doc: string[], all: string[][]): number {
  // Counting matches: "blue blue blue" beats "blue heron".
  return terms.reduce((sum, t) => sum + doc.filter((w) => w === t).length, 0);
}
```

```ts tests
const words = (s: string) => s.split(' ');
const filler = Array.from({ length: 96 }, (_, i) => words(i % 2 ? 'blue sky over town' : 'green field with trees'));
const heron = words('grey heron near river');
const blue = words('blue blue blue wall');
const all = [heron, blue, words('blue heron flying low'), words('old boat near river'), ...filler];

test('the number for one term matches the formula', () => {
  // N = 100, n = 2, tf = 1, and every document has 4 terms
  assert.close(score(['heron'], heron, all), Math.log(1 + 98.5 / 2.5), 1e-9);
});
test('the rare word counts for more than three common ones', () => {
  const query = ['blue', 'heron'];
  assert.ok(score(query, heron, all) > score(query, blue, all), `"grey heron" scores ${score(query, heron, all).toFixed(2)}, "blue blue blue wall" scores ${score(query, blue, all).toFixed(2)}`);
});
test('repetition helps less and less', () => {
  const times = (n: number) => [...Array(n).fill('sunset'), ...Array(20 - n).fill('x')];
  const docs = [1, 2, 9, 10].map(times);
  const [one, two, nine, ten] = docs.map((d) => score(['sunset'], d, docs));
  assert.ok(two > one && ten > nine, 'more mentions still count for more');
  assert.ok(ten - nine < (two - one) / 10, `the second mention adds ${(two - one).toFixed(3)} and the tenth ${(ten - nine).toFixed(3)}`);
});
test('one mention in a short caption beats one mention in a long text', () => {
  const short = words('harbor at dawn'); const long = [...words('harbor'), ...Array(200).fill('word')];
  assert.ok(score(['harbor'], short, [short, long]) > score(['harbor'], long, [short, long]));
});
test('a word that is nowhere adds nothing', () => {
  assert.close(score(['heron', 'zebra'], heron, all), score(['heron'], heron, all), 1e-9);
});
```

```ts solution
const k = 1.2;
const b = 0.75;

function score(terms: string[], doc: string[], all: string[][]): number {
  const average = all.reduce((sum, d) => sum + d.length, 0) / all.length;
  let total = 0;
  for (const term of terms) {
    const tf = doc.filter((w) => w === term).length;
    const n = all.filter((d) => d.includes(term)).length;
    const idf = Math.log(1 + (all.length - n + 0.5) / (n + 0.5));
    total += (idf * tf * (k + 1)) / (tf + k * (1 - b + (b * doc.length) / average));
  }
  return total;
}
```

```ts wrong | Leaves out the rarity of the word
const k = 1.2;
const b = 0.75;
function score(terms: string[], doc: string[], all: string[][]): number {
  const average = all.reduce((sum, d) => sum + d.length, 0) / all.length;
  return terms.reduce((sum, term) => {
    const tf = doc.filter((w) => w === term).length;
    return sum + (tf * (k + 1)) / (tf + k * (1 - b + (b * doc.length) / average));
  }, 0);
}
```

```ts wrong | Multiplies by the raw count, so repetition wins
const k = 1.2;
const b = 0.75;
function score(terms: string[], doc: string[], all: string[][]): number {
  return terms.reduce((sum, term) => {
    const tf = doc.filter((w) => w === term).length;
    const n = all.filter((d) => d.includes(term)).length;
    return sum + (tf * Math.log(1 + (all.length - n + 0.5) / (n + 0.5))) / doc.length;
  }, 0);
}
```

hint: Compute the average length once, then loop over the query terms.
hint: `n` counts documents, not occurrences. `all.filter((d) => d.includes(term)).length` gives it.
why: The three ingredients are now three lines that you can switch off one at a time. That is how you find out why a result ranks strangely. A shop would now blend this number with likes or sales, and measure whether people click higher in the list.

## code | shards | Merge a page from three shards
see: distributed

The index is split over shards. `shard.top(n)` returns the `n` best hits of one shard, best first, and counts how many hits it had to send. Write `page(shards, number, size)`, which returns the IDs on that page of the **whole** result, best first. Page 1 is the first page. Equal scores are ordered by the lower ID first, on the shards too.

Send no more than you need: the counters are checked.

```ts setup
interface Hit { id: number; score: number }
const better = (a: Hit, b: Hit) => b.score - a.score || a.id - b.id;
class Shard {
  sent = 0;
  private hits: Hit[];
  constructor(hits: Hit[]) { this.hits = [...hits].sort(better); }
  top(n: number): Hit[] { const out = this.hits.slice(0, n); this.sent += out.length; return out; }
}
```

```ts starter
function page(shards: Shard[], number: number, size: number): number[] {
  return shards[0].top(size).map((h) => h.id);
}
```

```ts tests
/** 3,000 hits. Shard 1 happens to hold most of the best ones. */
function cluster() {
  const random = seeded(8);
  const hits: Hit[] = Array.from({ length: 3000 }, (_, id) => ({ id, score: Math.floor(random() * 500) / 10 }));
  const shards = [0, 1, 2].map((s) => new Shard(hits.filter((h) => (h.score > 45 ? h.id % 10 < 8 ? 0 : h.id % 3 : h.id % 3) === s)));
  return { shards, right: [...hits].sort(better).map((h) => h.id) };
}
test('page 1 holds the ten best hits of all shards', () => {
  const { shards, right } = cluster();
  assert.deepEqual(page(shards, 1, 10), right.slice(0, 10));
  assert.equal(shards.reduce((s, x) => s + x.sent, 0), 30, 'hits sent for page 1 by three shards');
});
test('page 2 goes on exactly where page 1 stopped', () => {
  const { shards, right } = cluster();
  assert.deepEqual(page(shards, 2, 10), right.slice(10, 20));
});
test('page 50 is right too, and shows what depth costs', () => {
  const { shards, right } = cluster();
  assert.deepEqual(page(shards, 50, 10), right.slice(490, 500));
  assert.equal(shards.reduce((s, x) => s + x.sent, 0), 1500, 'hits sent to show ten');
});
test('the page after the last one is empty', () => {
  assert.deepEqual(page(cluster().shards, 301, 10), []);
});
```

```ts solution
function page(shards: Shard[], number: number, size: number): number[] {
  const end = number * size;
  const candidates = shards.flatMap((shard) => shard.top(end));
  return candidates.sort(better).slice(end - size, end).map((h) => h.id);
}
```

```ts wrong | Asks each shard only for its own page
function page(shards: Shard[], number: number, size: number): number[] {
  const candidates = shards.flatMap((s) => s.top(number * size).slice((number - 1) * size));
  return candidates.sort(better).slice(0, size).map((h) => h.id);
}
```

```ts wrong | Asks for ten hits per shard, whatever the page
function page(shards: Shard[], number: number, size: number): number[] {
  const candidates = shards.flatMap((s) => s.top(size));
  return candidates.sort(better).slice((number - 1) * size, number * size).map((h) => h.id);
}
```

hint: For page 2, all twenty of the best hits could be on one shard. How many must each shard send?
hint: Merge everything, sort with `better`, and cut the page out at the end.
why: Ten results on page 50 cost 1,500 hits here, and with 20 shards page 2,000 costs 400,000. No clever merge avoids it, because no shard knows what the others hold. Continuing after the last hit of the page before, as with keyset pagination, does avoid it.

## code | sync | Keep the index in step
see: sync

The indexer reads changes from the database. The network delivers some of them twice, and some in the wrong order. Every change carries the `version` of the row, which grows with each write to that photo:

- `{ id, version, caption }` is an insert or an update
- `{ id, version, deleted: true }` is a delete

Finish `apply(change)`. After all changes have arrived, in any order and any number of times, `docs` holds exactly the photos that still exist, with their newest caption.

```ts setup
type Change = { id: number; version: number; caption: string } | { id: number; version: number; deleted: true };
function shuffled<T>(list: T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
```

```ts starter
class Indexer {
  docs = new Map<number, string>();

  apply(change: Change): void {
    if ('deleted' in change) this.docs.delete(change.id);
    else this.docs.set(change.id, change.caption);
  }
}
```

```ts tests
const after = (changes: Change[]) => { const indexer = new Indexer(); for (const c of changes) indexer.apply(c); return Object.fromEntries(indexer.docs); };
const first: Change = { id: 871, version: 1, caption: 'Sunset' };
const second: Change = { id: 871, version: 2, caption: 'Sunset at the beach' };
const gone: Change = { id: 871, version: 3, deleted: true };

test('changes in order', () => {
  assert.deepEqual(after([first, second]), { 871: 'Sunset at the beach' });
  assert.deepEqual(after([first, second, gone]), {});
});
test('an older caption that arrives late does not win', () => {
  assert.deepEqual(after([second, first]), { 871: 'Sunset at the beach' });
});
test('a deleted photo does not come back when an old update arrives', () => {
  assert.deepEqual(after([first, gone, second]), {}, 'photo 871 was deleted in version 3');
  assert.deepEqual(after([gone, first]), {}, 'the delete can even arrive first');
});
test('a photo can be restored after a delete', () => {
  assert.deepEqual(after([gone, { id: 871, version: 4, caption: 'Back again' }, gone]), { 871: 'Back again' });
});
test('300 changes, each delivered twice, in 50 random orders', () => {
  const random = seeded(21);
  const changes: Change[] = []; const truth = new Map<number, string>();
  const version = new Map<number, number>();
  for (let i = 0; i < 300; i += 1) {
    const id = Math.floor(random() * 40); const v = (version.get(id) ?? 0) + 1; version.set(id, v);
    if (random() < 0.3) { changes.push({ id, version: v, deleted: true }); truth.delete(id); } else { changes.push({ id, version: v, caption: `caption ${i}` }); truth.set(id, `caption ${i}`); }
  }
  for (let round = 0; round < 50; round += 1) {
    const indexer = new Indexer();
    for (const c of shuffled([...changes, ...changes], random)) indexer.apply(c);
    const wrong = [...new Set([...truth.keys(), ...indexer.docs.keys()])].filter((id) => truth.get(id) !== indexer.docs.get(id));
    assert.deepEqual(wrong, [], `photos that are wrong in the index after round ${round + 1}`);
  }
});
test('a deleted photo is gone, not empty', () => {
  const indexer = new Indexer();
  for (const c of [first, gone]) indexer.apply(c);
  assert.equal(indexer.docs.has(871), false);
  assert.equal(indexer.docs.size, 0);
});
```

```ts solution
class Indexer {
  docs = new Map<number, string>();
  private seen = new Map<number, number>();

  apply(change: Change): void {
    if (change.version <= (this.seen.get(change.id) ?? 0)) return;
    this.seen.set(change.id, change.version);
    if ('deleted' in change) this.docs.delete(change.id);
    else this.docs.set(change.id, change.caption);
  }
}
```

```ts wrong | Compares versions with the stored document, which a delete has removed
class Indexer {
  docs = new Map<number, string>();
  private versions = new Map<number, number>();
  apply(change: Change): void {
    if (this.docs.has(change.id) && change.version <= (this.versions.get(change.id) ?? 0)) return;
    this.versions.set(change.id, change.version);
    if ('deleted' in change) this.docs.delete(change.id);
    else this.docs.set(change.id, change.caption);
  }
}
```

```ts wrong | Always obeys a delete, also one that is older than the photo
class Indexer {
  docs = new Map<number, string>();
  private seen = new Map<number, number>();
  apply(change: Change): void {
    if ('deleted' in change) { this.docs.delete(change.id); this.seen.set(change.id, Math.max(change.version, this.seen.get(change.id) ?? 0)); return; }
    if (change.version <= (this.seen.get(change.id) ?? 0)) return;
    this.seen.set(change.id, change.version);
    this.docs.set(change.id, change.caption);
  }
}
```

hint: Remember the newest version you have applied for each photo, and skip everything that is not newer.
hint: Keep that number after a delete too. It is the only trace that tells a late update to stay away.
why: A photo that comes back into search after its owner deleted it is a privacy incident, and it happens in the one case that nobody tests. This is the third time in this part of the book that a delete had to leave a mark: in the LSM tree, in the cache, and here.
