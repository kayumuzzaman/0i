---
title: Put the photo app behind a CDN
minutes: 40
goal: Work out what distance alone costs, design a cache key that neither splits nor leaks, and write cache headers that survive a simulated browser, a CDN and an origin outage.
viz: globe
---
The photo app runs in Virginia and its users are everywhere. On the globe below, pick a city and a set of data centers. It shows the shortest path over the ground and the smallest round trip that light in glass fiber allows. No server tuning gets under that number. A closer copy does.

You will compute that number yourself, then do the two things a CDN needs from you: a cache key and cache headers.

## code | light-floor | Compute the floor under every round trip
see: why

Write `floorMs(a, b)`. It returns the least time in milliseconds that a round trip between two places can take, which is what the globe shows:

- the distance is the shortest path over a sphere with a radius of 6,371 km
- light in fiber covers 200,000 km per second
- a round trip crosses the distance twice

Places are given as `[latitude, longitude]` in degrees. South and west are negative.

```ts setup
type Place = [latitude: number, longitude: number];
const VIRGINIA: Place = [38.95, -77.45];
const SYDNEY: Place = [-33.87, 151.21];
const LONDON: Place = [51.51, -0.13];
const DHAKA: Place = [23.81, 90.41];
const radians = (degrees: number) => (degrees * Math.PI) / 180;
```

```ts starter
function floorMs(a: Place, b: Place): number {
  // cos(angle) = sin(lat1) * sin(lat2) + cos(lat1) * cos(lat2) * cos(lon2 - lon1)
  // distance = angle * radius
  return 0;
}

console.log('Sydney to Virginia:', floorMs(SYDNEY, VIRGINIA), 'ms');
```

```ts tests
test('a quarter of the way round the Earth takes at least 100 ms', () => {
  assert.close(floorMs([0, 0], [0, 90]), 100.08, 0.1, '10,008 km, there and back at 200 km per millisecond');
});
test('Sydney to Virginia cannot be faster than about 157 ms', () => {
  assert.close(floorMs(SYDNEY, VIRGINIA), 157, 1.5);
});
test('direction does not matter', () => {
  assert.close(floorMs(LONDON, DHAKA), floorMs(DHAKA, LONDON), 1e-6);
  assert.close(floorMs(LONDON, DHAKA), 80, 1);
});
test('an edge location in the same city costs almost nothing', () => {
  assert.close(floorMs(SYDNEY, SYDNEY), 0, 0.01, 'the same place twice (rounding can push a cosine just above 1)');
  assert.ok(floorMs(SYDNEY, [-33.95, 151.18]) < 0.2, 'nine kilometers away');
});
```

```ts solution
function floorMs(a: Place, b: Place): number {
  const [lat1, lon1] = a.map(radians);
  const [lat2, lon2] = b.map(radians);
  const cosine = Math.sin(lat1) * Math.sin(lat2) + Math.cos(lat1) * Math.cos(lat2) * Math.cos(lon2 - lon1);
  const km = 6371 * Math.acos(Math.min(1, Math.max(-1, cosine)));
  return (2 * km) / 200;
}
```

```ts wrong | Counts one direction only
function floorMs(a: Place, b: Place): number {
  const [lat1, lon1] = a.map(radians);
  const [lat2, lon2] = b.map(radians);
  const cosine = Math.sin(lat1) * Math.sin(lat2) + Math.cos(lat1) * Math.cos(lat2) * Math.cos(lon2 - lon1);
  return (6371 * Math.acos(Math.min(1, cosine))) / 200;
}
```

```ts wrong | Uses the speed of light in empty space
function floorMs(a: Place, b: Place): number {
  const [lat1, lon1] = a.map(radians);
  const [lat2, lon2] = b.map(radians);
  const cosine = Math.sin(lat1) * Math.sin(lat2) + Math.cos(lat1) * Math.cos(lat2) * Math.cos(lon2 - lon1);
  return (2 * 6371 * Math.acos(Math.min(1, cosine))) / 300;
}
```

hint: `Math.acos` gives the angle in radians, and `radians` is given for the inputs.
hint: 200,000 km per second is 200 km per millisecond.
why: The chapter's measured round trip from Sydney is about 200 ms, and 157 of them are physics. The rest is the detours real cables take and the equipment on the way. A new HTTPS connection crosses that distance three times before the first byte arrives.

## code | cache-key | Decide what goes into the key
see: cache-key

Images are resized on demand. For one path, the bytes that come back depend on exactly three things: the width `w`, the format `fmt`, and the best compression the client accepts, which is `br` if it is offered, else `gzip`, else none.

Write `cacheKey(req)`. It returns a string, and any string will do as long as two requests get the same key **exactly when** they would get the same bytes. Hosts are not case-sensitive. Paths are. A parameter that is missing is the same as a parameter that is empty.

```ts setup
interface Req { url: string; headers: Record<string, string> }

/** What the origin would send back. The edge never sees this function, only you do. */
function bytesFor(req: Req): string {
  const url = new URL(req.url);
  const offered = (req.headers['accept-encoding'] ?? '').toLowerCase().split(',').map((e) => e.split(';')[0].trim());
  const encoding = offered.includes('br') ? 'br' : offered.includes('gzip') ? 'gzip' : 'plain';
  return JSON.stringify([url.host, url.pathname, url.searchParams.get('w') ?? '', url.searchParams.get('fmt') ?? '', encoding]);
}

const pickFrom = <T,>(list: T[], random: () => number) => list[Math.floor(random() * list.length)];
/** Traffic after a marketing email: few pictures, many ways to ask for them. */
function traffic(count: number): Req[] {
  const random = seeded(871);
  return Array.from({ length: count }, (_, i) => {
    const query = [`w=${pickFrom(['320', '640', '1280'], random)}`, `utm_source=${pickFrom(['mail', 'ad', 'post'], random)}`, `utm_id=${i}`];
    if (random() < 0.5) query.push(`fmt=${pickFrom(['webp', 'avif'], random)}`);
    if (random() < 0.5) query.reverse();
    return {
      url: `https://${pickFrom(['img.example.com', 'IMG.example.com'], random)}/p/${Math.floor(random() * 20)}.jpg?${query.join('&')}`,
      headers: {
        'accept-encoding': pickFrom(['gzip, deflate, br, zstd', 'gzip, deflate, br', 'br;q=1.0, gzip;q=0.8', 'gzip, deflate', 'gzip'], random),
        'user-agent': `Browser/${Math.floor(random() * 5000)}`,
        cookie: `session=${i}`,
      },
    };
  });
}
```

```ts starter
function cacheKey(req: Req): string {
  // The usual default: the full URL. Look at what it does to the hit ratio.
  return req.url;
}

const seenKeys = new Set(traffic(5000).map(cacheKey));
console.log(`${seenKeys.size} cached copies for 5,000 requests`);
```

```ts tests
const sample = traffic(5000);
test('no request is answered with bytes made for a different one', () => {
  const stored = new Map<string, Req>();
  for (const req of sample) {
    const first = stored.get(cacheKey(req));
    if (!first) stored.set(cacheKey(req), req);
    else assert.equal(bytesFor(first), bytesFor(req), `these two share a key and must not:\n${first.url}  (${first.headers['accept-encoding']})\n${req.url}  (${req.headers['accept-encoding']})`);
  }
});
test('5,000 requests for the same pictures get at least a 90% hit ratio', () => {
  const copies = new Set(sample.map(cacheKey)).size;
  assert.ok(1 - copies / sample.length >= 0.9, `the hit ratio is ${((1 - copies / sample.length) * 100).toFixed(1)}%, because the edge keeps ${copies} copies`);
});
test('requests that would get the same bytes share one copy', () => {
  const first = new Map<string, Req>();
  for (const req of sample) {
    const other = first.get(bytesFor(req)) ?? req;
    first.set(bytesFor(req), other);
    assert.equal(cacheKey(req), cacheKey(other), `the same picture is stored twice, for\n${other.url}  (${other.headers['accept-encoding']})\n${req.url}  (${req.headers['accept-encoding']})`);
  }
});
test('a path is case-sensitive, and an unknown width still counts', () => {
  const headers = { 'accept-encoding': 'br' };
  assert.notEqual(cacheKey({ url: 'https://img.example.com/p/a.jpg?w=640', headers }), cacheKey({ url: 'https://img.example.com/p/A.jpg?w=640', headers }));
  assert.notEqual(cacheKey({ url: 'https://img.example.com/p/a.jpg?w=641', headers }), cacheKey({ url: 'https://img.example.com/p/a.jpg?w=640', headers }));
});
test('a client that sends no Accept-Encoding gets an uncompressed copy', () => {
  const url = 'https://img.example.com/p/1.jpg?w=640';
  assert.notEqual(cacheKey({ url, headers: {} }), cacheKey({ url, headers: { 'accept-encoding': 'gzip' } }));
});
test('a missing parameter is the same as an empty one', () => {
  const headers = { 'accept-encoding': 'br' };
  const url = 'https://img.example.com/p/1.jpg';
  assert.equal(cacheKey({ url, headers }), cacheKey({ url: `${url}?w=&fmt=`, headers }));
});
```

```ts solution
function cacheKey(req: Req): string {
  const url = new URL(req.url);
  const offered = (req.headers['accept-encoding'] ?? '').toLowerCase();
  const encoding = /\bbr\b/.test(offered) ? 'br' : /\bgzip\b/.test(offered) ? 'gzip' : 'plain';
  const parts = [url.host, url.pathname, url.searchParams.get('w') ?? '', url.searchParams.get('fmt') ?? '', encoding];
  return JSON.stringify(parts);
}
```

```ts wrong | Leaves the compression out, so some clients get bytes they cannot read
function cacheKey(req: Req): string {
  const url = new URL(req.url);
  return [url.host, url.pathname, url.searchParams.get('w'), url.searchParams.get('fmt')].join('|');
}
```

```ts wrong | Puts the raw Accept-Encoding header in the key
function cacheKey(req: Req): string {
  const url = new URL(req.url);
  return [url.host, url.pathname, url.searchParams.get('w'), url.searchParams.get('fmt'), req.headers['accept-encoding']].join('|');
}
```

```ts wrong | Removes the tracking tags but keeps the parameter order
function cacheKey(req: Req): string {
  const url = new URL(req.url);
  for (const name of [...url.searchParams.keys()]) if (name.startsWith('utm_')) url.searchParams.delete(name);
  const offered = req.headers['accept-encoding'] ?? '';
  return `${url.href}|${offered.includes('br') ? 'br' : offered.includes('gzip') ? 'gzip' : 'plain'}`;
}
```

hint: Build the key from a list of what counts. Do not start from the URL and remove things, because next month's campaign brings a new parameter.
hint: `new URL(req.url)` lowercases the host for you, and `url.searchParams.get('w')` does not care about the order.
hint: Reduce `Accept-Encoding` to one of three words before it goes into the key.
why: The full URL gave every email link its own cold copy, which is a hit ratio of zero. Leaving out something that changes the bytes is the worse mistake: here a client gets data it cannot unpack, and on an account page it would get another person's data.

## text | headers | Write headers that keep the site up
see: freshness

Give each of the three URLs the right headers. The checks run them through a small browser and a small CDN that follow the HTTP standard.

- **The script** has a hash in its name. Browsers and the CDN may reuse it for a year, and never need to ask about it.
- **The album page** may change at any time. A browser has to ask before every reuse. The CDN may reuse its copy for 10 minutes. For 30 seconds after that nobody waits: the old copy is served while a new one is fetched. If the origin is down, the old copy is served for up to a day.
- **The account page** shows one person's data. No CDN may keep it.

`CDN-Cache-Control` is read only by the CDN, which then ignores `Cache-Control`. Without it, the CDN reads `Cache-Control` as well.

```ts setup
type Headers = Record<string, string>;
function readFile(text: string): Record<string, Headers> {
  const out: Record<string, Headers> = {};
  let current = '';
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    if (line.startsWith('/')) { current = line; out[current] = {}; continue; }
    const colon = line.indexOf(':');
    if (colon < 1 || !current) throw new Error(`this line is neither a path nor a header: ${line}`);
    out[current][line.slice(0, colon).toLowerCase()] = line.slice(colon + 1).trim();
  }
  return out;
}
function rulesFor(headers: Headers, who: 'browser' | 'cdn') {
  const text = (who === 'cdn' && headers['cdn-cache-control']) || headers['cache-control'] || '';
  const d = new Map(text.toLowerCase().split(',').map((p) => p.trim().split('=') as [string, string?]));
  const seconds = (name: string) => Number(d.get(name) ?? 0);
  const shared = who === 'cdn' && d.has('s-maxage');
  return {
    stored: Boolean(text) && !d.has('no-store') && !(who === 'cdn' && d.has('private')),
    life: d.has('no-cache') ? 0 : shared ? seconds('s-maxage') : seconds('max-age'),
    // RFC 9111: these four forbid serving a copy that has expired. s-maxage is one of them for a CDN.
    strict: d.has('no-cache') || d.has('must-revalidate') || shared || (who === 'cdn' && d.has('proxy-revalidate')),
    whileRefreshing: seconds('stale-while-revalidate'),
    ifError: seconds('stale-if-error'),
    immutable: d.has('immutable'),
  };
}
/** What a cache does with a copy of this age. */
function reuse(headers: Headers, who: 'browser' | 'cdn', age: number, origin: 'up' | 'down' = 'up'): string {
  const r = rulesFor(headers, who);
  if (!r.stored) return 'has no copy';
  if (age < r.life) return 'reuses the copy';
  if (!r.strict && age < r.life + r.whileRefreshing) return 'reuses the old copy and refreshes it';
  if (origin === 'down') return !r.strict && age < r.life + r.ifError ? 'serves the old copy' : 'shows an error';
  return 'asks and waits';
}
```

```http starter
/assets/app.3f9a1c.js
Cache-Control: no-cache

/albums/871
Cache-Control: public, max-age=86400

/account
Cache-Control: public, max-age=60
```

```ts tests
const file = readFile(answer);
const of = (path: string) => { if (!file[path]) throw new Error(`there is no block for ${path}`); return file[path]; };
const DAY = 86400;

test('the script is reused for a year without a question', () => {
  for (const who of ['browser', 'cdn'] as const) {
    assert.equal(reuse(of('/assets/app.3f9a1c.js'), who, 364 * DAY), 'reuses the copy', `the ${who}, after 364 days`);
  }
  assert.ok(rulesFor(of('/assets/app.3f9a1c.js'), 'browser').immutable, 'immutable tells a browser not to ask even when the user reloads the page');
});
test('album page: a browser asks before every reuse', () => {
  for (const age of [1, 29, 300]) assert.equal(reuse(of('/albums/871'), 'browser', age), 'asks and waits', `a browser with a copy that is ${age} s old`);
});
test('album page: the CDN reuses its copy for 10 minutes', () => {
  assert.equal(reuse(of('/albums/871'), 'cdn', 599), 'reuses the copy', 'after 599 s');
  assert.notEqual(reuse(of('/albums/871'), 'cdn', 601), 'reuses the copy', 'after 601 s');
});
test('album page: for 30 seconds after that, nobody waits', () => {
  assert.equal(reuse(of('/albums/871'), 'cdn', 615), 'reuses the old copy and refreshes it', 'the CDN, 15 s after its copy expired');
  assert.equal(reuse(of('/albums/871'), 'cdn', 700), 'asks and waits', 'the CDN, 100 s after its copy expired');
});
test('album page: the site stays up for a day without the origin', () => {
  assert.equal(reuse(of('/albums/871'), 'cdn', 12 * 3600, 'down'), 'serves the old copy', 'the CDN, 12 hours into an outage');
  assert.equal(reuse(of('/albums/871'), 'cdn', 3 * DAY, 'down'), 'shows an error', 'the CDN, 3 days into an outage');
});
test('the account page is in no shared cache', () => {
  assert.equal(reuse(of('/account'), 'cdn', 1), 'has no copy', 'the CDN, one second after Ana looked at her account');
});
```

```http solution
/assets/app.3f9a1c.js
Cache-Control: public, max-age=31536000, immutable

/albums/871
Cache-Control: public, max-age=0, must-revalidate
CDN-Cache-Control: max-age=600, stale-while-revalidate=30, stale-if-error=86400

/account
Cache-Control: private, no-store
```

```http wrong | One line with s-maxage, which switches the stale rules off
/assets/app.3f9a1c.js
Cache-Control: public, max-age=31536000, immutable

/albums/871
Cache-Control: public, max-age=0, s-maxage=600, stale-while-revalidate=30, stale-if-error=86400

/account
Cache-Control: private, no-store
```

```http wrong | Believes that no-cache means "do not store"
/assets/app.3f9a1c.js
Cache-Control: public, max-age=31536000, immutable

/albums/871
Cache-Control: public, max-age=0, must-revalidate
CDN-Cache-Control: max-age=600, stale-while-revalidate=30, stale-if-error=86400

/account
Cache-Control: no-cache
```

hint: A year is 31,536,000 seconds, ten minutes are 600 and a day is 86,400.
hint: The album page needs two headers. If the stale rules stand in the one that browsers read, a browser follows them too.
hint: `no-cache` allows storing and asks before each reuse. `private` and `no-store` are the two that keep a page out of a CDN.
why: The one-line version with `s-maxage` is all over the web, and it looks right until the origin goes down. The standard forbids a shared cache to serve an expired copy that carries `s-maxage`, so the cushion you thought you had is not there on the night you need it.

## number | origin-load | Predict what reaches the origin
see: shield

A public product list receives 2,000 requests per second, spread over 300 edge locations. You let the CDN keep it for 5 seconds. Every location is busy enough to need a fresh copy as soon as the old one expires, and each location sends one request for it.

field: Requests per second at the origin, no shield || 60 || 1% || requests/s
field: Hit ratio at the edge || 97 || 0.5% || %
field: Requests per second at the origin, with one shield || 0.2 || 2% || requests/s

hint: Without a shield, each of the 300 locations asks once every 5 seconds.
hint: With a shield, only the shield asks the origin, once every 5 seconds.
why: Five seconds of staleness removes 97% of the load, and the shield removes all but one part in 10,000. The time to ask for more edge locations is after you know what each one costs your origin.
