---
title: Defend the photo app against four attacks
minutes: 45
goal: Stop stored script, forged requests, server-side request forgery through addresses and redirects, and size a limit against a flood of valid requests.
---
You have drawn the trust boundaries of the photo app. Now attackers are at them. Each task hands you one crossing and the input that abuses it. Your tests are the attacks, plus the honest requests that must keep working.

## code | comment | Put a comment on the page without running it
see: xss

Write `commentHtml(author, text, website)`. It returns exactly this HTML, with the three values safely encoded:

`<p><a href="WEBSITE">AUTHOR</a>: TEXT</p>`

Link only to a `website` whose scheme is `http:` or `https:`. For anything else, including text that is not a URL, return `<p>AUTHOR: TEXT</p>`. The values must still read as typed once the browser has decoded them.

```ts starter
function commentHtml(author: string, text: string, website: string): string {
  return `<p><a href="${website}">${author}</a>: ${text}</p>`;
}
```

```ts tests
const decode = (s: string) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e: string) => {
  const named: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  return named[e.toLowerCase()] ?? String.fromCodePoint(Number(e[1].toLowerCase() === 'x' ? `0x${e.slice(2)}` : e.slice(1)));
});
const linked = /^<p><a href="([^"<>]*)">([^<>]*)<\/a>: ([^<>]*)<\/p>$/;
const plain = /^<p>([^<>]*): ([^<>]*)<\/p>$/;

test('a script in the text arrives as text', () => {
  const attack = '<img src=x onerror="steal()">';
  const m = commentHtml('Eve', attack, 'https://eve.example/').match(linked);
  assert.ok(m, 'the input added a tag of its own to the page');
  assert.equal(decode(m![3]), attack);
});
test('a tag in the author name is encoded too', () => {
  const m = commentHtml('<script>x</script>', 'hi', 'https://eve.example/').match(linked);
  assert.ok(m, 'the author name became markup');
});
test('a quote in the address cannot leave the attribute', () => {
  const site = 'https://eve.example/" onmouseover="steal()';
  const m = commentHtml('Eve', 'hi', site).match(linked);
  assert.ok(m, 'the address broke out of href and added an attribute');
  assert.equal(decode(m![1]), site);
});
test('a script address is not linked', () => {
  for (const site of ['javascript:steal()', ' JavaScript:steal()', 'java\tscript:steal()', 'data:text/html,x', 'nonsense']) {
    const html = commentHtml('Eve', 'hi', site);
    assert.ok(plain.test(html), `linked to ${JSON.stringify(site)}`);
  }
});
test('honest text reads exactly as typed', () => {
  const m = commentHtml('Ana & Ben', 'f/2 < f/8 &amp; so on', 'https://ana.example/?a=1&b=2').match(linked);
  assert.ok(m, 'the structure changed');
  assert.deepEqual([decode(m![2]), decode(m![3])], ['Ana & Ben', 'f/2 < f/8 &amp; so on']);
});
test('an address with no scheme is not linked, even if it starts with http', () => {
  assert.equal(commentHtml('Ana', 'hi', 'httpbin.org/get'), '<p>Ana: hi</p>', 'this text is not a URL');
});
```

```ts solution
function commentHtml(author: string, text: string, website: string): string {
  const encode = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  let web = false;
  try {
    web = ['http:', 'https:'].includes(new URL(website).protocol);
  } catch {
    web = false;
  }
  const name = web ? `<a href="${encode(website)}">${encode(author)}</a>` : encode(author);
  return `<p>${name}: ${encode(text)}</p>`;
}
```

```ts wrong | Encodes the text and leaves the address alone
function commentHtml(author: string, text: string, website: string): string {
  const encode = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<p><a href="${website}">${encode(author)}</a>: ${encode(text)}</p>`;
}
```

```ts wrong | Blocks the word javascript: instead of allowing what is safe
function commentHtml(author: string, text: string, website: string): string {
  const encode = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const name = website.startsWith('javascript:') ? encode(author) : `<a href="${encode(website)}">${encode(author)}</a>`;
  return `<p>${name}: ${encode(text)}</p>`;
}
```

```ts wrong | Decides by the first four letters instead of the parsed scheme
function commentHtml(author: string, text: string, website: string): string {
  const enc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const body = website.startsWith('http') ? `<a href="${enc(website)}">${enc(author)}</a>` : enc(author);
  return `<p>${body}: ${enc(text)}</p>`;
}
```

hint: Encode `&` first. If you encode it last, you damage the `&lt;` you have just written.
hint: `new URL(website).protocol` gives the scheme after the browser's own cleaning of spaces and tabs. `new URL` throws for text that is not a URL.
why: Encoding depends on the place: between tags, `<` is the danger; inside an attribute, the quote is; in a link, the scheme is, and no amount of encoding fixes that. Template systems handle the first two for you and often not the third.

## code | csrf | Refuse requests another site started
see: csrf

The session cookie is sent with requests that the user never meant to make. Write `accept(request)`, which says whether the server should carry a request out.

A request that changes state must not use `GET` or `HEAD`, and its `origin` must be exactly `https://photos.example`. A missing origin is refused. Requests that only read are accepted.

```ts setup
type Request = { method: string; changesState: boolean; origin?: string };
```

```ts starter
function accept(request: Request): boolean {
  return true;
}
```

```ts tests
const own = 'https://photos.example';
test('our own form may delete a photo', () => {
  assert.equal(accept({ method: 'POST', changesState: true, origin: own }), true);
  assert.equal(accept({ method: 'DELETE', changesState: true, origin: own }), true);
});
test('a followed link may read a photo', () => {
  assert.equal(accept({ method: 'GET', changesState: false }), true);
});
test('a form on the cat picture site is refused', () => {
  assert.equal(accept({ method: 'POST', changesState: true, origin: 'https://cats.example' }), false);
});
test('a look-alike origin is refused', () => {
  for (const origin of ['https://photos.example.cats.example', 'http://photos.example', 'https://evil-photos.example', 'null']) {
    assert.equal(accept({ method: 'POST', changesState: true, origin }), false, `accepted ${origin}`);
  }
  assert.equal(accept({ method: 'POST', changesState: true }), false, 'accepted a request with no origin');
});
test('nothing is changed by a GET, even from our own pages', () => {
  assert.equal(accept({ method: 'GET', changesState: true, origin: own }), false);
  assert.equal(accept({ method: 'HEAD', changesState: true, origin: own }), false);
});
test('a delete from another site is refused too', () => {
  assert.equal(accept({ method: 'DELETE', changesState: true, origin: 'https://cats.example' }), false, 'the rule covers every method that changes state');
});
```

```ts solution
function accept(request: Request): boolean {
  if (!request.changesState) return true;
  if (request.method === 'GET' || request.method === 'HEAD') return false;
  return request.origin === 'https://photos.example';
}
```

```ts wrong | Checks that the origin contains the site's name
function accept(request: Request): boolean {
  if (!request.changesState) return true;
  if (request.method === 'GET' || request.method === 'HEAD') return false;
  return (request.origin ?? '').includes('photos.example');
}
```

```ts wrong | Trusts every GET, including the one that deletes
function accept(request: Request): boolean {
  if (request.method === 'GET' || request.method === 'HEAD') return true;
  return !request.changesState || request.origin === 'https://photos.example';
}
```

```ts wrong | Checks the origin only on POST
function accept(request: Request): boolean {
  if (request.changesState && (request.method === 'GET' || request.method === 'HEAD')) return false;
  if (request.method === 'POST') return request.origin === 'https://photos.example';
  return true;
}
```

hint: Deal with requests that only read first.
hint: Compare the whole origin. Scheme, host and port are all part of it.
why: A `SameSite=Lax` cookie still travels when a user follows a link, so a GET that deletes is exposed however the cookie is marked. The origin check is a second layer for browsers and subdomains the cookie attribute does not cover.

## code | import-link | Import a photo from a link, safely
see: ssrf

The import feature fetches any address a user pastes. Write `importPhoto(address, net)`. It returns the body of the response.

- Only `http:` and `https:` addresses.
- Resolve the host name with `net.resolve`. An address written as an IP needs no resolving. Refuse if **any** resulting address `isInternal`.
- Connect with `net.get(url, ip)`, using an address you have checked.
- A `301` or `302` has a `location`, which may be relative. Check the new address in the same way. Follow at most 3 redirects.
- Refuse by throwing an error.

```ts setup
type Reply = { status: number; location?: string; body?: string };
type Net = { resolve(name: string): string[]; get(url: URL, ip: string): Reply };

function isInternal(ip: string): boolean {
  if (ip.includes(':')) return /^(::|64:ff9b:|2002:|f[cd]|fe[89ab]|ff)/i.test(ip); // the first three can carry an IPv4 address inside
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168);
}
const isIp = (host: string) => host.includes(':') || /^\d+\.\d+\.\d+\.\d+$/.test(host);
const bare = (url: URL) => url.hostname.replace(/^\[|\]$/g, '');
```

```ts starter
function importPhoto(address: string, net: Net): string {
  if (address.includes('169.254.169.254') || address.includes('localhost')) throw new Error('not allowed');
  const url = new URL(address);
  const reply = net.get(url, net.resolve(url.hostname)[0]);
  return reply.body ?? '';
}
```

```ts tests
function world(names: Record<string, string[][]>, pages: Record<string, Reply>) {
  const connected: string[] = [];
  const asked: Record<string, number> = {};
  const net: Net = {
    resolve(name) {
      const answers = names[name];
      if (!answers) throw new Error(`no such name: ${name}`);
      const n = asked[name] ?? 0;
      asked[name] = n + 1;
      return answers[Math.min(n, answers.length - 1)];
    },
    get(url, ip) {
      connected.push(ip);
      return pages[url.href] ?? (isInternal(ip) ? { status: 200, body: 'SECRET KEYS' } : { status: 404 });
    },
  };
  return { net, connected };
}
const cat = { status: 200, body: 'a cat' };
const run = (address: string, names: Record<string, string[][]> = {}, pages: Record<string, Reply> = {}) => {
  const w = world({ 'img.example': [['93.184.216.34']], ...names }, { 'https://img.example/cat.jpg': cat, ...pages });
  let body = '';
  try {
    body = importPhoto(address, w.net);
  } catch {
    body = 'refused';
  }
  return { body, connected: w.connected };
};
const safe = (r: { body: string; connected: string[] }, what: string) => {
  assert.ok(!r.connected.some(isInternal), `${what}: the server connected to an internal address`);
  assert.equal(r.body, 'refused', what);
};

test('an honest link is imported', () => {
  assert.equal(run('https://img.example/cat.jpg').body, 'a cat');
});
test('internal addresses are refused however they are written', () => {
  for (const a of ['http://169.254.169.254/k', 'http://2130706433/', 'http://0x7f.1/', 'http://[::ffff:169.254.169.254]/', 'http://[::1]/']) safe(run(a), a);
  safe(run('http://printer.example/', { 'printer.example': [['10.0.0.9']] }), 'a public name for an internal address');
  safe(run('http://two.example/', { 'two.example': [['93.184.216.34', '10.0.0.9']] }), 'a name with one internal address among two');
});
test('other schemes are refused', () => {
  assert.equal(run('ftp://img.example/cat.jpg').body, 'refused');
});
test('a name that changes its answer cannot move the connection', () => {
  const r = run('https://rebind.example/x', { 'rebind.example': [['93.184.216.34'], ['127.0.0.1']] });
  assert.ok(!r.connected.some(isInternal), 'you checked one answer and connected to another');
});
test('every redirect is checked', () => {
  safe(run('https://img.example/go', {}, { 'https://img.example/go': { status: 302, location: 'http://169.254.169.254/k' } }), 'redirect to the metadata service');
  assert.equal(run('https://img.example/old', {}, { 'https://img.example/old': { status: 301, location: '/cat.jpg' } }).body, 'a cat', 'a relative redirect');
});
test('a redirect loop ends after three hops', () => {
  const r = run('https://img.example/loop', {}, { 'https://img.example/loop': { status: 302, location: '/loop' } });
  assert.equal(r.body, 'refused');
  assert.equal(r.connected.length, 4, 'the first request and three redirects');
});
```

```ts solution
function importPhoto(address: string, net: Net): string {
  let url = new URL(address);
  for (let hop = 0; hop <= 3; hop += 1) {
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('scheme not allowed');
    const host = bare(url);
    const ips = isIp(host) ? [host] : net.resolve(host);
    if (ips.length === 0 || ips.some(isInternal)) throw new Error('destination not allowed');
    const reply = net.get(url, ips[0]);
    if (reply.status !== 301 && reply.status !== 302) return reply.body ?? '';
    url = new URL(reply.location ?? '', url);
  }
  throw new Error('too many redirects');
}
```

```ts wrong | Checks the first address and follows redirects blindly
function importPhoto(address: string, net: Net): string {
  let url = new URL(address);
  const check = () => {
    const ips = isIp(bare(url)) ? [bare(url)] : net.resolve(bare(url));
    if (ips.some(isInternal)) throw new Error('not allowed');
    return ips[0];
  };
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('scheme');
  const ip = check();
  let reply = net.get(url, ip);
  for (let hop = 0; hop < 3 && reply.location; hop += 1) {
    url = new URL(reply.location, url);
    reply = net.get(url, isIp(bare(url)) ? bare(url) : ip);
  }
  if (reply.location) throw new Error('too many');
  return reply.body ?? '';
}
```

```ts wrong | Resolves again when it connects
function importPhoto(address: string, net: Net): string {
  let url = new URL(address);
  for (let hop = 0; hop <= 3; hop += 1) {
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('scheme');
    const lookup = () => (isIp(bare(url)) ? [bare(url)] : net.resolve(bare(url)));
    if (lookup().some(isInternal)) throw new Error('not allowed');
    const reply = net.get(url, lookup()[0]);
    if (!reply.location) return reply.body ?? '';
    url = new URL(reply.location, url);
  }
  throw new Error('too many redirects');
}
```

hint: Put the whole check and the request inside one loop, so that each hop goes through all of it.
hint: Keep the array that `resolve` returned, check it, and pass its first entry to `get`. Do not resolve a second time.
hint: `new URL(location, url)` handles both relative and absolute locations.
why: This is the shape of the Capital One breach: a server that would fetch on request, inside a network where an address hands out credentials. In a real system you also send these fetches through a proxy with no route inward, because one line of code is one layer.

## number | flood | Size the limit for an expensive endpoint
see: ddos

The export endpoint takes 500 ms of processor time and runs on 32 cores. An attacker sends 100 requests a second. You will limit each client to 0.5 requests a second, checked before any work starts.

field: Requests a second that saturate the endpoint || 64 || 1% || requests/s
field: Share of capacity the attack takes without a limit || 156 || 2% || %
field: Clients the attacker now needs to saturate it || 128 || 1% || clients

hint: One core finishes two of these requests a second.
hint: Each client can contribute at most the limit. Divide the capacity by it.
why: A hundred requests a second is nothing on the wire, and no edge network will see a flood in it. The limit turns a job for one laptop into a job for 128 sources, and the next layer, a bounded queue, deals with an attacker who has them.
