---
title: Keep the promises that HTTP makes for you
minutes: 55
goal: Decide which failed requests may be sent again, stop two editors from overwriting each other, write a shared cache that follows the headers, and check a certificate chain the way a browser does.
---
Proxies, browsers and caches read your methods, status codes and headers, and act on them without asking you. In this lab you write four of those readers. Afterwards you will know what each header sets in motion.

## code | retry | Decide what may be sent again
see: methods

A client library has to decide what to do after a request that did not work. Write `waitBeforeRetry(req, outcome)`. It returns the number of milliseconds to wait before sending the same request again, or `null` if it must not be repeated.

- `'connection lost'`, `500`, `502`, `503` and `504` leave open whether the server acted. Repeat only what is harmless twice: the idempotent methods of the chapter, or any request that carries an idempotency key.
- `429` means the server turned the request away without acting, so any request may be repeated.
- Every other status is an answer. Do not repeat it.
- If the response names `retryAfter`, in seconds, wait that long. Otherwise wait 1,000 ms.

```ts setup
interface Req { method: string; idempotencyKey?: string }
type Outcome = 'connection lost' | { status: number; retryAfter?: number };
```

```ts starter
function waitBeforeRetry(req: Req, outcome: Outcome): number | null {
  if (outcome === 'connection lost' || outcome.status >= 400) return 1000;
  return null;
}
```

```ts tests
const lost = 'connection lost' as const;
test('reads and full replacements may go out again', () => {
  for (const method of ['GET', 'HEAD', 'OPTIONS', 'QUERY', 'PUT', 'DELETE']) assert.equal(waitBeforeRetry({ method }, lost), 1000, method);
});
test('a payment that may already have happened is not sent twice', () => {
  assert.equal(waitBeforeRetry({ method: 'POST' }, lost), null, 'POST after a lost connection');
  assert.equal(waitBeforeRetry({ method: 'POST' }, { status: 504 }), null, 'POST after 504: the proxy gave up, the server may not have');
  assert.equal(waitBeforeRetry({ method: 'PATCH' }, { status: 502 }), null, 'PATCH after 502');
});
test('with an idempotency key the server recognizes the repeat', () => {
  assert.equal(waitBeforeRetry({ method: 'POST', idempotencyKey: '7f1c' }, { status: 504 }), 1000);
});
test('429 is a no from the door: any request may come back later', () => {
  assert.equal(waitBeforeRetry({ method: 'POST' }, { status: 429, retryAfter: 30 }), 30_000);
  assert.equal(waitBeforeRetry({ method: 'GET' }, { status: 429 }), 1000);
});
test('Retry-After is respected for 503 too', () => { assert.equal(waitBeforeRetry({ method: 'GET' }, { status: 503, retryAfter: 120 }), 120_000); });
test('a wrong request stays wrong', () => {
  for (const status of [400, 401, 403, 404, 409, 410, 412, 422]) assert.equal(waitBeforeRetry({ method: 'GET' }, { status }), null, `status ${status}`);
  assert.equal(waitBeforeRetry({ method: 'GET' }, { status: 200 }), null);
});
```

```ts solution
const IDEMPOTENT = new Set(['GET', 'HEAD', 'OPTIONS', 'QUERY', 'PUT', 'DELETE']);
const UNKNOWN = new Set([500, 502, 503, 504]);

function waitBeforeRetry(req: Req, outcome: Outcome): number | null {
  const status = outcome === 'connection lost' ? 0 : outcome.status;
  const wait = outcome === 'connection lost' ? 1000 : (outcome.retryAfter ?? 1) * 1000;
  if (status === 429) return wait;
  if (status !== 0 && !UNKNOWN.has(status)) return null;
  return IDEMPOTENT.has(req.method) || req.idempotencyKey !== undefined ? wait : null;
}
```

```ts wrong | Repeats a POST after a timeout, and the customer pays twice
function waitBeforeRetry(req: Req, outcome: Outcome): number | null {
  if (outcome === 'connection lost') return 1000;
  if ([429, 500, 502, 503, 504].includes(outcome.status)) return (outcome.retryAfter ?? 1) * 1000;
  return null;
}
```

```ts wrong | Retries only safe methods, and gives up on PUT and DELETE
function waitBeforeRetry(req: Req, outcome: Outcome): number | null {
  const safe = ['GET', 'HEAD', 'OPTIONS', 'QUERY'].includes(req.method) || req.idempotencyKey !== undefined;
  if (outcome === 'connection lost') return safe ? 1000 : null;
  if (outcome.status === 429) return (outcome.retryAfter ?? 1) * 1000;
  return [500, 502, 503, 504].includes(outcome.status) && safe ? (outcome.retryAfter ?? 1) * 1000 : null;
}
```

hint: Sort the outcomes into three groups first: the server said no, the server gave an answer, and nobody knows.
hint: Safe and idempotent are different lists. PUT and DELETE change something, and doing them twice changes nothing more.
why: Browsers and proxies apply rules like these to your API today. A `GET /photos/42/delete` that somebody added in a hurry gets repeated and prefetched like any other read.

## code | ifmatch | Stop the silent overwrite
see: headers

Ana and Ben open the same photo record, and both save. Without a check, the second save erases the first. Write both sides of the fix.

`put(store, id, body, ifMatch)` is the server. It answers `404` for an unknown id, `428` if the client sent no `ifMatch`, and `412` if `ifMatch` is not the current ETag. Otherwise it stores `body`, raises the version by one and answers `200`. Send the current `etag` with every answer except the 404.

`edit(api, id, change)` is the client. It reads the record, applies `change` to it and sends it back with the ETag it read. After a `412` it starts again from a fresh copy, up to 5 attempts in all. Return whether it was saved.

```ts setup
interface Photo { caption: string; tags: string[] }
interface Row { body: Photo; version: number }
interface Answer { status: number; etag?: string }
interface Api {
  get(id: string): { body: Photo; etag: string };
  put(id: string, body: Photo, ifMatch?: string): Answer;
}
const etagOf = (row: Row) => `"v${row.version}"`;
```

```ts starter
function put(store: Map<string, Row>, id: string, body: Photo, ifMatch?: string): Answer {
  const row = store.get(id);
  if (!row) return { status: 404 };
  row.body = body;
  row.version += 1;
  return { status: 200, etag: etagOf(row) };
}

function edit(api: Api, id: string, change: (photo: Photo) => Photo): boolean {
  const { body } = api.get(id);
  return api.put(id, change(body)).status === 200;
}
```

```ts tests
const setup = () => new Map<string, Row>([['42', { body: { caption: 'Waves', tags: [] }, version: 3 }]]);
const connect = (store: Map<string, Row>, beforePut: () => void = () => {}): Api => ({
  get: (id) => { const row = store.get(id)!; return { body: structuredClone(row.body), etag: etagOf(row) }; },
  put: (id, body, ifMatch) => { beforePut(); return put(store, id, body, ifMatch); },
});
test('an update with the current ETag goes through and gets a new one', () => {
  const store = setup();
  assert.deepEqual(put(store, '42', { caption: 'Big waves', tags: [] }, '"v3"'), { status: 200, etag: '"v4"' });
  assert.equal(store.get('42')!.body.caption, 'Big waves');
});
test('an update that was based on an old copy is refused with 412', () => {
  const store = setup();
  put(store, '42', { caption: 'Big waves', tags: [] }, '"v3"');
  assert.deepEqual(put(store, '42', { caption: 'Sunset', tags: [] }, '"v3"'), { status: 412, etag: '"v4"' });
  assert.equal(store.get('42')!.body.caption, 'Big waves', 'the first save must survive');
});
test('an update that does not say what it was based on is refused with 428', () => {
  const store = setup();
  assert.equal(put(store, '42', { caption: 'Sunset', tags: [] }).status, 428);
  assert.equal(store.get('42')!.version, 3);
  assert.equal(put(store, '99', { caption: 'x', tags: [] }, '"v1"').status, 404);
});
test("Ben's tag and Ana's caption both survive", () => {
  const store = setup(); let interrupted = false;
  const api = connect(store, () => { if (!interrupted) { interrupted = true; edit(connect(store), '42', (p) => ({ ...p, tags: [...p.tags, 'sea'] })); } });
  assert.equal(edit(api, '42', (p) => ({ ...p, caption: 'Storm' })), true);
  assert.deepEqual(store.get('42')!.body, { caption: 'Storm', tags: ['sea'] });
});
test('a client that loses every race gives up after 5 attempts', () => {
  const store = setup(); let puts = 0;
  const api = connect(store, () => { puts += 1; store.get('42')!.version += 1; });
  assert.equal(edit(api, '42', (p) => ({ ...p, caption: 'Storm' })), false);
  assert.equal(puts, 5, 'attempts');
});
```

```ts solution
function put(store: Map<string, Row>, id: string, body: Photo, ifMatch?: string): Answer {
  const row = store.get(id);
  if (!row) return { status: 404 };
  if (ifMatch === undefined) return { status: 428, etag: etagOf(row) };
  if (ifMatch !== etagOf(row)) return { status: 412, etag: etagOf(row) };
  row.body = body;
  row.version += 1;
  return { status: 200, etag: etagOf(row) };
}

function edit(api: Api, id: string, change: (photo: Photo) => Photo): boolean {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { body, etag } = api.get(id);
    const answer = api.put(id, change(body), etag);
    if (answer.status !== 412) return answer.status === 200;
  }
  return false;
}
```

```ts wrong | Answers a 412 by sending the same old body with the new ETag
function put(store: Map<string, Row>, id: string, body: Photo, ifMatch?: string): Answer {
  const row = store.get(id);
  if (!row) return { status: 404 };
  if (ifMatch === undefined) return { status: 428, etag: etagOf(row) };
  if (ifMatch !== etagOf(row)) return { status: 412, etag: etagOf(row) };
  row.body = body; row.version += 1;
  return { status: 200, etag: etagOf(row) };
}
function edit(api: Api, id: string, change: (photo: Photo) => Photo): boolean {
  const { body, etag } = api.get(id);
  const mine = change(body);
  let answer = api.put(id, mine, etag);
  for (let i = 0; i < 4 && answer.status === 412; i += 1) answer = api.put(id, mine, answer.etag);
  return answer.status === 200;
}
```

```ts wrong | Lets an update without If-Match through, so old clients keep overwriting
function put(store: Map<string, Row>, id: string, body: Photo, ifMatch?: string): Answer {
  const row = store.get(id);
  if (!row) return { status: 404 };
  if (ifMatch !== undefined && ifMatch !== etagOf(row)) return { status: 412, etag: etagOf(row) };
  row.body = body; row.version += 1;
  return { status: 200, etag: etagOf(row) };
}
function edit(api: Api, id: string, change: (photo: Photo) => Photo): boolean {
  for (let i = 0; i < 5; i += 1) { const { body, etag } = api.get(id); const a = api.put(id, change(body), etag); if (a.status !== 412) return a.status === 200; }
  return false;
}
```

hint: Check before you write: is the row there, did the client send a tag, is the tag the current one?
hint: In `edit`, the read belongs inside the loop. The change has to be applied to the newest copy each time.
why: The refused client lost nothing. It knows that something changed, and it can merge, retry or ask the user. No lock was held while Ana was thinking about her caption, so a closed laptop cannot block anyone.

## code | cache | Write a shared cache that obeys the headers
see: caching

Finish `SharedCache.get(url, now)`, the decision from the chapter's figure. Times are in seconds. `directives(response)` gives you the `Cache-Control` header as a `Map`. Return the `body` and say where it came `from`:

- `'cache'`: a stored copy that is still fresh, meaning its age is below its lifetime. The lifetime is `s-maxage`, or else `max-age`, or else 0. With `no-cache` a copy is never fresh.
- `'revalidated'`: a stale copy, confirmed by `origin.fetch(url, etag)` with a `304`. Its age starts again at 0.
- `'origin'`: a new response. Store it, unless it says `private` or `no-store`.
- `'stale'`: the origin answered with a 5xx, and the stale copy allows `stale-if-error=N` and is no more than N seconds past its lifetime. The chapter names one directive that switches this rule off.

If the origin fails and no copy may be used, return its body as `'origin'` and store nothing.

```ts setup
interface Res { status: number; body: string; etag: string; cacheControl: string }
class Origin {
  full = 0; checks = 0; up = true;
  private pages = new Map<string, { body: string; cacheControl: string }>();
  publish(url: string, body: string, cacheControl: string) { this.pages.set(url, { body, cacheControl }); }
  fetch(url: string, ifNoneMatch?: string): Res {
    if (!this.up) return { status: 503, body: 'down', etag: '', cacheControl: 'no-store' };
    const page = this.pages.get(url)!; const etag = `"${page.body}"`;
    if (ifNoneMatch === etag) { this.checks += 1; return { status: 304, body: '', etag, cacheControl: page.cacheControl }; }
    this.full += 1; return { status: 200, etag, ...page };
  }
}
const directives = (res: Res) => new Map(res.cacheControl.split(',').map((d) => { const [k, v] = d.trim().split('='); return [k, Number(v ?? 0)] as const; }));
```

```ts starter
class SharedCache {
  private stored = new Map<string, { res: Res; at: number }>();
  constructor(private origin: Origin) {}

  get(url: string, now: number): { body: string; from: 'cache' | 'revalidated' | 'origin' | 'stale' } {
    const copy = this.stored.get(url);
    if (copy) return { body: copy.res.body, from: 'cache' };
    const res = this.origin.fetch(url);
    this.stored.set(url, { res, at: now });
    return { body: res.body, from: 'origin' };
  }
}
```

```ts tests
const start = (cacheControl: string) => { const origin = new Origin(); origin.publish('/p', 'one', cacheControl); return { origin, cache: new SharedCache(origin) }; };
test('fresh for 60 seconds, then one cheap question, then fresh again', () => {
  const { origin, cache } = start('public, max-age=60');
  assert.deepEqual([0, 59, 60, 119].map((t) => cache.get('/p', t).from), ['origin', 'cache', 'revalidated', 'cache']);
  assert.deepEqual([origin.full, origin.checks], [1, 1], 'full responses and 304 answers');
  assert.equal(cache.get('/p', 119).body, 'one', 'a 304 has no body, so the stored one is served');
});
test('a changed page replaces the copy', () => {
  const { origin, cache } = start('public, max-age=60');
  cache.get('/p', 0); origin.publish('/p', 'two', 'public, max-age=60');
  assert.equal(cache.get('/p', 30).body, 'one', 'still fresh, so nobody asked');
  assert.deepEqual(cache.get('/p', 61), { body: 'two', from: 'origin' });
});
test('one account page must never reach the next visitor', () => {
  for (const cc of ['private, max-age=60', 'no-store']) { const { cache } = start(cc); cache.get('/p', 0); assert.equal(cache.get('/p', 1).from, 'origin', cc); }
});
test('no-cache is stored and checked every time', () => {
  const { origin, cache } = start('no-cache');
  cache.get('/p', 0); assert.equal(cache.get('/p', 1).from, 'revalidated'); assert.equal(origin.full, 1);
});
test('s-maxage counts here, and max-age is for browsers', () => {
  const { cache } = start('public, max-age=0, s-maxage=600');
  cache.get('/p', 0); assert.equal(cache.get('/p', 599).from, 'cache');
});
test('while the origin is down, stale-if-error keeps the site up for a day', () => {
  const { origin, cache } = start('public, max-age=60, stale-if-error=86400');
  cache.get('/p', 0); origin.up = false;
  assert.deepEqual(cache.get('/p', 5000), { body: 'one', from: 'stale' });
  assert.equal(cache.get('/p', 60 + 86401).from, 'origin', 'after that day, the error is shown');
  origin.up = true; assert.equal(cache.get('/p', 60 + 86402).body, 'one', 'an error page must not be stored');
});
test('with s-maxage, a stale copy must not be served', () => {
  const { origin, cache } = start('public, s-maxage=60, stale-if-error=86400');
  cache.get('/p', 0); origin.up = false;
  assert.deepEqual(cache.get('/p', 61), { body: 'down', from: 'origin' });
});
```

```ts solution
class SharedCache {
  private stored = new Map<string, { res: Res; at: number }>();
  constructor(private origin: Origin) {}

  get(url: string, now: number): { body: string; from: 'cache' | 'revalidated' | 'origin' | 'stale' } {
    const copy = this.stored.get(url);
    const rules = copy ? directives(copy.res) : new Map<string, number>();
    const lifetime = rules.has('no-cache') ? 0 : rules.get('s-maxage') ?? rules.get('max-age') ?? 0;
    const age = copy ? now - copy.at : Infinity;
    if (copy && age < lifetime) return { body: copy.res.body, from: 'cache' };

    const res = this.origin.fetch(url, copy?.res.etag);
    if (copy && res.status === 304) {
      copy.at = now;
      return { body: copy.res.body, from: 'revalidated' };
    }
    if (res.status >= 500) {
      const grace = rules.has('s-maxage') ? 0 : rules.get('stale-if-error') ?? 0;
      return copy && grace > 0 && age <= lifetime + grace ? { body: copy.res.body, from: 'stale' } : { body: res.body, from: 'origin' };
    }
    const fresh = directives(res);
    if (!fresh.has('private') && !fresh.has('no-store')) this.stored.set(url, { res, at: now });
    return { body: res.body, from: 'origin' };
  }
}
```

```ts wrong | Combines s-maxage with stale-if-error, which the standard forbids
class SharedCache {
  private stored = new Map<string, { res: Res; at: number }>();
  constructor(private origin: Origin) {}
  get(url: string, now: number): { body: string; from: 'cache' | 'revalidated' | 'origin' | 'stale' } {
    const copy = this.stored.get(url); const rules = copy ? directives(copy.res) : new Map<string, number>();
    const lifetime = rules.has('no-cache') ? 0 : rules.get('s-maxage') ?? rules.get('max-age') ?? 0;
    const age = copy ? now - copy.at : Infinity;
    if (copy && age < lifetime) return { body: copy.res.body, from: 'cache' };
    const res = this.origin.fetch(url, copy?.res.etag);
    if (copy && res.status === 304) { copy.at = now; return { body: copy.res.body, from: 'revalidated' }; }
    if (res.status >= 500) return copy && age <= lifetime + (rules.get('stale-if-error') ?? -1) ? { body: copy.res.body, from: 'stale' } : { body: res.body, from: 'origin' };
    if (!directives(res).has('private') && !directives(res).has('no-store')) this.stored.set(url, { res, at: now });
    return { body: res.body, from: 'origin' };
  }
}
```

```ts wrong | Stores private responses and serves them to strangers
class SharedCache {
  private stored = new Map<string, { res: Res; at: number }>();
  constructor(private origin: Origin) {}
  get(url: string, now: number): { body: string; from: 'cache' | 'revalidated' | 'origin' | 'stale' } {
    const copy = this.stored.get(url); const rules = copy ? directives(copy.res) : new Map<string, number>();
    const lifetime = rules.has('no-cache') ? 0 : rules.get('s-maxage') ?? rules.get('max-age') ?? 0;
    const age = copy ? now - copy.at : Infinity;
    if (copy && age < lifetime) return { body: copy.res.body, from: 'cache' };
    const res = this.origin.fetch(url, copy?.res.etag);
    if (copy && res.status === 304) { copy.at = now; return { body: copy.res.body, from: 'revalidated' }; }
    if (res.status >= 500) return copy && !rules.has('s-maxage') && age <= lifetime + (rules.get('stale-if-error') ?? -1) ? { body: copy.res.body, from: 'stale' } : { body: res.body, from: 'origin' };
    if (!directives(res).has('no-store')) this.stored.set(url, { res, at: now });
    return { body: res.body, from: 'origin' };
  }
}
```

hint: Work out the lifetime of the stored copy first. If its age is below that, you are done and nobody is asked.
hint: Otherwise ask the origin once, with the copy's ETag if you have a copy. The status of that answer decides the rest: 304, 5xx or 200.
hint: The directive that forbids stale copies to shared caches is `s-maxage`.
why: The last two tests hold the same wish in two spellings, and one of them does nothing. It is easy to ship, because it looks right and works every day until the origin fails. A `CDN-Cache-Control` header with `max-age` gives the CDN its own lifetime and leaves the stale rules working.

## code | certificate | Check the chain like a browser
see: certificates

Write `verify(chain, host, now, roots)`. `chain[0]` is the certificate of the site, and each following one belongs to the authority that signed the one before. Return `'ok'`, or the first of these problems, checked in this order:

1. `'wrong name'`: `host` is not among the names of `chain[0]`. A name such as `*.example.com` stands for exactly one label in place of the star.
2. `'expired'` or `'not yet valid'`: a certificate **anywhere** in the chain is outside its dates. It is valid from `notBefore` up to and including `notAfter`.
3. `'untrusted'`: a signature does not lead to the next certificate, or the last one is not signed by a root in `roots`.

`signedBy` holds the key that made the signature. A signature fits if it equals the `key` of the next certificate, and the last one must equal the key of the root named in its `issuer`.

```ts setup
interface Cert { subject: string; names: string[]; issuer: string; key: string; signedBy: string; notBefore: number; notAfter: number }
type Roots = Map<string, string>;     // name of the authority -> its key
type Verdict = 'ok' | 'wrong name' | 'expired' | 'not yet valid' | 'untrusted';
```

```ts starter
function verify(chain: Cert[], host: string, now: number, roots: Roots): Verdict {
  const site = chain[0];
  if (now > site.notAfter) return 'expired';
  return site.names.includes(host) ? 'ok' : 'wrong name';
}
```

```ts tests
const day = (iso: string) => Date.parse(iso);
const roots: Roots = new Map([['Good Root', 'key-root']]);
const middle: Cert = { subject: 'Good Intermediate', names: [], issuer: 'Good Root', key: 'key-mid', signedBy: 'key-root', notBefore: day('2024-01-01'), notAfter: day('2029-01-01') };
const site: Cert = { subject: 'www.example.com', names: ['www.example.com', '*.shop.example.com'], issuer: 'Good Intermediate', key: 'key-site', signedBy: 'key-mid', notBefore: day('2026-11-10'), notAfter: day('2026-12-27') };
const now = day('2026-12-23');
test('the chain from the chapter is accepted', () => { assert.equal(verify([site, middle], 'www.example.com', now, roots), 'ok'); });
test('a certificate for another name proves nothing', () => {
  assert.equal(verify([site, middle], 'example.com', now, roots), 'wrong name', 'the bare domain is a name of its own');
  assert.equal(verify([site, middle], 'www.example.com.evil.example', now, roots), 'wrong name');
});
test('the star stands for one label', () => {
  assert.equal(verify([site, middle], 'eu.shop.example.com', now, roots), 'ok');
  assert.equal(verify([site, middle], 'a.eu.shop.example.com', now, roots), 'wrong name', 'two labels');
  assert.equal(verify([site, middle], 'shop.example.com', now, roots), 'wrong name', 'no label');
});
test('five days later nobody has renewed it', () => {
  assert.equal(verify([site, middle], 'www.example.com', day('2026-12-28'), roots), 'expired');
  assert.equal(verify([site, middle], 'www.example.com', day('2026-11-09'), roots), 'not yet valid');
});
test('an expired intermediate takes the site down as well', () => {
  assert.equal(verify([site, { ...middle, notAfter: day('2026-12-01') }], 'www.example.com', now, roots), 'expired');
});
test('a server that forgets to send the intermediate is not trusted', () => { assert.equal(verify([site], 'www.example.com', now, roots), 'untrusted'); });
test('a chain that somebody made at home is not trusted', () => {
  assert.equal(verify([{ ...site, signedBy: 'key-evil' }, middle], 'www.example.com', now, roots), 'untrusted', 'the issuer is only a claim, the signature counts');
  assert.equal(verify([{ ...site, signedBy: 'key-evil' }, { ...middle, key: 'key-evil', signedBy: 'key-evil' }], 'www.example.com', now, roots), 'untrusted', 'it carries the name of a good root and not its signature');
});
test('with two problems, the first in the list is reported', () => {
  assert.equal(verify([site, middle], 'example.com', day('2026-12-28'), roots), 'wrong name');
  assert.equal(verify([{ ...site, signedBy: 'key-evil' }, middle], 'www.example.com', day('2026-12-28'), roots), 'expired');
});
```

```ts solution
function verify(chain: Cert[], host: string, now: number, roots: Roots): Verdict {
  const matches = (name: string) =>
    name.startsWith('*.') ? host.includes('.') && host.slice(host.indexOf('.')) === name.slice(1) : name === host;
  if (!chain[0].names.some(matches)) return 'wrong name';

  for (const cert of chain) {
    if (now > cert.notAfter) return 'expired';
    if (now < cert.notBefore) return 'not yet valid';
  }

  const trusted = chain.every((cert, i) => {
    const signer = i + 1 < chain.length ? chain[i + 1].key : roots.get(cert.issuer);
    return signer !== undefined && cert.signedBy === signer;
  });
  return trusted ? 'ok' : 'untrusted';
}
```

```ts wrong | Believes the name of the issuer without checking the signature
function verify(chain: Cert[], host: string, now: number, roots: Roots): Verdict {
  const matches = (n: string) => (n.startsWith('*.') ? host.slice(host.indexOf('.')) === n.slice(1) : n === host);
  if (!chain[0].names.some(matches)) return 'wrong name';
  for (const c of chain) { if (now > c.notAfter) return 'expired'; if (now < c.notBefore) return 'not yet valid'; }
  const last = chain[chain.length - 1];
  return roots.has(last.issuer) && chain.every((c, i) => i + 1 >= chain.length || c.issuer === chain[i + 1].subject) ? 'ok' : 'untrusted';
}
```

```ts wrong | Looks only at the dates of the site's own certificate
function verify(chain: Cert[], host: string, now: number, roots: Roots): Verdict {
  const matches = (n: string) => (n.startsWith('*.') ? host.slice(host.indexOf('.')) === n.slice(1) : n === host);
  if (!chain[0].names.some(matches)) return 'wrong name';
  if (now > chain[0].notAfter) return 'expired';
  if (now < chain[0].notBefore) return 'not yet valid';
  return chain.every((c, i) => c.signedBy === (i + 1 < chain.length ? chain[i + 1].key : roots.get(c.issuer))) ? 'ok' : 'untrusted';
}
```

```ts wrong | Lets the star match any number of labels
function verify(chain: Cert[], host: string, now: number, roots: Roots): Verdict {
  if (!chain[0].names.some((n) => (n.startsWith('*.') ? host.endsWith(n.slice(1)) : n === host))) return 'wrong name';
  for (const c of chain) { if (now > c.notAfter) return 'expired'; if (now < c.notBefore) return 'not yet valid'; }
  return chain.every((c, i) => c.signedBy === (i + 1 < chain.length ? chain[i + 1].key : roots.get(c.issuer))) ? 'ok' : 'untrusted';
}
```
```ts wrong | checks the dates before the name
function verify(chain: Cert[], host: string, now: number, roots: Roots): Verdict {
  const match = (name: string) => name === host || (name.startsWith('*.') && host.split('.').length === name.split('.').length && host.endsWith(name.slice(1)) && host.split('.')[0] !== '');
  for (const c of chain) { if (now > c.notAfter) return 'expired'; if (now < c.notBefore) return 'not yet valid'; }
  if (!chain[0].names.some(match)) return 'wrong name';
  for (let i = 0; i < chain.length; i++) {
    const key = i + 1 < chain.length ? chain[i + 1].key : roots.get(chain[i].issuer);
    if (key === undefined || chain[i].signedBy !== key) return 'untrusted';
  }
  return 'ok';
}
```
hint: For a star name, cut the first label off the host and compare the rest with the name without its star.
hint: The key that must have signed certificate `i` is the key of certificate `i + 1`. For the last one it is the key of the root.
why: Three of these four failures are operational and not attacks: a name nobody added, a renewal nobody automated, an intermediate nobody configured. A browser cannot tell them from an attack, so it shows the same full-page warning. With certificates that last 47 days, every one of them gets eight chances a year.
