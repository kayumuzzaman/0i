---
title: Follow one request and find the wait
minutes: 45
goal: Say what each machine learns from a URL, predict the time to first byte for any kind of visit, read a slow request from curl's timings, and answer the request for photo 42 the way a careful server does.
---
You typed `https://www.example.com/photos/42` and pressed Enter. In this lab you play the parts along the way: the browser that splits the address, the clock that counts round trips, the engineer who has to find the slow step, and the application server at the end.

## code | url | Give each machine its part of the address
see: url

Write `split(url)`. It returns what each step of the journey gets to see:

- `lookup`: the host name that DNS is asked for
- `port`: the port to connect to, as a number (443 for https and 80 for http when the URL names none)
- `requestLine`: the first line of a GET request in HTTP/1.1, such as `GET /photos/42 HTTP/1.1`
- `encrypted`: whether a café's Wi-Fi router is kept from reading that line
- `local`: the part that never leaves the browser, without the `#`, or an empty string

The browser's `URL` class is there for you to use.

```ts starter
function split(url: string) {
  const u = new URL(url);
  return { lookup: u.host, port: Number(u.port), requestLine: `GET ${u.href} HTTP/1.1`, encrypted: true, local: '' };
}
```

```ts tests
test('the address from the chapter, with every part in it', () => {
  assert.deepEqual(split('https://www.example.com:443/photos/42?size=large#comments'), {
    lookup: 'www.example.com', port: 443, requestLine: 'GET /photos/42?size=large HTTP/1.1', encrypted: true, local: 'comments',
  });
});
test('a port that is not the default is for the connection, not for DNS', () => {
  const s = split('https://staging.example.com:8443/feed');
  assert.equal(s.lookup, 'staging.example.com', 'DNS knows names, not ports');
  assert.equal(s.port, 8443);
  assert.equal(s.encrypted, true, 'the scheme decides about encryption, not the port');
});
test('plain http means port 80 and no secrets', () => {
  const s = split('http://www.example.com/');
  assert.equal(s.port, 80);
  assert.equal(s.encrypted, false);
});
test('the server never hears about the fragment', () => {
  const s = split('https://www.example.com/photos/42#comment-9');
  assert.equal(s.requestLine, 'GET /photos/42 HTTP/1.1');
  assert.equal(s.local, 'comment-9');
});
```

```ts solution
function split(url: string) {
  const u = new URL(url);
  const encrypted = u.protocol === 'https:';
  return {
    lookup: u.hostname,
    port: u.port === '' ? (encrypted ? 443 : 80) : Number(u.port),
    requestLine: `GET ${u.pathname}${u.search} HTTP/1.1`,
    encrypted,
    local: u.hash.slice(1),
  };
}
```

```ts wrong | Sends the fragment to the server
function split(url: string) {
  const u = new URL(url);
  const encrypted = u.protocol === 'https:';
  return { lookup: u.hostname, port: Number(u.port) || (encrypted ? 443 : 80), requestLine: `GET ${u.pathname}${u.search}${u.hash} HTTP/1.1`, encrypted, local: u.hash.slice(1) };
}
```

```ts wrong | Asks DNS for the host and the port together
function split(url: string) {
  const u = new URL(url);
  const encrypted = u.protocol === 'https:';
  return { lookup: u.host, port: Number(u.port) || (encrypted ? 443 : 80), requestLine: `GET ${u.pathname}${u.search} HTTP/1.1`, encrypted, local: u.hash.slice(1) };
}
```

```ts wrong | Takes port 443 as the sign of encryption
function split(url: string) {
  const u = new URL(url);
  const port = u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80;
  return { lookup: u.hostname, port, requestLine: `GET ${u.pathname}${u.search} HTTP/1.1`, encrypted: port === 443, local: u.hash.slice(1) };
}
```

hint: `URL` leaves `port` empty when it is the default for the scheme, even if the address spelled it out.
hint: `host` includes the port and `hostname` does not. `search` includes its `?` and `hash` includes its `#`.
why: If a link to a photo contains `#comment-9` and the server's log never shows it, nothing is broken. The reverse matters more: anything after the `?` does reach your server and its log files, so a secret does not belong there.

## code | ttfb | Count the round trips before the first byte
see: budget

Write `firstByte(visit)`. It returns the milliseconds until the first byte of the response arrives.

- If `reuse` is `'open'`, a connection exists already. Only the request and response remain: one round trip plus the server's work.
- Otherwise add the DNS time and the setup. HTTP/1.1 and HTTP/2 need one round trip for TCP and one for TLS 1.3. HTTP/3 needs one for both together.
- If `reuse` is `'resumed'`, the browser holds keys from an earlier visit. For this task only HTTP/3 makes use of them: the request travels in the very first packet, so setup costs nothing. That is allowed only for a method that is safe to repeat, `GET` or `HEAD`. Every other method waits for the normal setup.

```ts setup
interface Visit {
  version: '1.1' | '2' | '3';
  reuse: 'none' | 'resumed' | 'open';
  method: 'GET' | 'HEAD' | 'POST' | 'DELETE';
  rtt: number; dns: number; server: number;   // all in milliseconds
}
```

```ts starter
function firstByte(v: Visit): number {
  return v.server;
}
```

```ts tests
const base: Visit = { version: '2', reuse: 'none', method: 'GET', rtt: 60, dns: 40, server: 80 };
test("the three bars of the chapter's figure: 300, 240 and 140 ms", () => {
  assert.equal(firstByte(base), 300, 'first visit over HTTP/2');
  assert.equal(firstByte({ ...base, version: '3' }), 240, 'first visit over HTTP/3');
  assert.equal(firstByte({ ...base, reuse: 'open' }), 140, 'later request on the same connection');
});
test('HTTP/1.1 sets up as slowly as HTTP/2', () => {
  assert.equal(firstByte({ ...base, version: '1.1' }), 300);
});
test('a repeat visit over HTTP/3 sends its GET in the first packet', () => {
  assert.equal(firstByte({ ...base, version: '3', reuse: 'resumed' }), 180);
});
test('a POST may not travel in that first packet', () => {
  assert.equal(firstByte({ ...base, version: '3', reuse: 'resumed', method: 'POST' }), 240, 'an attacker who captured it could send it again');
  assert.equal(firstByte({ ...base, version: '3', reuse: 'resumed', method: 'DELETE' }), 240, 'every method but GET and HEAD waits');
});
test('once a connection is open, the version makes no difference', () => {
  assert.equal(firstByte({ ...base, version: '1.1', reuse: 'open', method: 'POST' }), 140);
  assert.equal(firstByte({ ...base, version: '3', reuse: 'open', method: 'POST' }), 140);
});
test('HEAD is safe to repeat as well, and HTTP/2 does not gain from old keys in this task', () => {
  assert.equal(firstByte({ ...base, version: '3', reuse: 'resumed', method: 'HEAD' }), 180);
  assert.equal(firstByte({ ...base, version: '2', reuse: 'resumed' }), 300);
});
```

```ts solution
function firstByte(v: Visit): number {
  const exchange = v.rtt + v.server;
  if (v.reuse === 'open') return exchange;
  const repeatable = v.method === 'GET' || v.method === 'HEAD';
  const early = v.version === '3' && v.reuse === 'resumed' && repeatable;
  const setup = early ? 0 : v.version === '3' ? 1 : 2;
  return v.dns + setup * v.rtt + exchange;
}
```

```ts wrong | Lets a POST travel in the first packet, where it can be replayed
function firstByte(v: Visit): number {
  if (v.reuse === 'open') return v.rtt + v.server;
  const setup = v.version !== '3' ? 2 : v.reuse === 'resumed' ? 0 : 1;
  return v.dns + setup * v.rtt + v.rtt + v.server;
}
```

```ts wrong | Forgets that the request itself needs a round trip
function firstByte(v: Visit): number {
  if (v.reuse === 'open') return v.server;
  const early = v.version === '3' && v.reuse === 'resumed' && (v.method === 'GET' || v.method === 'HEAD');
  return v.dns + (early ? 0 : v.version === '3' ? 1 : 2) * v.rtt + v.server;
}
```

```ts wrong | Holds back only the POST
function firstByte(v: Visit): number {
  const rr = v.rtt + v.server;
  if (v.reuse === 'open') return rr;
  const setup = v.version === '3' ? (v.reuse === 'resumed' && v.method !== 'POST' ? 0 : 1) : 2;
  return v.dns + setup * v.rtt + rr;
}
```

hint: Work out the exchange first: one round trip plus the server's work. Every visit pays that.
hint: Then find the number of setup round trips: 2, 1 or 0. Multiply by `rtt` and add `dns`.
why: On the first visit, 160 of the 300 ms are over before your server has heard anything. Making the handler twice as fast saves 40 ms. Keeping the connection open saves 160.

## number | edge | See what an edge server buys
see: edge

A user in Dhaka opens the photo app for the first time over HTTP/2 with TLS 1.3. The origin is far away: 240 ms per round trip. DNS takes 40 ms and the application needs 80 ms.

Now a CDN server stands near the user, 20 ms per round trip away. The user's connection and TLS end there. The edge passes the request to the origin over a connection it already has open, and that leg takes 220 ms per round trip.

field: First byte without the CDN || 840 || 1 || ms
field: First byte through the edge, when the origin must answer || 400 || 1 || ms
field: First byte when the edge has a fresh copy of the file || 100 || 1 || ms

hint: Without the CDN, three round trips of 240 ms are needed: TCP, TLS and the request itself.
hint: Through the edge, those three cost 20 ms each. Add one round trip of 220 ms to the origin and the 80 ms of work.
hint: With a fresh copy, the origin and its 80 ms disappear from the sum.
why: The photo page cannot be cached for everyone, and the CDN still cut the wait by more than half. It did not move the origin closer. It moved the handshakes closer, and they were most of the round trips.

## code | curl | Read a slow request
see: budget

You run the chapter's `curl` command against four sites that users call "slow". Every number it prints is the time in seconds since the start, not the length of a phase.

Write `phases(t)`, which returns the length of each phase in whole milliseconds, and `slowest(t)`, which returns the name of the longest phase. The phases are `dns`, `connect`, `tls`, `wait` (from the end of the setup to the first byte) and `download`. For a plain `http://` address curl prints `0` for `tls done`: the TLS phase is then 0 and the wait begins when the connection is made.

```ts setup
interface Curl { dns: number; connected: number; tlsDone: number; firstByte: number; total: number }
interface Phases { dns: number; connect: number; tls: number; wait: number; download: number }
```

```ts starter
function phases(t: Curl): Phases {
  const ms = (s: number) => Math.round(s * 1000);
  return { dns: ms(t.dns), connect: ms(t.connected), tls: ms(t.tlsDone), wait: ms(t.firstByte), download: ms(t.total) };
}

function slowest(t: Curl): string {
  return 'download';
}
```

```ts tests
test("the chapter's first visit: 40, 60, 60, then 140 ms until the first byte", () => {
  assert.deepEqual(phases({ dns: 0.04, connected: 0.1, tlsDone: 0.16, firstByte: 0.3, total: 0.312 }), { dns: 40, connect: 60, tls: 60, wait: 140, download: 12 });
});
test('a slow name server is not a slow application', () => {
  assert.equal(slowest({ dns: 1.9, connected: 1.93, tlsDone: 1.96, firstByte: 2.07, total: 2.08 }), 'dns');
});
test('a slow query shows up between the handshake and the first byte', () => {
  assert.equal(slowest({ dns: 0.004, connected: 0.03, tlsDone: 0.058, firstByte: 2.31, total: 2.34 }), 'wait');
});
test('a 9 MB answer on a slow line is a download problem', () => {
  assert.equal(slowest({ dns: 0.004, connected: 0.03, tlsDone: 0.058, firstByte: 0.16, total: 3.9 }), 'download');
});
test('plain http has no TLS phase, and no negative one either', () => {
  assert.deepEqual(phases({ dns: 0.01, connected: 0.04, tlsDone: 0, firstByte: 0.2, total: 0.21 }), { dns: 10, connect: 30, tls: 0, wait: 160, download: 10 });
});
```

```ts solution
function phases(t: Curl): Phases {
  const ms = (from: number, to: number) => Math.round((to - from) * 1000);
  const ready = t.tlsDone === 0 ? t.connected : t.tlsDone;
  return {
    dns: ms(0, t.dns),
    connect: ms(t.dns, t.connected),
    tls: ms(t.connected, ready),
    wait: ms(ready, t.firstByte),
    download: ms(t.firstByte, t.total),
  };
}

function slowest(t: Curl): string {
  return Object.entries(phases(t)).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}
```

```ts wrong | Subtracts a TLS time of zero, so plain http gets a negative phase
function phases(t: Curl): Phases {
  const ms = (from: number, to: number) => Math.round((to - from) * 1000);
  return { dns: ms(0, t.dns), connect: ms(t.dns, t.connected), tls: ms(t.connected, t.tlsDone), wait: ms(t.tlsDone, t.firstByte), download: ms(t.firstByte, t.total) };
}
function slowest(t: Curl): string {
  return Object.entries(phases(t)).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}
```

hint: Each phase is one printed time minus the one before it.
hint: Find the moment the connection was ready first: `tlsDone`, or `connected` when `tlsDone` is 0. Two phases use it.
hint: Subtract before you round, or two rounding errors can add up to a millisecond that never happened.
why: "The site is slow" has five different owners. This split takes ten seconds to make and tells you whether to call the DNS provider, look at the network, open a trace of the application or shrink the answer.

## code | handler | Answer the request for photo 42
see: app

The request has reached your code. Finish `handle(req, app)` along the outline in the chapter. The starter answers everyone who asks.

1. A path other than `/photos/…` is a `404`. If what follows is not a whole number, such as `/photos/abc`, answer `400`.
2. `app.sessions` maps the value of the `session` header to a user name. No known user: `401`, before any data is read.
3. Get the photo from `app.cache` (a `Map` by photo ID) or, on a miss, from `app.db.photo(id)`, and keep it in the cache. No such photo: `404`. If the database throws, answer `503`.
4. If the photo is `followersOnly`, only its owner and the names in `app.followers(owner)` may see it. Everyone else gets `403`.
5. Answer `200` with the photo's title as the body, `Cache-Control: private, max-age=60` and an `ETag` of `"<id>-<version>"` with the double quotes. If the request's `if-none-match` header equals that ETag, answer `304` with an empty body.

```ts setup
interface Photo { id: number; owner: string; title: string; followersOnly: boolean; version: number }
interface Req { path: string; headers: Record<string, string> }     // header names are in lower case
interface Res { status: number; headers: Record<string, string>; body: string }
class App {
  sessions = new Map([['8f3a', 'ana'], ['77c1', 'ben'], ['02de', 'eve']]);
  cache = new Map<number, Photo>();
  queries = 0;
  up = true;
  db = {
    photo: (id: number): Photo | undefined => {
      this.queries += 1;
      if (!this.up) throw new Error('primary database down');
      return [
        { id: 42, owner: 'ana', title: 'Waves', followersOnly: true, version: 3 },
        { id: 7, owner: 'ana', title: 'Harbor', followersOnly: false, version: 1 },
      ].find((p) => p.id === id);
    },
  };
  followers(owner: string): string[] { return owner === 'ana' ? ['ben'] : []; }
}
const reply = (status: number, body = '', headers: Record<string, string> = {}): Res => ({ status, headers, body });
```

```ts starter
function handle(req: Req, app: App): Res {
  const photo = app.db.photo(Number(req.path.split('/')[2]));
  return reply(200, photo!.title);
}
```

```ts tests
const get = (app: App, path: string, session?: string, etag?: string) =>
  handle({ path, headers: { ...(session ? { session } : {}), ...(etag ? { 'if-none-match': etag } : {}) } }, app);
test('a follower gets the photo, with headers that keep it in the browser only', () => {
  const r = get(new App(), '/photos/42', '77c1');
  assert.equal(r.status, 200);
  assert.equal(r.body, 'Waves');
  const h = new Map(Object.entries(r.headers).map(([k, v]) => [k.toLowerCase(), v]));
  assert.equal(h.get('cache-control'), 'private, max-age=60');
  assert.equal(h.get('etag'), '"42-3"');
});
test('no session is 401, and it costs no query', () => {
  const app = new App();
  assert.equal(get(app, '/photos/42').status, 401);
  assert.equal(get(app, '/photos/42', 'stolen').status, 401);
  assert.equal(app.queries, 0, 'queries for someone who is not signed in');
});
test('a stranger gets 403, also when the photo is in the cache', () => {
  const app = new App();
  assert.equal(get(app, '/photos/42', '02de').status, 403, 'first request');
  assert.equal(get(app, '/photos/42', '77c1').status, 200, 'a follower, who fills the cache');
  assert.equal(get(app, '/photos/42', '02de').status, 403, 'the stranger, after the photo was cached');
  assert.equal(get(app, '/photos/7', '02de').status, 200, 'a public photo');
});
test('the owner needs no permission', () => { assert.equal(get(new App(), '/photos/42', '8f3a').status, 200); });
test('the second request does not reach the database', () => {
  const app = new App();
  get(app, '/photos/42', '77c1'); get(app, '/photos/42', '8f3a');
  assert.equal(app.queries, 1, 'queries for two requests');
});
test('malformed, unknown and broken are three different answers', () => {
  const app = new App();
  assert.equal(get(app, '/photos/abc', '8f3a').status, 400, 'a photo ID that is not a number');
  assert.equal(get(app, '/photos/42abc', '8f3a').status, 400, '42abc is not a whole number either');
  assert.equal(get(app, '/albums/42', '8f3a').status, 404, 'a path that does not exist');
  assert.equal(get(app, '/photosets/42', '8f3a').status, 404, 'another path that only starts like /photos');
  assert.equal(get(app, '/photos/99', '8f3a').status, 404, 'a photo that does not exist');
  app.up = false;
  assert.equal(get(app, '/photos/8', '8f3a').status, 503, 'the database is down');
});
test('a browser that has this version gets 304 and no body', () => {
  const app = new App();
  const same = get(app, '/photos/42', '77c1', '"42-3"');
  assert.equal(same.status, 304);
  assert.equal(same.body, '');
  assert.equal(get(app, '/photos/42', '77c1', '"42-2"').status, 200, 'an older copy');
  assert.equal(get(app, '/photos/42', '02de', '"42-3"').status, 403, 'a stranger who guessed the ETag');
});
```

```ts solution
function handle(req: Req, app: App): Res {
  const match = /^\/photos\/([^/]+)$/.exec(req.path);
  if (!match) return reply(404);
  if (!/^\d+$/.test(match[1])) return reply(400);
  const id = Number(match[1]);

  const user = app.sessions.get(req.headers['session'] ?? '');
  if (!user) return reply(401);

  let photo = app.cache.get(id);
  if (!photo) {
    try { photo = app.db.photo(id); } catch { return reply(503); }
    if (!photo) return reply(404);
    app.cache.set(id, photo);
  }
  const allowed = !photo.followersOnly || user === photo.owner || app.followers(photo.owner).includes(user);
  if (!allowed) return reply(403);

  const headers = { 'Cache-Control': 'private, max-age=60', ETag: `"${id}-${photo.version}"` };
  if (req.headers['if-none-match'] === headers.ETag) return reply(304, '', headers);
  return reply(200, photo.title, headers);
}
```

```ts wrong | Checks permission only on a cache miss, so the cache leaks private photos
function handle(req: Req, app: App): Res {
  const match = /^\/photos\/([^/]+)$/.exec(req.path);
  if (!match) return reply(404);
  if (!/^\d+$/.test(match[1])) return reply(400);
  const id = Number(match[1]);
  const user = app.sessions.get(req.headers['session'] ?? '');
  if (!user) return reply(401);
  let photo = app.cache.get(id);
  if (!photo) {
    try { photo = app.db.photo(id); } catch { return reply(503); }
    if (!photo) return reply(404);
    if (photo.followersOnly && user !== photo.owner && !app.followers(photo.owner).includes(user)) return reply(403);
    app.cache.set(id, photo);
  }
  const headers = { 'Cache-Control': 'private, max-age=60', ETag: `"${id}-${photo.version}"` };
  if (req.headers['if-none-match'] === headers.ETag) return reply(304, '', headers);
  return reply(200, photo.title, headers);
}
```

```ts wrong | Lets every shared cache keep a private photo
function handle(req: Req, app: App): Res {
  const match = /^\/photos\/([^/]+)$/.exec(req.path);
  if (!match) return reply(404);
  if (!/^\d+$/.test(match[1])) return reply(400);
  const id = Number(match[1]);
  const user = app.sessions.get(req.headers['session'] ?? '');
  if (!user) return reply(401);
  let photo = app.cache.get(id);
  if (!photo) {
    try { photo = app.db.photo(id); } catch { return reply(503); }
    if (!photo) return reply(404);
    app.cache.set(id, photo);
  }
  if (photo.followersOnly && user !== photo.owner && !app.followers(photo.owner).includes(user)) return reply(403);
  const headers = { 'Cache-Control': 'public, max-age=60', ETag: `"${id}-${photo.version}"` };
  if (req.headers['if-none-match'] === headers.ETag) return reply(304, '', headers);
  return reply(200, photo.title, headers);
}
```

```ts wrong | Lets parseInt read the 42 out of 42abc
function handle(req: Req, app: App): Res {
  if (!req.path.startsWith('/photos/')) return reply(404);
  const id = parseInt(req.path.slice(8), 10);
  if (Number.isNaN(id)) return reply(400);
  const user = app.sessions.get(req.headers['session'] ?? '');
  if (!user) return reply(401);
  let photo = app.cache.get(id);
  if (!photo) {
    try { photo = app.db.photo(id); } catch { return reply(503); }
    if (!photo) return reply(404);
    app.cache.set(id, photo);
  }
  if (photo.followersOnly && photo.owner !== user && !app.followers(photo.owner).includes(user)) return reply(403);
  const etag = `"${photo.id}-${photo.version}"`;
  const headers = { 'Cache-Control': 'private, max-age=60', ETag: etag };
  if (req.headers['if-none-match'] === etag) return reply(304, '', headers);
  return reply(200, photo.title, headers);
}
```

hint: Return as soon as you know the answer. The numbered list is already in the right order.
hint: Cache the photo, not the response. What a photo contains is the same for everybody. Who may see it is not.
hint: The quotes belong to the ETag's value, so build it with a template string: `"${id}-${version}"` between backticks.
why: Your alerts watch the 5xx rate, so the status codes decide who gets woken up. An outage that is answered with 404 wakes nobody, and a typo in a link that is answered with 500 wakes someone for nothing.
