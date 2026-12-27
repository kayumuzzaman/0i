---
title: Build the index behind a search box
minutes: 35
goal: Precompute the best completions for every prefix, make a new trend visible within hours and stop one script from putting words in everyone's box.
---
Every keystroke is a request, so the request path may only read. All the thinking happens when the index is built, and that is what you will write.

## code | index | Store the answers in the trie
see: trie

Write `build(queries, k)`. It returns a function `complete(prefix)` giving the texts of the `k` best queries that start with `prefix`, highest score first, ties in alphabetical order.

The function `complete` is called on every keystroke: it must not look through the queries. A `Map` from each prefix to its list is enough.

```ts setup
type Query = { text: string; score: number };
```

```ts starter
function build(queries: Query[], k: number): (prefix: string) => string[] {
  return (prefix) => queries.filter((q) => q.text.startsWith(prefix)).map((q) => q.text).slice(0, k);
}
```

```ts tests
const figure: Query[] = [['to', 200], ['tokyo', 150], ['tennis', 120], ['ten', 80], ['toy', 60], ['tea', 50], ['tent', 40], ['ted', 30]]
  .map(([text, score]) => ({ text: text as string, score: score as number }));
test('the lists of the figure come out', () => {
  const complete = build(figure, 2);
  assert.deepEqual(complete('te'), ['tennis', 'ten']);
  assert.deepEqual(complete('t'), ['to', 'tokyo']);
  assert.deepEqual(complete('ten'), ['tennis', 'ten']);
  assert.deepEqual(complete('x'), []);
});
test('ties are alphabetical', () => {
  assert.deepEqual(build([{ text: 'ab', score: 1 }, { text: 'aa', score: 1 }], 2)('a'), ['aa', 'ab']);
});
test('a lookup does not read the queries again', () => {
  let reads = 0;
  const watched = figure.map((q) => ({ get text() { reads += 1; return q.text; }, score: q.score }));
  const complete = build(watched, 2);
  reads = 0;
  complete('t'); complete('te');
  assert.equal(reads, 0, 'the ranking was done at request time');
});
```

```ts solution
function build(queries: Query[], k: number): (prefix: string) => string[] {
  const lists = new Map<string, string[]>();
  const ranked = queries.map((q) => ({ text: q.text, score: q.score }))
    .sort((a, b) => b.score - a.score || (a.text < b.text ? -1 : 1));
  for (const { text } of ranked) {
    for (let n = 1; n <= text.length; n += 1) {
      const prefix = text.slice(0, n);
      const list = lists.get(prefix) ?? [];
      if (list.length < k) list.push(text);
      lists.set(prefix, list);
    }
  }
  return (prefix) => lists.get(prefix) ?? [];
}
```

```ts wrong | Sorts and filters on every keystroke
function build(queries: Query[], k: number): (prefix: string) => string[] {
  return (prefix) => queries.filter((q) => q.text.startsWith(prefix))
    .sort((a, b) => b.score - a.score || (a.text < b.text ? -1 : 1)).slice(0, k).map((q) => q.text);
}
```

hint: Rank all queries once, then walk down that list and add each query to the list of each of its prefixes.
hint: A list that already has `k` entries takes no more.
why: The cost moved from every keystroke to the hourly build. That is the whole design: the request path reads a list that somebody else ranked.

## code | decay | Let old searches count for less
see: freshness

Write `score(times, now, halfLife)`: each search at time `t` (in hours) counts for 1 when new and loses weight smoothly, half of it every `halfLife` hours. Then pick the half-life: set `HALF_LIFE` so that the new query overtakes the old favorite within 6 hours of taking off, and the favorite is back on top 5 days after the new one stops.

```ts setup
// An old favorite: 100 searches an hour for 30 days.
const favorite = Array.from({ length: 720 * 100 }, (_, i) => i / 100);
// A trend: 500 an hour from hour 600 to hour 624, then nothing.
const trend = Array.from({ length: 24 * 500 }, (_, i) => 600 + i / 500);
```

```ts starter
const HALF_LIFE = 100000;   // hours

function score(times: number[], now: number, halfLife: number): number {
  return times.filter((t) => t <= now).length;
}
```

```ts tests
test('one search is worth a half after one half-life', () => {
  assert.close(score([0], 10, 10), 0.5, 1e-9);
  assert.close(score([0, 10], 10, 10), 1.5, 1e-9);
  assert.close(score([0], 5, 10), Math.SQRT1_2, 1e-9, 'after half a half-life the weight is already down to 0.707: it falls all the time, not in steps');
});
test('searches in the future do not count', () => {
  assert.close(score([0, 20], 10, 10), 0.5, 1e-9);
});
test('the trend is on top 6 hours after it starts', () => {
  assert.ok(score(trend, 606, HALF_LIFE) > score(favorite, 606, HALF_LIFE), 'still behind the old favorite');
});
test('five days after it stops, the favorite leads again', () => {
  assert.ok(score(favorite, 744, HALF_LIFE) > score(trend, 744, HALF_LIFE), 'yesterday\'s news is still suggested');
});
```

```ts solution
const HALF_LIFE = 12;

function score(times: number[], now: number, halfLife: number): number {
  let sum = 0;
  for (const t of times) if (t <= now) sum += 0.5 ** ((now - t) / halfLife);
  return sum;
}
```

```ts wrong | Keeps counting everything, so the trend never leads
const HALF_LIFE = 100000;

function score(times: number[], now: number, halfLife: number): number {
  return times.filter((t) => t <= now).length;
}
```

```ts wrong | A half-life of a month remembers the old favorite for too long
const HALF_LIFE = 720;
function score(times: number[], now: number, halfLife: number): number {
  let sum = 0;
  for (const t of times) if (t <= now) sum += 0.5 ** ((now - t) / halfLife);
  return sum;
}
```

```ts wrong | Halves the weight in steps, once each half-life
const HALF_LIFE = 12;
function score(times: number[], now: number, halfLife: number): number {
  let sum = 0;
  for (const t of times) if (t <= now) sum += 0.5 ** Math.floor((now - t) / halfLife);
  return sum;
}
```

hint: A search of age `a` hours is worth `0.5 ** (a / halfLife)`.
hint: Too long a half-life and the trend cannot catch up in 6 hours. Try values from a few hours to a few days.
why: The half-life is the one knob between a list that is stable and blind and one that jumps at every burst.

## code | people | Count people, not searches
see: freshness

A script is repeating one query to push it into everyone's suggestions. Write `eligible(events, minUsers)`: the queries searched by at least `minUsers` **different** users, ignoring events marked as automated, ordered by number of users (most first, then alphabetically).

There is no starter code: write it from the rules above. The checks call `eligible`, and look only at the results, so any structure that keeps the rules passes.

```ts setup
type Search = { user: string; query: string; automated: boolean };
```

```ts starter
// There is no starter code. Write eligible(events: Search[], minUsers: number): string[].
```

```ts tests
const e = (user: string, query: string, automated = false): Search => ({ user, query, automated });
test('one user repeating a query does not make it popular', () => {
  const spam = Array.from({ length: 1000 }, () => e('bot7', 'buy pills'));
  assert.deepEqual(eligible([...spam, e('a', 'weather'), e('b', 'weather'), e('c', 'weather')], 3), ['weather']);
});
test('flagged traffic does not count, however many names it uses', () => {
  const farm = Array.from({ length: 50 }, (_, i) => e(`bot${i}`, 'buy pills', true));
  assert.deepEqual(eligible(farm, 3), []);
});
test('rare queries, which may hold private details, stay out', () => {
  assert.deepEqual(eligible([e('a', 'rahim phone number'), e('a', 'rahim phone number')], 2), []);
});
test('more people rank higher', () => {
  const events = [e('a', 'tea'), e('b', 'tea'), e('a', 'ten'), e('b', 'ten'), e('c', 'ten')];
  assert.deepEqual(eligible(events, 2), ['ten', 'tea']);
});
test('with equally many people, the order is alphabetical', () => {
  assert.deepEqual(eligible([e('a', 'ten'), e('b', 'ten'), e('a', 'tea'), e('b', 'tea')], 2), ['tea', 'ten']);
});
```

```ts solution
function eligible(events: Search[], minUsers: number): string[] {
  const users = new Map<string, Set<string>>();
  for (const e of events) {
    if (e.automated) continue;
    const set = users.get(e.query) ?? new Set<string>();
    users.set(e.query, set.add(e.user));
  }
  return [...users].filter(([, s]) => s.size >= minUsers)
    .sort((a, b) => b[1].size - a[1].size || (a[0] < b[0] ? -1 : 1)).map(([q]) => q);
}
```

```ts wrong | Counts different users but lets flagged traffic in
function eligible(events: Search[], minUsers: number): string[] {
  const users = new Map<string, Set<string>>();
  for (const e of events) users.set(e.query, (users.get(e.query) ?? new Set<string>()).add(e.user));
  return [...users].filter(([, s]) => s.size >= minUsers).sort((a, b) => b[1].size - a[1].size || (a[0] < b[0] ? -1 : 1)).map(([q]) => q);
}
```

```ts wrong | Counts searches, not people
function eligible(events: Search[], minUsers: number): string[] {
  const counts = new Map<string, number>();
  for (const e of events) counts.set(e.query, (counts.get(e.query) ?? 0) + 1);
  return [...counts].filter(([, n]) => n >= minUsers).sort((a, b) => b[1] - a[1]).map(([q]) => q);
}
```

hint: Keep a `Set` of users for each query.
why: The minimum number of users does two jobs: it makes promoting a query expensive, and it keeps names and numbers that only one person typed out of everyone's box.
