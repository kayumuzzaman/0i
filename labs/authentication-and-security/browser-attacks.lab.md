---
title: Harden WorkSphere against Nina's four moves
minutes: 45
goal: Encode a stored project name, send a strict policy with a fresh nonce, refuse forged writes from other sites and siblings, answer CORS without reflecting, and say what the policy does not stop.
---
Nina has a week to attack WorkSphere's browser surface. The rule is pessimistic: Eve can get a logged-in user to open a page Eve controls, and somewhere in the app there is still a bug.

Each task is one wall. None of them replaces another.

## code | encode | Make a project name stay a name
see: xss

A guest may name a project anything. Write `projectLink(name)`, which returns `<a title="NAME">NAME</a>` with the name encoded so that it stays text both between the tags and inside the double-quoted attribute. Encode `&`, `<`, `>`, `"` and `'`, every occurrence, and change nothing else.

```ts starter
function projectLink(name: string): string {
  return `<a title="${name}">${name}</a>`;
}
```

```ts tests
const parts = (name: string) => /^<a title="([^"]*)">([^<]*)<\/a>$/.exec(projectLink(name));
const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_m, e: string) =>
  e[0] !== '#' ? named[e] ?? '' : String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
test('an ordinary name is unchanged', () => {
  assert.equal(projectLink('Q3 roadmap'), '<a title="Q3 roadmap">Q3 roadmap</a>');
});
test('a tag in the name stays text, however many there are', () => {
  const m = parts('<script>a()</script><img src=x onerror=b()>');
  assert.ok(m, 'some < from the name reached the markup');
  assert.ok(!(m?.[2] ?? '>').includes('>'), 'encode > as well');
});
test('a quote cannot leave the attribute', () => {
  const m = parts('x" onmouseover="steal()');
  assert.ok(m, 'the name closed the attribute and added one of its own');
});
test('the reader still sees exactly what was typed', () => {
  for (const name of ['Tom & "Jerry\'s" <plan>', '&lt; is how you write <', "''&&"]) {
    const m = parts(name);
    assert.ok(m);
    assert.ok(!(m?.[1] ?? "'").includes("'"), "encode ' too, for attributes quoted the other way");
    assert.equal(decode(m?.[1] ?? ''), name);
    assert.equal(decode(m?.[2] ?? ''), name);
  }
});
```

```ts solution
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function projectLink(name: string): string {
  const safe = name.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);
  return `<a title="${safe}">${safe}</a>`;
}
```

```ts wrong | Encodes angle brackets and forgets the quotes
function projectLink(name: string): string {
  const safe = name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<a title="${safe}">${safe}</a>`;
}
```

```ts wrong | Encodes the ampersand last, which encodes the encodings
function projectLink(name: string): string {
  const safe = name.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/&/g, '&amp;');
  return `<a title="${safe}">${safe}</a>`;
}
```

hint: One regular expression with a character class and a lookup table handles all five in a single pass, so order stops mattering.
why: This is the fix. It is right for HTML text and quoted attributes only: a URL, a script block or a stylesheet each need their own encoding, which is why a template engine that knows the context beats a helper you must remember to call.

## code | policy | A policy with a fresh nonce
see: csp

Write `respond(projectName)`. It returns `{ csp, html }`: the value of the `Content-Security-Policy` header and the page. The page must load `/app.js` with a `<script>` tag that the policy authorizes, and show the name in an `<h1>` using the given `escapeHtml`.

The policy must authorize scripts by a nonce with `'strict-dynamic'`, forbid plugins, forbid changing the base URL, forbid all framing and require Trusted Types. The nonce is at least 16 random bytes from `crypto.getRandomValues`, new for every response.

```ts setup
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
}
function directives(csp: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of csp.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name && !out.has(name.toLowerCase())) out.set(name.toLowerCase(), values); // the first one wins
  }
  return out;
}
```

```ts starter
function respond(projectName: string): { csp: string; html: string } {
  const csp = "script-src 'self' 'unsafe-inline'";
  const html = `<h1>${escapeHtml(projectName)}</h1><script src="/app.js"></script>`;
  return { csp, html };
}
```

```ts tests
const nonceOf = (csp: string) => (directives(csp).get('script-src') ?? []).map((v) => /^'nonce-([A-Za-z0-9+/_-]+={0,2})'$/.exec(v)?.[1]).find(Boolean) ?? '';
test('scripts need the nonce, and trust passes on from there', () => {
  const src = directives(respond('x').csp).get('script-src') ?? [];
  assert.ok(nonceOf(respond('x').csp), "script-src needs a 'nonce-...' source");
  assert.ok(src.includes("'strict-dynamic'"), "add 'strict-dynamic'");
  assert.ok(!src.includes("'unsafe-eval'") && !src.includes("'unsafe-hashes'"), 'no unsafe-eval or unsafe-hashes');
});
test('the other sinks are closed', () => {
  const d = directives(respond('x').csp);
  assert.deepEqual(d.get('object-src'), ["'none'"], "object-src 'none'");
  assert.deepEqual(d.get('base-uri'), ["'none'"], "base-uri 'none'");
  assert.deepEqual(d.get('frame-ancestors'), ["'none'"], "frame-ancestors 'none'");
  assert.deepEqual(d.get('require-trusted-types-for'), ["'script'"], "require-trusted-types-for 'script'");
});
test('the page script carries the same nonce as the header', () => {
  const { csp, html } = respond('x');
  assert.ok(html.includes(`<script nonce="${nonceOf(csp)}" src="/app.js"></script>`), 'write it as <script nonce="..." src="/app.js"></script>');
});
test('every response has its own long nonce', () => {
  const seen = new Set(Array.from({ length: 50 }, () => nonceOf(respond('x').csp)));
  assert.equal(seen.size, 50, 'a nonce that repeats is one an attacker can learn and reuse');
  assert.ok([...seen].every((n) => n.length >= 22), '16 random bytes are at least 22 characters of base64');
});
test('the name is still encoded', () => {
  assert.ok(!respond('<script>x()</script>').html.includes('<script>'), 'the policy is the second wall, not the first');
});
```

```ts solution
function respond(projectName: string): { csp: string; html: string } {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const csp = [
    "default-src 'self'",
    `script-src 'nonce-${nonce}' 'strict-dynamic'`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "require-trusted-types-for 'script'",
  ].join('; ');
  const html = `<h1>${escapeHtml(projectName)}</h1><script nonce="${nonce}" src="/app.js"></script>`;
  return { csp, html };
}
```

```ts wrong | Makes one nonce when the server starts
const bootNonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
function respond(projectName: string): { csp: string; html: string } {
  const csp = `default-src 'self'; script-src 'nonce-${bootNonce}' 'strict-dynamic'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'`;
  return { csp, html: `<h1>${escapeHtml(projectName)}</h1><script nonce="${bootNonce}" src="/app.js"></script>` };
}
```

```ts wrong | Locks down script-src and stops there
function respond(projectName: string): { csp: string; html: string } {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const csp = `default-src 'self'; script-src 'nonce-${nonce}' 'strict-dynamic'`;
  return { csp, html: `<h1>${escapeHtml(projectName)}</h1><script nonce="${nonce}" src="/app.js"></script>` };
}
```

hint: `btoa(String.fromCharCode(...bytes))` turns random bytes into base64.
hint: `script-src` does not cover `base-uri` or `frame-ancestors`, and `default-src` does not either.
why: The nonce is worth something only while the attacker cannot know it in advance. A cached page with a baked-in nonce has the same problem as a constant.

## code | csrf | Refuse the write Dana did not mean
see: csrf

Write `accept(req, sessionToken)` for a route that changes state. The app's origin is `https://app.worksphere.example`. Return `true` only when **all** of this holds:

- The method on the wire is `POST`. A `_method` field in the body is never honored.
- The request is same-origin: `Sec-Fetch-Site` is `same-origin`. Only when that header is absent, `Origin` must equal the app's origin exactly.
- `body._csrf` equals the token bound to this session, which is not empty.

Header names arrive in lower case.

```ts setup
interface Req { method: string; headers: Record<string, string | undefined>; body: Record<string, string | undefined> }
const APP = 'https://app.worksphere.example';
function req(headers: Record<string, string>, csrf?: string, method = 'POST', extra: Record<string, string> = {}): Req {
  return { method, headers, body: { _csrf: csrf, ...extra } };
}
```

```ts starter
function accept(req: Req, sessionToken: string): boolean {
  return req.headers['sec-fetch-site'] !== 'cross-site';
}
```

```ts tests
test("the app's own form is accepted, in new browsers and old", () => {
  assert.equal(accept(req({ 'sec-fetch-site': 'same-origin', origin: APP }, 't1'), 't1'), true);
  assert.equal(accept(req({ origin: APP }, 't1'), 't1'), true);
});
test('another site is refused', () => {
  assert.equal(accept(req({ 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }, 't1'), 't1'), false);
  assert.equal(accept(req({ origin: 'https://evil.example' }, 't1'), 't1'), false);
});
test('a sibling subdomain is refused although it is the same site', () => {
  assert.equal(accept(req({ 'sec-fetch-site': 'same-site', origin: 'https://status.worksphere.example' }, 't1'), 't1'), false);
});
test('the Origin fallback is an exact match, and no header at all proves nothing', () => {
  assert.equal(accept(req({ 'sec-fetch-site': 'same-site', origin: APP }, 't1'), 't1'), false, 'when Sec-Fetch-Site has said no, Origin is not asked again');
  assert.equal(accept(req({ origin: APP + '.evil.example' }, 't1'), 't1'), false);
  assert.equal(accept(req({ origin: 'null' }, 't1'), 't1'), false);
  assert.equal(accept(req({}, 't1'), 't1'), false);
});
test('the token is required even from the same origin', () => {
  const same = { 'sec-fetch-site': 'same-origin' };
  assert.equal(accept(req(same, 'other'), 't1'), false);
  assert.equal(accept(req(same), 't1'), false);
  assert.equal(accept(req(same, ''), ''), false, 'a session without a token accepts nothing');
});
test('a GET is never a write, whatever the body says', () => {
  assert.equal(accept(req({ 'sec-fetch-site': 'same-origin' }, 't1', 'GET', { _method: 'POST' }), 't1'), false);
});
```

```ts solution
function accept(req: Req, sessionToken: string): boolean {
  if (req.method !== 'POST') return false;
  const site = req.headers['sec-fetch-site'];
  const sameOrigin = site === undefined ? req.headers['origin'] === APP : site === 'same-origin';
  return sameOrigin && sessionToken !== '' && req.body['_csrf'] === sessionToken;
}
```

```ts wrong | Rejects only cross-site, so a sibling gets through
function accept(req: Req, sessionToken: string): boolean {
  if (req.method !== 'POST') return false;
  const site = req.headers['sec-fetch-site'];
  const ok = site === undefined ? req.headers['origin'] === APP : site !== 'cross-site';
  return ok && sessionToken !== '' && req.body['_csrf'] === sessionToken;
}
```

```ts wrong | Gives Origin a second chance after Sec-Fetch-Site has refused
function accept(req: Req, sessionToken: string): boolean {
  if (req.method !== 'POST') return false;
  const site = req.headers['sec-fetch-site'];
  const sameOrigin = site === 'same-origin' || req.headers['origin'] === APP;
  return sameOrigin && sessionToken !== '' && req.body['_csrf'] === sessionToken;
}
```

```ts wrong | Trusts the header and drops the token
function accept(req: Req, sessionToken: string): boolean {
  if (req.method !== 'POST') return false;
  const site = req.headers['sec-fetch-site'];
  return site === undefined ? req.headers['origin'] === APP : site === 'same-origin';
}
```

```ts wrong | Lets the body choose the method
function accept(req: Req, sessionToken: string): boolean {
  if ((req.body['_method'] ?? req.method) !== 'POST') return false;
  const site = req.headers['sec-fetch-site'];
  const sameOrigin = site === undefined ? req.headers['origin'] === APP : site === 'same-origin';
  return sameOrigin && sessionToken !== '' && req.body['_csrf'] === sessionToken;
}
```

hint: Decide which header speaks first, then treat the other as a fallback, not as a second chance.
why: `SameSite=Lax` sends the cookie for every sibling under `worksphere.example`. The same-origin check and the session-bound token are the parts that do not depend on the browser withholding it. On a real server, compare the token with a constant-time function such as Node's `crypto.timingSafeEqual`.

## code | cors | Let one origin read, and only that one
see: cors

A reporting page that WorkSphere runs on `https://reports.worksphere.example` must read `/api/me` with the session cookie. It is the same site as the app, so the `Lax` cookie travels, but it is another origin, so it needs CORS.

Write `corsHeaders(origin)`, given the request's `Origin` header or `undefined`. For that one origin, return `Access-Control-Allow-Origin`, `Access-Control-Allow-Credentials: 'true'` and `Vary: 'Origin'`. For anything else, return only `Vary: 'Origin'`, so that no cache hands one origin's answer to another.

```ts starter
function corsHeaders(origin: string | undefined): Record<string, string> {
  return { 'Access-Control-Allow-Origin': origin ?? '*', 'Access-Control-Allow-Credentials': 'true' };
}
```

```ts tests
const REPORTS = 'https://reports.worksphere.example';
test('the reporting page is allowed, with credentials', () => {
  assert.deepEqual(corsHeaders(REPORTS), { 'Access-Control-Allow-Origin': REPORTS, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' });
});
test('other sites, siblings and look-alikes get no grant', () => {
  for (const o of ['https://evil.example', 'https://status.worksphere.example', REPORTS + '.evil.example', 'https://evilreports.worksphere.example', 'http://reports.worksphere.example', 'https://reports.worksphere.example:8443'])
    assert.deepEqual(corsHeaders(o), { Vary: 'Origin' }, o + ' must not be allowed');
});
test('null and a missing Origin get no grant', () => {
  assert.deepEqual(corsHeaders('null'), { Vary: 'Origin' });
  assert.deepEqual(corsHeaders(undefined), { Vary: 'Origin' });
});
```

```ts solution
function corsHeaders(origin: string | undefined): Record<string, string> {
  const allowed = 'https://reports.worksphere.example';
  if (origin !== allowed) return { Vary: 'Origin' };
  return { 'Access-Control-Allow-Origin': allowed, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' };
}
```

```ts wrong | Allows every subdomain
function corsHeaders(origin: string | undefined): Record<string, string> {
  if (!origin || !/^https:\/\/[a-z]+\.worksphere\.example$/.test(origin)) return { Vary: 'Origin' };
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' };
}
```

```ts wrong | Checks that the origin starts with the right text
function corsHeaders(origin: string | undefined): Record<string, string> {
  if (!origin?.startsWith('https://reports.worksphere.example')) return { Vary: 'Origin' };
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' };
}
```

hint: Compare the whole string. There is nothing to parse when only one value is acceptable.
why: An exact match has no look-alikes. This grants reading only: the route still authenticates the session and authorizes the request, and `curl` never looks at these headers.

## sort | limits | Where the strict policy ends
see: csp-not

WorkSphere sends the policy from the second task, and each case below happens in a browser that enforces it. Does the policy itself stop it?

item: An injected `<img onerror=...>` lands in the page || The policy stops it || An inline handler is inline script, and none is allowed without the nonce or an explicit keyword.
item: Trusted code passes an attacker's string to `eval` || The policy stops it || Without `'unsafe-eval'` the call is refused.
item: `evil.example` frames the workspace deletion screen || The policy stops it || `frame-ancestors 'none'` refuses every frame, whatever the cookie says.
item: Injected markup draws a fake sign-in form that posts to Eve || It gets through || No script runs, and this policy sets no `form-action`, which `default-src` does not cover.
item: A trusted script builds a `<script>` whose address it reads from `location.hash`, through a lax Trusted Types policy || It gets through || `'strict-dynamic'` passes trust to scripts that trusted scripts create, and a weak policy vouches for the address.
item: A page on another site submits a form to WorkSphere with Dana's cookie || It gets through || The policy governs what WorkSphere's pages load and run, not what other pages send.
item: A double-click trick drives a button in a top-level window || It gets through || No frame is involved, so `frame-ancestors` has nothing to refuse.

hint: Ask what the browser would have to load or run, and on whose page.
why: Everything in the second group needs a different control: encoding, safe DOM APIs, a reviewed sanitizing policy, the CSRF checks from the third task, or a confirmation that the server enforces.
