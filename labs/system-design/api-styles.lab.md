---
title: Write an API that survives its clients
minutes: 50
goal: Turn a useless error into one a program can act on, page through a list that changes while you read it, load fifty authors with one query, and read a message from a version of the service that is newer than you.
---
An API is a promise to code that you cannot change. In this lab the clients are the tests: they page while others upload, they send broken cursors, and one of them was compiled two years ago. Your side has to keep working for all of them.

## text | problem | Repair an error that helps nobody
see: errors

A partner's program sent an order that would exceed the partner's daily limit, and it received the answer below. Rewrite it in the problem details format.

- The status says that the request was well formed and that its content breaks a rule.
- The problem's `type` is `https://api.example.com/problems/daily-limit-exceeded`. Add a `title`, a `detail` that a person can understand, and the `status`.
- Programs need three more members: `orderId` is order 55, `limit` is 5,000 taka and `resetsAt` is the end of the day in Dhaka: midnight on 11 October 2026, Dhaka time, which is 6 hours ahead of UTC. Follow the chapter's conventions for IDs, for money (an object with `amount` and `currency`, and 1 taka is 100 poisha) and for times.
- Nothing in it tells an attacker how your system is built.

```http starter
HTTP/1.1 200 OK
Content-Type: application/json

{
  "error": true,
  "message": "SQLSTATE 23514: new row for relation \"orders\" violates check constraint \"daily_limit\" at db-3.internal:5432",
  "orderId": 55,
  "limit": 5000.00,
  "resetsAt": "11/10/2026 00:00"
}
```

```ts tests
const text = answer.trim().replace(/\r/g, '');
const cut = text.search(/\n\s*\n/);
const head = cut < 0 ? text : text.slice(0, cut);
const body = (): Record<string, any> => { try { return JSON.parse(cut < 0 ? '' : text.slice(cut)); } catch (e) { throw new Error(`the body is not valid JSON: ${(e as Error).message}`); } };
test('the status line tells monitoring and retry logic the truth', () => { assert.match(head.split('\n')[0], /^HTTP\/1\.1 422\b/, 'the first line'); });
test('the content type announces the format', () => { assert.match(head, /^content-type:\s*application\/problem\+json/im); });
test('a program can branch on type, and a person can read the rest', () => {
  assert.equal(body().type, 'https://api.example.com/problems/daily-limit-exceeded');
  assert.equal(body().status, 422, 'status in the body');
  for (const member of ['title', 'detail']) assert.ok(typeof body()[member] === 'string' && body()[member].length >= 10, `${member} should be a readable sentence`);
});
test('the ID is a string', () => { assert.equal(body().orderId, '55'); });
test('money is a whole number of the smallest unit, with its currency', () => {
  assert.equal(body().limit?.amount, 500000, 'limit.amount, in poisha'); assert.equal(body().limit?.currency, 'BDT');
});
test('the time is in UTC and nobody has to guess the zone', () => {
  assert.match(body().resetsAt, /^2026-10-1\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$/);
  assert.equal(Date.parse(body().resetsAt), Date.UTC(2026, 9, 10, 18), 'midnight in Dhaka is 18:00 UTC on the day before');
});
test('no SQL, table or machine name leaks out', () => { assert.ok(!/sqlstate|constraint|relation|internal|db-\d|5432/i.test(text), 'something in the answer describes your database'); });
```

```http solution
HTTP/1.1 422 Unprocessable Content
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/daily-limit-exceeded",
  "title": "The daily limit is exceeded",
  "status": 422,
  "detail": "This order would take you over your limit of 5,000 BDT per day. The limit resets at midnight, Dhaka time.",
  "orderId": "55",
  "limit": { "amount": 500000, "currency": "BDT" },
  "resetsAt": "2026-10-10T18:00:00Z"
}
```

```http wrong | Writes the local time and adds a Z to it
HTTP/1.1 422 Unprocessable Content
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/daily-limit-exceeded",
  "title": "The daily limit is exceeded",
  "status": 422,
  "detail": "This order would take you over your limit of 5,000 BDT per day.",
  "orderId": "55",
  "limit": { "amount": 500000, "currency": "BDT" },
  "resetsAt": "2026-10-11T00:00:00Z"
}
```

```http wrong | Keeps 200 in the status line, so every monitor counts it as a success
HTTP/1.1 200 OK
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/daily-limit-exceeded",
  "title": "The daily limit is exceeded",
  "status": 422,
  "detail": "This order would take you over your limit of 5,000 BDT per day.",
  "orderId": "55",
  "limit": { "amount": 500000, "currency": "BDT" },
  "resetsAt": "2026-10-10T18:00:00Z"
}
```

hint: The status for "well formed, and the content breaks a rule" is 422.
hint: Midnight in Dhaka comes six hours before midnight in UTC, so it is 18:00 on the previous day there.
why: The partner's program can now do something: wait until `resetsAt`, or split the order by comparing with `limit.amount`. Before, the only way to find out was to search a sentence for the word "limit", and that breaks on the day somebody corrects the wording.

## code | page | Page through a list that will not hold still
see: pagination

Write `list(photos, query)` for `GET /photos`. The array comes in no particular order. Return the photos newest first by `createdAt`, and photos with the same time by `id`, highest first. Times are ISO strings in UTC, so text comparison sorts them.

- `query.limit` is the text from the URL, or missing. The default is 20, and the server never returns more than 100 or fewer than 1. If it is not a whole number, answer `{ status: 400 }`.
- `query.after` is a cursor that an earlier answer contained, or missing. A cursor that you did not make is a `400` as well.
- Otherwise answer `{ status: 200, items, nextCursor }`. `nextCursor` is `null` when nothing follows.

Paging must work while photos are added and deleted, even the one that the cursor was made from.

```ts setup
interface Photo { id: string; createdAt: string }
type Answer = { status: 400 } | { status: 200; items: Photo[]; nextCursor: string | null };
```

```ts starter
function list(photos: Photo[], query: { limit?: string; after?: string }): Answer {
  const offset = Number(query.after ?? 0);
  const size = Number(query.limit ?? 20);
  const sorted = [...photos].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return { status: 200, items: sorted.slice(offset, offset + size), nextCursor: String(offset + size) };
}
```

```ts tests
const at = (n: number) => `2026-10-10T08:${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}Z`;
const photo = (n: number, time = n): Photo => ({ id: `p${String(n).padStart(4, '0')}`, createdAt: at(time) });
const ok = (a: Answer) => { if (a.status !== 200) throw new Error(`expected 200, got ${a.status}`); return a; };
const ids = (a: Answer) => ok(a).items.map((p) => p.id).join(' ');
/** Reads every page. `between` runs after each page and may change the list. */
const readAll = (photos: Photo[], limit: string, between: (page: number) => void = () => {}) => {
  const seen: string[] = []; let after: string | undefined;
  for (let page = 1; page <= 500; page += 1) {
    const a = ok(list(photos, { limit, after })); seen.push(...a.items.map((p) => p.id));
    if (a.nextCursor === null) return seen;
    after = a.nextCursor; between(page);
  }
  throw new Error('500 pages and still no end');
};
test('newest first, three at a time, and then the end', () => {
  const photos = [3, 1, 7, 5, 2, 6, 4].map((n) => photo(n));
  const first = ok(list(photos, { limit: '3' }));
  assert.equal(ids(first), 'p0007 p0006 p0005');
  assert.equal(ids(list(photos, { limit: '3', after: first.nextCursor! })), 'p0004 p0003 p0002');
  assert.equal(readAll(photos.slice(0, 6), '3').length, 6, 'when the last page is full, nothing follows it');
  assert.equal(ok(list(photos.slice(0, 6), { limit: '6' })).nextCursor, null);
});
test('a new photo at the top does not repeat anything', () => {
  const photos = [1, 2, 3, 4, 5, 6, 7].map((n) => photo(n));
  assert.equal(readAll(photos, '3', (page) => { if (page === 1) photos.push(photo(8)); }).join(' '), 'p0007 p0006 p0005 p0004 p0003 p0002 p0001');
});
test('deleting the last photo of a page, or any other, skips nothing', () => {
  const photos = [1, 2, 3, 4, 5, 6, 7].map((n) => photo(n));
  assert.equal(readAll(photos, '3', (page) => { if (page === 1) { photos.splice(4, 1); photos.splice(5, 1); } }).join(' '), 'p0007 p0006 p0005 p0004 p0003 p0002 p0001');
});
test('250 photos from one import share the same second', () => {
  const photos = Array.from({ length: 250 }, (_, i) => photo((i * 7) % 250, 30));
  assert.equal(new Set(readAll(photos, '20')).size, 250, 'different photos seen');
});
test('the server decides the size of a page', () => {
  const photos = Array.from({ length: 250 }, (_, i) => photo(i));
  assert.equal(ok(list(photos, {})).items.length, 20, 'default');
  assert.equal(ok(list(photos, { limit: '1000000' })).items.length, 100, 'maximum');
  assert.equal(ok(list(photos, { limit: '0' })).items.length, 1, 'minimum');
});
test('nonsense gets a 400 and does not crash', () => {
  const photos = [1, 2, 3].map((n) => photo(n));
  assert.equal(list(photos, { limit: 'ten' }).status, 400);
  for (const after of ['banana', '%%%', btoa('null'), btoa('{"a":1}')]) assert.equal(list(photos, { after }).status, 400, `cursor ${after}`);
});
test('a limit that only begins like a number is nonsense too', () => {
  for (const limit of ['2.5', '10abc']) assert.equal(list([photo(1)], { limit }).status, 400, `limit ${limit}`);
});
```

```ts solution
const encode = (p: Photo) => btoa(JSON.stringify([p.createdAt, p.id]));
function decode(cursor: string): Photo | null {
  try {
    const value: unknown = JSON.parse(atob(cursor));
    if (!Array.isArray(value) || value.length !== 2 || !value.every((v) => typeof v === 'string')) return null;
    return { createdAt: value[0], id: value[1] };
  } catch { return null; }
}
/** Below zero if a comes before b in the list. */
const order = (a: Photo, b: Photo) =>
  a.createdAt !== b.createdAt ? (a.createdAt > b.createdAt ? -1 : 1) : a.id > b.id ? -1 : a.id < b.id ? 1 : 0;

function list(photos: Photo[], query: { limit?: string; after?: string }): Answer {
  if (query.limit !== undefined && !/^-?\d+$/.test(query.limit)) return { status: 400 };
  const size = Math.min(Math.max(Number(query.limit ?? 20), 1), 100);
  const after = query.after === undefined ? null : decode(query.after);
  if (query.after !== undefined && after === null) return { status: 400 };

  const rest = photos.filter((p) => !after || order(after, p) < 0).sort(order);
  const items = rest.slice(0, size);
  return { status: 200, items, nextCursor: rest.length > size ? encode(items[size - 1]) : null };
}
```

```ts wrong | Puts only the time into the cursor, so photos from the same second are lost
function list(photos: Photo[], query: { limit?: string; after?: string }): Answer {
  if (query.limit !== undefined && !/^-?\d+$/.test(query.limit)) return { status: 400 };
  const size = Math.min(Math.max(Number(query.limit ?? 20), 1), 100);
  let after = '';
  if (query.after !== undefined) { try { after = atob(query.after); } catch { return { status: 400 }; } if (!/^\d{4}-/.test(after)) return { status: 400 }; }
  const rest = photos.filter((p) => !after || p.createdAt < after).sort((a, b) => (a.createdAt < b.createdAt || (a.createdAt === b.createdAt && a.id < b.id) ? 1 : -1));
  const items = rest.slice(0, size);
  return { status: 200, items, nextCursor: rest.length > size ? btoa(items[size - 1].createdAt) : null };
}
```

```ts wrong | Looks up the photo behind the cursor, which may have been deleted
function list(photos: Photo[], query: { limit?: string; after?: string }): Answer {
  if (query.limit !== undefined && !/^-?\d+$/.test(query.limit)) return { status: 400 };
  const size = Math.min(Math.max(Number(query.limit ?? 20), 1), 100);
  const sorted = [...photos].sort((a, b) => (a.createdAt < b.createdAt || (a.createdAt === b.createdAt && a.id < b.id) ? 1 : -1));
  let start = 0;
  if (query.after !== undefined) {
    let id = ''; try { id = atob(query.after); } catch { return { status: 400 }; }
    if (!/^p\d+$/.test(id)) return { status: 400 };
    start = sorted.findIndex((p) => p.id === id) + 1;
  }
  const items = sorted.slice(start, start + size);
  return { status: 200, items, nextCursor: start + size < sorted.length ? btoa(items[items.length - 1].id) : null };
}
```
```ts wrong | reads as much of the limit as looks like a number
function list(photos: Photo[], query: { limit?: string; after?: string }): Answer {
  let size = 20;
  if (query.limit !== undefined) {
    const n = parseInt(query.limit, 10); if (Number.isNaN(n)) return { status: 400 };
    size = Math.max(1, Math.min(100, n));
  }
  let cur: [string, string] | null = null;
  if (query.after !== undefined) {
    try { const v = JSON.parse(atob(query.after)); if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => typeof x === 'string')) return { status: 400 }; cur = v as [string, string]; }
    catch { return { status: 400 }; }
  }
  const cmp = (a: Photo, b: Photo) => a.createdAt !== b.createdAt ? (a.createdAt < b.createdAt ? 1 : -1) : a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  let rest = [...photos].sort(cmp);
  if (cur) { const [createdAt, id] = cur; rest = rest.filter((p) => cmp({ createdAt, id }, p) < 0); }
  const items = rest.slice(0, size);
  const last = items[items.length - 1];
  return { status: 200, items, nextCursor: rest.length > size ? btoa(JSON.stringify([last.createdAt, last.id])) : null };
}
```
hint: A cursor is a position, not a photo. Encode both sort values, `createdAt` and `id`, and later keep every photo that sorts after that pair.
hint: `btoa` and `atob` turn text into base64 and back. `atob` and `JSON.parse` both throw on nonsense, so one `try` around them covers most broken cursors.
hint: Something follows if more than `size` photos are left. That is why the chapter's SQL asks for one extra row.
why: The export of a customer with a million photos runs for an hour while the customer goes on uploading. With offsets it would repeat some photos and miss others, and nobody would notice until the customer compares the numbers.

## code | loader | Load fifty authors with one query
see: graphql

In GraphQL each field is resolved by its own function, so a screen with 50 photos calls `load(authorId)` 50 times. Finish `Loader` so that the calls made at the same moment become one query.

- `load(id)` returns a promise of the row, or of `null` if the row does not exist.
- All ids asked for before the current code gives up control go into **one** call of `fetchMany(ids)`, and each id appears in it once.
- An id that this loader has loaded before is not fetched again.
- If `fetchMany` fails, every waiting `load` fails too, and a later `load` of the same id tries again.

```ts setup
interface User { id: string; name: string }
class Db {
  queries: string[][] = []; up = true;
  fetchUsers = async (ids: string[]): Promise<Map<string, User>> => {
    this.queries.push([...ids]);
    if (!this.up) throw new Error('database down');
    return new Map(ids.filter((id) => id !== 'u404').map((id) => [id, { id, name: `name of ${id}` }]));
  };
}
```

```ts starter
class Loader<T> {
  constructor(private fetchMany: (ids: string[]) => Promise<Map<string, T>>) {}

  async load(id: string): Promise<T | null> {
    const rows = await this.fetchMany([id]);
    return rows.get(id) ?? null;
  }
}
```

```ts tests
const feed = Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, authorId: `u${i % 12}` }));
test('50 photos by 12 authors take one query for the authors', async () => {
  const db = new Db(); const users = new Loader(db.fetchUsers);
  const screen = await Promise.all(feed.map(async (p) => ({ ...p, author: (await users.load(p.authorId))?.name })));
  assert.equal(db.queries.length, 1, 'queries');
  assert.equal(db.queries[0].length, 12, 'ids in the query, each once');
  assert.equal(screen[13].author, 'name of u1'); assert.equal(screen[49].author, 'name of u1');
});
test('the next screen asks only for what is new', async () => {
  const db = new Db(); const users = new Loader(db.fetchUsers);
  await Promise.all(['u1', 'u2'].map((id) => users.load(id)));
  await Promise.all(['u2', 'u3'].map((id) => users.load(id)));
  assert.deepEqual(db.queries, [['u1', 'u2'], ['u3']]);
});
test('an author who deleted the account is null, and the others are not affected', async () => {
  const users = new Loader(new Db().fetchUsers);
  const [gone, here] = await Promise.all([users.load('u404'), users.load('u1')]);
  assert.equal(gone, null); assert.equal(here?.name, 'name of u1');
});
test('a failure reaches everyone who waits, and is not remembered', async () => {
  const db = new Db(); const users = new Loader(db.fetchUsers); db.up = false;
  const both = await Promise.allSettled([users.load('u1'), users.load('u2')]);
  assert.deepEqual(both.map((r) => r.status), ['rejected', 'rejected']);
  db.up = true;
  assert.equal((await users.load('u1'))?.id, 'u1', 'the second attempt');
});
test('an id that does not exist is not asked for again', async () => {
  const db = new Db(); const users = new Loader(db.fetchUsers);
  assert.equal(await users.load('u404'), null);
  assert.equal(await users.load('u404'), null);
  assert.equal(db.queries.length, 1, 'queries');
});
```

```ts solution
class Loader<T> {
  private known = new Map<string, Promise<T | null>>();
  private batch: { ids: string[]; rows: Promise<Map<string, T>> } | null = null;
  constructor(private fetchMany: (ids: string[]) => Promise<Map<string, T>>) {}

  load(id: string): Promise<T | null> {
    const before = this.known.get(id);
    if (before) return before;

    if (!this.batch) {
      const ids: string[] = [];
      const rows = Promise.resolve().then(() => { this.batch = null; return this.fetchMany(ids); });
      this.batch = { ids, rows };
    }
    this.batch.ids.push(id);
    const row = this.batch.rows.then((rows) => rows.get(id) ?? null);
    this.known.set(id, row);
    row.catch(() => this.known.delete(id));
    return row;
  }
}
```

```ts wrong | Remembers rows but still sends one query for each id
class Loader<T> {
  private known = new Map<string, Promise<T | null>>();
  constructor(private fetchMany: (ids: string[]) => Promise<Map<string, T>>) {}
  load(id: string): Promise<T | null> {
    const before = this.known.get(id); if (before) return before;
    const row = this.fetchMany([id]).then((rows) => rows.get(id) ?? null);
    this.known.set(id, row); row.catch(() => this.known.delete(id));
    return row;
  }
}
```

```ts wrong | Remembers the failure, so the author is gone until the server restarts
class Loader<T> {
  private known = new Map<string, Promise<T | null>>();
  private batch: { ids: string[]; rows: Promise<Map<string, T>> } | null = null;
  constructor(private fetchMany: (ids: string[]) => Promise<Map<string, T>>) {}
  load(id: string): Promise<T | null> {
    const before = this.known.get(id); if (before) return before;
    if (!this.batch) { const ids: string[] = []; this.batch = { ids, rows: Promise.resolve().then(() => { this.batch = null; return this.fetchMany(ids); }) }; }
    this.batch.ids.push(id);
    const row = this.batch.rows.then((rows) => rows.get(id) ?? null);
    this.known.set(id, row);
    return row;
  }
}
```
```ts wrong | forgets the ids that had no row
class Loader<T> {
  private cache = new Map<string, Promise<T | null>>();
  private queue: { id: string; res: (v: T | null) => void; rej: (e: unknown) => void }[] = [];
  constructor(private fetchMany: (ids: string[]) => Promise<Map<string, T>>) {}
  load(id: string): Promise<T | null> {
    const hit = this.cache.get(id);
    if (hit) return hit;
    const p = new Promise<T | null>((res, rej) => {
      if (!this.queue.length) queueMicrotask(() => this.flush());
      this.queue.push({ id, res, rej });
    });
    this.cache.set(id, p);
    return p;
  }
  private async flush() {
    const batch = this.queue; this.queue = [];
    try { const rows = await this.fetchMany(batch.map((b) => b.id)); for (const b of batch) { if (!rows.has(b.id)) this.cache.delete(b.id); b.res(rows.get(b.id) ?? null); } }
    catch (e) { for (const b of batch) { this.cache.delete(b.id); b.rej(e); } }
  }
}
```
hint: The first `load` starts a batch and plans the query. The later ones only add their id to it.
hint: `Promise.resolve().then(…)` runs after the current code has finished, when all 50 calls have been made.
hint: Keep the promise of each id in a `Map`. The same id then gets the same promise, and nothing is fetched twice.
why: Fifty small queries are cheap one by one, and together they ask for fifty connections from a pool that may have twenty. Make one loader for each request and never one for the whole server: what it remembers belongs to one user's permissions and to one moment.

## code | proto | Read a message from the future
see: grpc

Protocol Buffers send numbers in place of field names. A message is a row of fields, and each starts with a tag: `field number * 8 + wire type`. This client knows three wire types:

| Wire type | What follows the tag |
|---|---|
| 0 | a whole number, as a varint |
| 1 | 8 bytes, whatever they mean |
| 2 | a length as a varint, then that many bytes of UTF-8 text |

A varint holds 7 bits per byte, the lowest bits first. The top bit of a byte is 1 if another byte follows. Tags and lengths are varints as well.

Write `decode(bytes, fields)`. `fields` maps the field numbers this client knows to names. Skip every field it does not know. The values fit into a JavaScript number, but not into 32 bits.

```ts setup
/** The newer service: builds a message from [field number, value] pairs. A bigint is sent as 8 raw bytes. */
function encode(pairs: [number, string | number | bigint][]): Uint8Array {
  const out: number[] = [];
  const varint = (n: number) => { while (n > 127) { out.push((n % 128) + 128); n = Math.floor(n / 128); } out.push(n); };
  for (const [field, value] of pairs) {
    if (typeof value === 'number') { varint(field * 8); varint(value); }
    else if (typeof value === 'bigint') { varint(field * 8 + 1); for (let i = 0n; i < 8n; i += 1n) out.push(Number((value >> (8n * i)) & 255n)); }
    else { const text = new TextEncoder().encode(value); varint(field * 8 + 2); varint(text.length); out.push(...text); }
  }
  return new Uint8Array(out);
}
```

```ts starter
function decode(bytes: Uint8Array, fields: Record<number, string>): Record<string, string | number> {
  return JSON.parse(new TextDecoder().decode(bytes));
}
```

```ts tests
const V1 = { 1: 'id', 2: 'url', 3: 'caption', 4: 'created_at_ms' };
test('two small fields', () => { assert.deepEqual(decode(encode([[1, '871'], [4, 42]]), V1), { id: '871', created_at_ms: 42 }); });
test('a time in milliseconds does not fit into 32 bits', () => {
  assert.deepEqual(decode(encode([[4, 1791621000000]]), V1), { created_at_ms: 1791621000000 });
});
test('a caption of 300 characters, and one in Bengali', () => {
  assert.equal(decode(encode([[3, 'x'.repeat(300)]]), V1).caption, 'x'.repeat(300));
  assert.equal(decode(encode([[3, 'সমুদ্রের ঢেউ'], [1, '7']]), V1).caption, 'সমুদ্রের ঢেউ', 'the length counts bytes, not letters');
});
test('version 2 added a place, a counter and a score, and this client does not mind', () => {
  const v2 = encode([[1, '871'], [5, 'Cox’s Bazar'], [20, 123456], [6, 4614256656552045848n], [2, '/i/871.jpg']]);
  assert.deepEqual(decode(v2, V1), { id: '871', url: '/i/871.jpg' });
});
test('the order of the fields does not matter', () => {
  assert.deepEqual(decode(encode([[4, 9], [2, '/a'], [1, '7']]), V1), { id: '7', url: '/a', created_at_ms: 9 });
});
test('the service used number 3 again for a view count: nothing complains, and the caption is a number', () => {
  assert.deepEqual(decode(encode([[1, '871'], [3, 1204]]), V1), { id: '871', caption: 1204 });
});
```

```ts solution
function decode(bytes: Uint8Array, fields: Record<number, string>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  let at = 0;
  const varint = () => {
    let value = 0;
    for (let unit = 1; ; unit *= 128) {
      const byte = bytes[at];
      at += 1;
      value += (byte % 128) * unit;
      if (byte < 128) return value;
    }
  };
  while (at < bytes.length) {
    const tag = varint();
    const name = fields[Math.floor(tag / 8)];
    const type = tag % 8;
    if (type === 1) { at += 8; continue; }
    const number = varint();
    if (type === 0) {
      if (name) out[name] = number;
    } else {
      if (name) out[name] = new TextDecoder().decode(bytes.slice(at, at + number));
      at += number;
    }
  }
  return out;
}
```

```ts wrong | Shifts bits in 32-bit integers, so the time overflows
function decode(bytes: Uint8Array, fields: Record<number, string>): Record<string, string | number> {
  const out: Record<string, string | number> = {}; let at = 0;
  const varint = () => { let v = 0; for (let s = 0; ; s += 7) { const b = bytes[at]; at += 1; v |= (b & 127) << s; if (b < 128) return v; } };
  while (at < bytes.length) {
    const tag = varint(); const name = fields[tag >> 3];
    if (tag % 8 === 1) { at += 8; continue; }
    const n = varint();
    if (tag % 8 === 0) { if (name) out[name] = n; } else { if (name) out[name] = new TextDecoder().decode(bytes.slice(at, at + n)); at += n; }
  }
  return out;
}
```

```ts wrong | Stops at the first field it does not know
function decode(bytes: Uint8Array, fields: Record<number, string>): Record<string, string | number> {
  const out: Record<string, string | number> = {}; let at = 0;
  const varint = () => { let v = 0; for (let u = 1; ; u *= 128) { const b = bytes[at]; at += 1; v += (b % 128) * u; if (b < 128) return v; } };
  while (at < bytes.length) {
    const tag = varint(); const name = fields[Math.floor(tag / 8)];
    if (!name) break;
    const n = varint();
    if (tag % 8 === 0) out[name] = n; else { out[name] = new TextDecoder().decode(bytes.slice(at, at + n)); at += n; }
  }
  return out;
}
```

hint: Write a helper that reads one varint and moves the position. Tags, lengths and numbers all go through it.
hint: Multiply by 128 for each further byte and use `+`. The operators `<<` and `|` cut everything to 32 bits.
hint: Even a field you skip has to be read to its end, or the next tag is looked for in the wrong place. The wire type tells you how long it is.
why: That old client reads new messages because the type in each tag says how far to jump. The last test is the reason why a number must never be used again: both sides are correct, no error is raised, and the data is wrong.
