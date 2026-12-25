---
title: Answer the request
minutes: 45
goal: Write the web server's side of the story: read the raw request, run the checks in order, find the file without leaving the folder, and repair the configuration of a real server.
---
On the other side a program has been waiting for exactly this message. It is a generic web server, like the one in the chapter, that serves `google.com` and a small second site from the same machine. What reaches it was written by strangers, so every step has to expect the wrong thing.

## code | parse | Break the request down
see: s17

Write `parse(raw)`. It takes the text of an HTTP/1.1 request without a body and returns `{ method, host, path, query }`, or the number `400` if the request is broken.

- The first line is `METHOD target HTTP/1.1`, with one space between the parts. The target starts with `/`. The query is what follows the first `?`, or an empty string.
- Header names may come in upper or lower case. The host comes back in lower case and without a port.
- HTTP/1.1 demands exactly one `Host` header. With none or with two, the answer is 400.

Lines end with `\r\n`.

```ts setup
interface Request { method: string; host: string; path: string; query: string }
```

```ts starter
function parse(raw: string): Request | 400 {
  const [method, path] = raw.split(' ');
  return { method, host: 'google.com', path, query: '' };
}
```

```ts tests
const raw = (...lines: string[]) => [...lines, '', ''].join('\r\n');
test('the request of the chapter', () => {
  assert.deepEqual(parse(raw('GET / HTTP/1.1', 'Host: google.com', 'Connection: close')), { method: 'GET', host: 'google.com', path: '/', query: '' });
});
test('the query is separated from the path', () => {
  assert.deepEqual(parse(raw('GET /find?q=what?&n=1 HTTP/1.1', 'Host: google.com')), { method: 'GET', host: 'google.com', path: '/find', query: 'q=what?&n=1' });
});
test('header names and host names ignore case, and a port is not part of the name', () => {
  const r = parse(raw('GET / HTTP/1.1', 'Accept: */*', 'HOST:  Google.COM:8080 '));
  assert.equal(r !== 400 && r.host, 'google.com');
});
test('a header whose name only ends in host is another header', () => {
  const r = parse(raw('GET / HTTP/1.1', 'X-Forwarded-Host: other.example', 'Host: google.com'));
  assert.equal(r !== 400 && r.host, 'google.com');
});
test('a request without a Host is refused', () => {
  assert.equal(parse(raw('GET / HTTP/1.1', 'Accept: */*')), 400, 'the server cannot know which of its sites is meant');
});
test('two Host headers are refused', () => {
  assert.equal(parse(raw('GET / HTTP/1.1', 'Host: google.com', 'Host: admin.example')), 400, 'a proxy may have read one of them and your server the other');
});
test('a broken first line is refused', () => {
  assert.equal(parse(raw('GET /', 'Host: google.com')), 400);
  assert.equal(parse(raw('GET / extra HTTP/1.1', 'Host: google.com')), 400);
  assert.equal(parse(raw('GET index.html HTTP/1.1', 'Host: google.com')), 400);
  assert.equal(parse(raw('GET / FTP/1.1', 'Host: google.com')), 400, 'the third part must be HTTP/1.1');
});
```

```ts solution
function parse(raw: string): Request | 400 {
  const [first, ...lines] = raw.split('\r\n');
  const start = /^([A-Z]+) (\/[^ ?]*)(?:\?([^ ]*))? HTTP\/1\.1$/.exec(first);
  const hosts = lines.filter((line) => /^host:/i.test(line));
  if (!start || hosts.length !== 1) return 400;
  const host = hosts[0].slice(5).trim().toLowerCase().replace(/:\d+$/, '');
  return { method: start[1], host, path: start[2], query: start[3] ?? '' };
}
```

```ts wrong | Takes the first Host and does not notice the second
function parse(raw: string): Request | 400 {
  const [first, ...lines] = raw.split('\r\n');
  const start = /^([A-Z]+) (\/[^ ?]*)(?:\?([^ ]*))? HTTP\/1\.1$/.exec(first);
  const line = lines.find((l) => /^host:/i.test(l));
  if (!start || !line) return 400;
  return { method: start[1], host: line.slice(5).trim().toLowerCase().replace(/:\d+$/, ''), path: start[2], query: start[3] ?? '' };
}
```

```ts wrong | Looks for the header name in one spelling only
function parse(raw: string): Request | 400 {
  const [first, ...lines] = raw.split('\r\n');
  const start = /^([A-Z]+) (\/[^ ?]*)(?:\?([^ ]*))? HTTP\/1\.1$/.exec(first);
  const hosts = lines.filter((l) => l.startsWith('Host:'));
  if (!start || hosts.length !== 1) return 400;
  return { method: start[1], host: hosts[0].slice(5).trim().toLowerCase().replace(/:\d+$/, ''), path: start[2], query: start[3] ?? '' };
}
```

hint: Split at `\r\n` first. The first line and the header lines follow different rules.
hint: A regular expression that must match the whole line, with `^` and `$`, refuses the broken ones without extra checks.
why: Two programs that read one request differently are a security hole. If the proxy in front checks one `Host` and the server behind uses the other, an attacker chooses which site the check was for. Refusing the request is the only answer both will agree on.

## code | handle | Run the checks in the right order
see: s17

Write `handle(req, sites)`, the middle of the chapter's list. It returns `{ status, body, headers }`. The first check that fails decides:

1. No site is configured for `req.host`: `404`.
2. The method is not in `METHODS`: `501`, this server does not know it.
3. The method is known, but not in `site.methods`: `405`, with the header `allow` listing the site's methods, such as `GET, HEAD`.
4. `site.allows(req.ip)` is false: `403`.
5. Rewrite: the first rule in `site.rewrites` whose `from` matches the path replaces it by `to`. The page is `site.files[path]`. If there is none, the answer is `404`.

A found page is `200` with the page as body. `HEAD` gets the same answer with an empty body. `headers` always holds `content-length`, the length **in bytes** of the page that a `GET` would get, as text; it is `'0'` for every error. A letter such as `ü` takes two bytes, and `new TextEncoder().encode(page)` gives you the bytes.

```ts setup
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'CONNECT', 'OPTIONS', 'TRACE'];
interface Req { method: string; host: string; path: string; ip: string }
interface Site { methods: string[]; allows: (ip: string) => boolean; rewrites: { from: RegExp; to: string }[]; files: Record<string, string> }
interface Res { status: number; body: string; headers: Record<string, string> }
```

```ts starter
function handle(req: Req, sites: Record<string, Site>): Res {
  const page = sites[req.host].files[req.path];
  return { status: 200, body: page, headers: { 'content-length': String(page.length) } };
}
```

```ts tests
const sites: Record<string, Site> = {
  'google.com': { methods: ['GET', 'HEAD'], allows: (ip) => !ip.startsWith('203.0.113.'), rewrites: [{ from: /^\/$/, to: '/index.html' }, { from: /^\/maps\b.*/, to: '/maps.html' }], files: { '/index.html': '<h1>Hello</h1>', '/maps.html': 'map' } },
};
const ask = (change: Partial<Req> = {}) => handle({ method: 'GET', host: 'google.com', path: '/', ip: '198.51.100.7', ...change }, sites);
test('GET / is rewritten to the index file', () => {
  assert.deepEqual(ask(), { status: 200, body: '<h1>Hello</h1>', headers: { 'content-length': '14' } });
  assert.equal(ask({ path: '/maps/dhaka' }).body, 'map');
});
test('HEAD tells the length and sends no page', () => {
  assert.deepEqual(ask({ method: 'HEAD' }), { status: 200, body: '', headers: { 'content-length': '14' } });
});
test('content-length counts bytes, not letters', () => {
  const zurich: Record<string, Site> = { 'z.example': { ...sites['google.com'], rewrites: [], files: { '/': 'Zürich', '/empty.txt': '' } } };
  const get = (path: string) => handle({ method: 'GET', host: 'z.example', path, ip: '198.51.100.7' }, zurich);
  assert.equal(get('/').headers['content-length'], '7', 'six letters, and the ü takes two bytes. With a 6 the browser would cut off the h');
  assert.deepEqual(get('/empty.txt'), { status: 200, body: '', headers: { 'content-length': '0' } }, 'an empty file exists');
});
test('only the first rule that matches is used', () => {
  const chain: Record<string, Site> = { 'c.example': { ...sites['google.com'], rewrites: [{ from: /^\/old$/, to: '/new' }, { from: /^\/new$/, to: '/newest' }], files: { '/new': 'new', '/newest': 'newest' } } };
  assert.equal(handle({ method: 'GET', host: 'c.example', path: '/old', ip: '198.51.100.7' }, chain).body, 'new');
});
test('an unknown site or page is 404', () => {
  assert.equal(ask({ host: 'other.example' }).status, 404); assert.equal(ask({ path: '/nothing' }).status, 404);
});
test('a method the site refuses is 405 and names the allowed ones', () => {
  const r = ask({ method: 'DELETE' });
  assert.equal(r.status, 405); assert.equal(r.headers.allow, 'GET, HEAD'); assert.equal(r.headers['content-length'], '0');
});
test('a method the server has never heard of is 501', () => { assert.equal(ask({ method: 'BREW' }).status, 501); });
test('a blocked client is 403, whether the page exists or not', () => {
  assert.equal(ask({ ip: '203.0.113.9' }).status, 403);
  assert.equal(ask({ ip: '203.0.113.9', path: '/nothing' }).status, 403, 'a 404 here would tell a blocked client which pages exist');
  assert.equal(ask({ ip: '203.0.113.9', method: 'DELETE' }).status, 405, 'two checks fail, and the method comes first in the list');
});
```

```ts solution
function handle(req: Req, sites: Record<string, Site>): Res {
  const fail = (status: number, headers: Record<string, string> = {}): Res => ({ status, body: '', headers: { 'content-length': '0', ...headers } });
  const site = sites[req.host];
  if (!site) return fail(404);
  if (!METHODS.includes(req.method)) return fail(501);
  if (!site.methods.includes(req.method)) return fail(405, { allow: site.methods.join(', ') });
  if (!site.allows(req.ip)) return fail(403);
  const rule = site.rewrites.find((r) => r.from.test(req.path));
  const page = site.files[rule ? req.path.replace(rule.from, rule.to) : req.path];
  if (page === undefined) return fail(404);
  return { status: 200, body: req.method === 'HEAD' ? '' : page, headers: { 'content-length': String(new TextEncoder().encode(page).length) } };
}
```

```ts wrong | Looks for the page before it checks the client, and so tells strangers what exists
function handle(req: Req, sites: Record<string, Site>): Res {
  const fail = (status: number, headers: Record<string, string> = {}): Res => ({ status, body: '', headers: { 'content-length': '0', ...headers } });
  const site = sites[req.host];
  if (!site) return fail(404);
  if (!METHODS.includes(req.method)) return fail(501);
  if (!site.methods.includes(req.method)) return fail(405, { allow: site.methods.join(', ') });
  const rule = site.rewrites.find((r) => r.from.test(req.path));
  const page = site.files[rule ? rule.to : req.path];
  if (page === undefined) return fail(404);
  if (!site.allows(req.ip)) return fail(403);
  return { status: 200, body: req.method === 'HEAD' ? '' : page, headers: { 'content-length': String(page.length) } };
}
```

```ts wrong | Counts the letters of the page, so a page with an ü is cut short
function handle(req: Req, sites: Record<string, Site>): Res {
  const fail = (status: number, headers: Record<string, string> = {}): Res => ({ status, body: '', headers: { 'content-length': '0', ...headers } });
  const site = sites[req.host];
  if (!site) return fail(404);
  if (!METHODS.includes(req.method)) return fail(501);
  if (!site.methods.includes(req.method)) return fail(405, { allow: site.methods.join(', ') });
  if (!site.allows(req.ip)) return fail(403);
  const rule = site.rewrites.find((r) => r.from.test(req.path));
  const page = site.files[rule ? rule.to : req.path];
  if (page === undefined) return fail(404);
  return { status: 200, body: req.method === 'HEAD' ? '' : page, headers: { 'content-length': String(page.length) } };
}
```

```ts wrong | Runs every rewrite rule one after the other
function handle(req: Req, sites: Record<string, Site>): Res {
  const fail = (status: number, headers: Record<string, string> = {}): Res => ({ status, body: '', headers: { 'content-length': '0', ...headers } });
  const site = sites[req.host];
  if (!site) return fail(404);
  if (!METHODS.includes(req.method)) return fail(501);
  if (!site.methods.includes(req.method)) return fail(405, { allow: site.methods.join(', ') });
  if (!site.allows(req.ip)) return fail(403);
  const page = site.files[site.rewrites.reduce((path, r) => path.replace(r.from, r.to), req.path)];
  if (page === undefined) return fail(404);
  return { status: 200, body: req.method === 'HEAD' ? '' : page, headers: { 'content-length': String(new TextEncoder().encode(page).length) } };
}
```

```ts wrong | Answers HEAD with the length of the empty body
function handle(req: Req, sites: Record<string, Site>): Res {
  const answer = (status: number, body = '', headers: Record<string, string> = {}): Res => ({ status, body, headers: { 'content-length': String(body.length), ...headers } });
  const site = sites[req.host];
  if (!site) return answer(404);
  if (!METHODS.includes(req.method)) return answer(501);
  if (!site.methods.includes(req.method)) return answer(405, '', { allow: site.methods.join(', ') });
  if (!site.allows(req.ip)) return answer(403);
  const rule = site.rewrites.find((r) => r.from.test(req.path));
  const page = site.files[rule ? rule.to : req.path];
  return page === undefined ? answer(404) : answer(200, req.method === 'HEAD' ? '' : page);
}
```

hint: A small helper that builds an error answer keeps each check on one line.
hint: Rewriting happens after the checks. `site.rewrites.find(...)` gives the first rule that fits, or `undefined`.
why: The order is part of the security. Everything a check reveals, it reveals to somebody who has not passed the checks after it. The difference between 405 and 501 helps honest clients: the first says "not here", the second "not on this server".

## code | file-path | Stay inside the folder
see: s17

To fetch the content, the server turns the path into a file name. An attacker asks for `/../../etc/passwd`. Write `fileFor(path)`. It returns the full file name below `ROOT`, or `null` if the request must be refused.

- Percent codes are decoded once: `%20` is a space and `%2e` is a dot. A broken code such as `%zz` is refused.
- `.` means "this folder" and `..` "one folder up". Work them out part by part. A path that climbs above `ROOT` at any point is refused.
- A path that ends in `/` falls back to `index.html` in that folder.
- A path that contains a zero byte (`%00`) or a backslash after decoding is refused.

```ts setup
const ROOT = '/srv/google';
```

```ts starter
function fileFor(path: string): string | null {
  return ROOT + path.replace('../', '');
}
```

```ts tests
test('ordinary files and the index', () => {
  assert.equal(fileFor('/logo.png'), '/srv/google/logo.png');
  assert.equal(fileFor('/'), '/srv/google/index.html');
  assert.equal(fileFor('/maps/'), '/srv/google/maps/index.html');
  assert.equal(fileFor('/my%20notes.txt'), '/srv/google/my notes.txt');
});
test('dots that stay inside are worked out', () => {
  assert.equal(fileFor('/maps/../logo.png'), '/srv/google/logo.png');
  assert.equal(fileFor('/./maps/./a.png'), '/srv/google/maps/a.png');
  assert.equal(fileFor('/notes..old/a...b.txt'), '/srv/google/notes..old/a...b.txt', 'only a part that is exactly two dots means "up"');
});
test('climbing out is refused', () => {
  for (const path of ['/../../etc/passwd', '/maps/../../etc/passwd', '/....//....//etc/../../../../passwd']) assert.equal(fileFor(path), null, path);
});
test('climbing out and back in is refused as well', () => {
  assert.equal(fileFor('/../google/logo.png'), null, 'the path left the folder on the way');
});
test('the same attack in percent codes is refused', () => {
  for (const path of ['/%2e%2e/%2e%2e/etc/passwd', '/..%2f..%2fetc/passwd', '/maps/%2E%2E/%2e./etc/passwd']) assert.equal(fileFor(path), null, path);
});
test('a neighbor folder whose name starts the same is outside', () => {
  assert.equal(fileFor('/../google-secrets/key.pem'), null, 'comparing the start of the text with /srv/google is not enough');
});
test('codes are decoded once, and broken or hidden characters are refused', () => {
  assert.equal(fileFor('/%252e%252e/a'), '/srv/google/%2e%2e/a', 'after one round this is a strange but harmless folder name');
  for (const path of ['/%zz', '/logo.png%00.txt', '/..%5c..%5cetc']) assert.equal(fileFor(path), null, path);
});
```

```ts solution
function fileFor(path: string): string | null {
  let decoded: string;
  try { decoded = decodeURIComponent(path); } catch { return null; }
  if (/[\0\\]/.test(decoded)) return null;
  const parts: string[] = [];
  for (const part of decoded.split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (parts.pop() === undefined) return null;
  }
  if (decoded.endsWith('/')) parts.push('index.html');
  return [ROOT, ...parts].join('/');
}
```

```ts wrong | Checks for dots before it decodes the percent codes
function fileFor(path: string): string | null {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (parts.pop() === undefined) return null;
  }
  if (path.endsWith('/')) parts.push('index.html');
  try { const file = decodeURIComponent([ROOT, ...parts].join('/')); return /[\0\\]/.test(file) ? null : file; } catch { return null; }
}
```

```ts wrong | Compares the start of the finished path, so a folder named google-secrets passes
function fileFor(path: string): string | null {
  try {
    const decoded = decodeURIComponent(path);
    if (/[\0\\]/.test(decoded)) return null;
    const parts: string[] = [];
    for (const part of (ROOT + decoded).split('/')) { if (part === '..') parts.pop(); else if (part && part !== '.') parts.push(part); }
    if (decoded.endsWith('/')) parts.push('index.html');
    const file = `/${parts.join('/')}`;
    return file.startsWith(ROOT) ? file : null;
  } catch { return null; }
}
```

hint: `decodeURIComponent` throws on a broken code. Decode first, once, and never again.
hint: Keep a list of folder names. `..` removes the last one, and if the list is empty the request has climbed out.
why: The starter's mistake, deleting `../` from the text, has been made many times, and `....//` defeats it because deleting the middle leaves a new `../`. Working out the path and then deciding is safe, since there is only one meaning left to check.

## text | nginx | Repair the configuration
see: s17

In practice you rarely write a server. You configure one. This nginx file should serve `google.com` and `www.google.com` from `/srv/google`, and it has three faults:

- A request for any other name also gets Google's pages. Nginx uses the block marked `default_server` for names it does not find. That block should answer `404` and serve no files.
- `/` shows an error. For a folder, nginx looks for `index.html` unless the file says otherwise, and this site's first page is called `home.html`.
- Everybody can open `/status`. Only the network `10.0.0.0/8` may, and all others are refused. Nginx takes the first rule that fits.

```nginx starter
server {
    listen 80 default_server;
    server_name google.com www.google.com;
    root /srv/google;

    location /status {
        deny all;
        allow 10.0.0.0/8;
    }
}
```

```ts setup
interface Block { name: string; args: string[]; children: Block[] }
// Reads nginx's syntax: "name args;" or "name args { ... }".
function parseNginx(text: string): Block[] {
  const tokens = text.replace(/#.*/g, '').match(/[{};]|[^\s{};]+/g) ?? [];
  const read = (nested: boolean): Block[] => {
    const out: Block[] = []; let words: string[] = [];
    while (tokens.length) {
      const t = tokens.shift()!;
      if (t !== ';' && t !== '{' && t !== '}') { words.push(t); continue; }
      if (t === '}') {
        if (!nested) throw new Error('there is a } too many');
        if (words.length) throw new Error(`"${words.join(' ')}" needs a ; at the end`);
        return out;
      }
      if (!words.length) throw new Error(`nothing stands before "${t}"`);
      out.push({ name: words[0], args: words.slice(1), children: t === '{' ? read(true) : [] }); words = [];
    }
    if (nested) throw new Error('a } is missing');
    if (words.length) throw new Error(`"${words.join(' ')}" needs a ; at the end`);
    return out;
  };
  return read(false);
}
const all = (blocks: Block[], name: string) => blocks.filter((b) => b.name === name);
```

```ts tests
const servers = all(parseNginx(answer), 'server');
const isDefault = (s: Block) => all(s.children, 'listen').some((l) => l.args.includes('default_server'));
const names = (s: Block) => all(s.children, 'server_name').flatMap((n) => n.args);
const deep = (s: Block, name: string): Block[] => s.children.flatMap((c) => [...(c.name === name ? [c] : []), ...deep(c, name)]);
// What the block answers to every request: a return of its own, or one in "location /".
const returns = (s: Block) => [s, ...all(s.children, 'location').filter((l) => l.args[l.args.length - 1] === '/' && l.args[0] !== '=')].flatMap((b) => all(b.children, 'return')).map((r) => r.args[0]);
const google = servers.find((s) => names(s).includes('google.com'));
const fallback = servers.filter(isDefault);
test('both names of the site are served from its folder', () => {
  assert.ok(google, 'no server block has the server_name google.com');
  assert.ok(names(google!).includes('www.google.com'), 'www.google.com is missing');
  assert.deepEqual(all(google!.children, 'root').map((r) => r.args), [['/srv/google']]);
  assert.ok(all(google!.children, 'listen').some((l) => /(^|:)80$/.test(l.args[0])), 'the site does not listen on port 80');
});
test('an unknown name gets 404 and no files', () => {
  assert.equal(fallback.length, 1, 'number of blocks marked default_server');
  assert.ok(fallback[0] !== google, 'the default block is still the Google site, so every unknown name gets its pages');
  assert.ok(returns(fallback[0]).includes('404'), 'the default block does not return 404');
  assert.equal(deep(fallback[0], 'root').length, 0, 'the default block should not have a folder');
});
test('a request for / finds home.html', () => {
  assert.ok(all(google!.children, 'index').some((i) => i.args.includes('home.html')), 'the index directive does not name home.html');
  assert.deepEqual(returns(google!), [], 'a return in the Google block answers before any file is looked for');
});
test('/status is open to 10.0.0.0/8 and to nobody else', () => {
  const status = all(google!.children, 'location').find((l) => l.args[l.args.length - 1] === '/status');
  assert.ok(status, 'the location /status is gone');
  const rules = status!.children.filter((r) => r.name === 'allow' || r.name === 'deny').map((r) => `${r.name} ${r.args[0]}`);
  assert.deepEqual(rules, ['allow 10.0.0.0/8', 'deny all'], 'rules are tried from top to bottom, and the first that fits decides');
});
```

```nginx solution
server {
    listen 80 default_server;
    return 404;
}

server {
    listen 80;
    server_name google.com www.google.com;
    root /srv/google;
    index home.html;

    location /status {
        allow 10.0.0.0/8;
        deny all;
    }
}
```

```nginx wrong | Allows the inner network and forgets to refuse the rest
server {
    listen 80 default_server;
    return 404;
}
server {
    listen 80;
    server_name google.com www.google.com;
    root /srv/google;
    index home.html;
    location /status {
        allow 10.0.0.0/8;
    }
}
```

```nginx wrong | Adds a second block but leaves the default mark on the site
server {
    listen 80 default_server;
    server_name google.com www.google.com;
    root /srv/google;
    index home.html;
    location /status {
        allow 10.0.0.0/8;
        deny all;
    }
}
server {
    listen 80;
    server_name _;
    return 404;
}
```

hint: Add a second `server` block with `listen 80 default_server;` and `return 404;`, and take the mark away from the site.
hint: The directive that names the file for a folder is `index`.
hint: Both lines for `/status` are right. Only their order is wrong.
why: A server that answers to any name lets an attacker choose the name. Links in password mails are often built from the `Host` header, so a request with a false one can send a real user to a false site. Refusing unknown names closes that door for every program behind the server.
