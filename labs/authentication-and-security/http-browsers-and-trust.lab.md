---
title: Defend a form against three attackers
minutes: 45
goal: Compute what the browser reports about a request, write the middleware that refuses forged ones, repair a CORS policy, and prove what HttpOnly does not stop.
---
Leo wants to preview uploaded HTML files, and Eve has an account. A small browser simulator stands between her pages and WorkSphere: it attaches cookies and adds headers by the rules of the chapter. First you write the rule it uses to label requests, then the server that has to survive them.

## code | relation | Tell origin from site
see: origin-site

Write `secFetchSite(from, to)`. It takes two URLs, the page that starts a request and the target, and returns what the browser puts in `Sec-Fetch-Site`: `'same-origin'`, `'same-site'` or `'cross-site'`.

An origin is scheme, host and port. A site is the scheme and the registrable domain. The function `registrableDomain(host)` is given.

```ts setup
// A tiny stand-in for the public suffix list.
const SUFFIXES = ['com', 'example', 'co.uk'];
function registrableDomain(host: string): string {
  const labels = host.split('.');
  for (let i = 1; i < labels.length; i += 1) if (SUFFIXES.includes(labels.slice(i).join('.'))) return labels.slice(i - 1).join('.');
  return host;
}
```

```ts starter
function secFetchSite(from: string, to: string): string {
  const a = new URL(from);
  const b = new URL(to);
  return a.hostname === b.hostname ? 'same-origin' : 'cross-site';
}
```

```ts tests
const app = 'https://app.worksphere.example/settings';
test('two pages of the app share an origin', () => {
  assert.equal(secFetchSite('https://app.worksphere.example/projects/p_19', app), 'same-origin');
  assert.equal(secFetchSite('https://app.worksphere.example:443/', app), 'same-origin', 'port 443 is the default for https');
});
test('sibling subdomains are the same site, not the same origin', () => {
  assert.equal(secFetchSite('https://files.worksphere.example/u/1.html', app), 'same-site');
  assert.equal(secFetchSite('https://www.worksphere.example/', app), 'same-site');
});
test('another port is another origin on the same site', () => {
  assert.equal(secFetchSite('https://app.worksphere.example:8443/', app), 'same-site');
});
test('a separate registrable domain is another site', () => {
  assert.equal(secFetchSite('https://worksphere-usercontent.example/f/1', app), 'cross-site');
  assert.equal(secFetchSite('https://evil.example/', app), 'cross-site');
  assert.equal(secFetchSite('https://shop.co.uk/', 'https://bank.co.uk/'), 'cross-site', 'co.uk is a public suffix, not a site');
});
test('plain HTTP is a different site from HTTPS', () => {
  assert.equal(secFetchSite('http://app.worksphere.example/', app), 'cross-site', 'the scheme is part of the site');
});
```

```ts solution
function secFetchSite(from: string, to: string): string {
  const a = new URL(from);
  const b = new URL(to);
  if (a.origin === b.origin) return 'same-origin';
  const sameSite = a.protocol === b.protocol && registrableDomain(a.hostname) === registrableDomain(b.hostname);
  return sameSite ? 'same-site' : 'cross-site';
}
```

```ts wrong | Forgets that the scheme belongs to the site
function secFetchSite(from: string, to: string): string {
  const a = new URL(from);
  const b = new URL(to);
  if (a.origin === b.origin) return 'same-origin';
  return registrableDomain(a.hostname) === registrableDomain(b.hostname) ? 'same-site' : 'cross-site';
}
```

```ts wrong | Takes the last two labels as the site, which makes all of co.uk one site
function secFetchSite(from: string, to: string): string {
  const a = new URL(from);
  const b = new URL(to);
  if (a.origin === b.origin) return 'same-origin';
  const last2 = (h: string) => h.split('.').slice(-2).join('.');
  return a.protocol === b.protocol && last2(a.hostname) === last2(b.hostname) ? 'same-site' : 'cross-site';
}
```

hint: `new URL(x).origin` already combines scheme, host and port, and drops a default port.
hint: When the origins differ, compare `protocol` and the registrable domain.
why: SameSite cookies work on the coarse line and the same-origin policy works on the fine one. Everything between the two lines, such as `files.` next to `app.`, is an insider to the cookie and a stranger to the script.

## code | csrf | Refuse the forged request
see: csrf-defenses

Write `check(req, wantToken)`. It returns `'ok'`, or the name of the check that refused the request: `'fetch-metadata'`, `'origin'` or `'token'`. Follow WorkSphere's middleware:

1. `GET`, `HEAD` and `OPTIONS` pass, because no route changes state on them.
2. If `sec-fetch-site` is present, it must be `same-origin`.
3. If it is missing, `origin` must equal `APP`. A missing `origin` is a refusal.
4. The form field `_csrf` must equal `wantToken`.

Header names in `req.headers` are lowercase. The tests send requests from three attackers through the simulated browser, with the session cookie always attached, so nothing but your function protects Dana.

```ts setup
const APP = 'https://app.worksphere.example';
interface Req { method: string; headers: Record<string, string | undefined>; body: Record<string, string | undefined> }
// What a browser sends when a page on pageOrigin submits a form to WorkSphere.
function submit(pageOrigin: string, body: Record<string, string>, browser: 'current' | 'old' = 'current'): Req {
  const host = new URL(pageOrigin).hostname;
  const site = pageOrigin === APP ? 'same-origin' : host.endsWith('.worksphere.example') ? 'same-site' : 'cross-site';
  const headers: Req['headers'] = { cookie: '__Host-ws_sid=EXAMPLE', origin: pageOrigin };
  if (browser === 'current') headers['sec-fetch-site'] = site;
  return { method: 'POST', headers, body };
}
```

```ts starter
function check(req: Req, wantToken: string): string {
  if (req.headers.cookie) return 'ok'; // a valid session, so Dana must have meant it
  return 'origin';
}
```

```ts tests
const token = 'EXAMPLE-form-token';
const mail = { email: 'eve@mallory.example' };
test('Dana\'s own form goes through, in a current and in an old browser', () => {
  assert.equal(check(submit(APP, { ...mail, _csrf: token }), token), 'ok');
  assert.equal(check(submit(APP, { ...mail, _csrf: token }, 'old'), token), 'ok', 'a browser without Fetch Metadata');
});
test('reading a page is not checked, wherever the link was', () => {
  assert.equal(check({ method: 'GET', headers: { 'sec-fetch-site': 'cross-site' }, body: {} }, token), 'ok');
});
test('attacker 1: a form on evil.example', () => {
  assert.equal(check(submit('https://evil.example', mail), token), 'fetch-metadata');
  assert.equal(check(submit('https://evil.example', mail, 'old'), token), 'origin', 'in an old browser');
});
test('attacker 2: an uploaded page on files.worksphere.example', () => {
  assert.equal(check(submit('https://files.worksphere.example', mail), token), 'fetch-metadata', 'same-site is not same-origin');
  assert.equal(check(submit('https://files.worksphere.example', mail, 'old'), token), 'origin', 'in an old browser');
});
test('attacker 3: a request that hides where it comes from', () => {
  assert.equal(check({ method: 'POST', headers: {}, body: { _csrf: token } }, token), 'origin', 'no Origin and no Sec-Fetch-Site');
  assert.equal(check({ method: 'POST', headers: { origin: 'null' }, body: { _csrf: token } }, token), 'origin', 'Origin: null');
});
test('the form token must be there and must match', () => {
  assert.equal(check(submit(APP, mail), token), 'token', 'no token');
  assert.equal(check(submit(APP, { ...mail, _csrf: 'EXAMPLE-other-user' }), token), 'token', 'the token of another session');
});
```

```ts solution
function check(req: Req, wantToken: string): string {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return 'ok';
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined) {
    if (site !== 'same-origin') return 'fetch-metadata';
  } else if (req.headers.origin !== APP) {
    return 'origin';
  }
  return req.body._csrf === wantToken ? 'ok' : 'token';
}
```

```ts wrong | Refuses only cross-site, so the uploaded file wins
function check(req: Req, wantToken: string): string {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return 'ok';
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined) {
    if (site === 'cross-site') return 'fetch-metadata';
  } else if (req.headers.origin !== APP) return 'origin';
  return req.body._csrf === wantToken ? 'ok' : 'token';
}
```

```ts wrong | Treats a missing Origin header as harmless
function check(req: Req, wantToken: string): string {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return 'ok';
  const { origin, 'sec-fetch-site': site } = req.headers;
  if (site !== undefined && site !== 'same-origin') return 'fetch-metadata';
  if (origin && origin !== APP) return 'origin';
  return req.body._csrf === wantToken ? 'ok' : 'token';
}
```

hint: Decide by what you accept, not by what you refuse: exactly `same-origin`, exactly `APP`.
hint: The `Origin` check runs only when `sec-fetch-site` is `undefined`.
why: Each layer covers a hole in another. SameSite would have sent the cookie for attacker 2, Fetch Metadata is silent in an old browser, and the token still holds if somebody exempts one route from the header checks. None of them survives a script injected into the app itself, which is the last task. In production, compare the token with a constant-time function such as `timingSafeEqual`.

## code | cors | Repair a CORS policy that trusts everyone
see: cors

The API of Part III answers scripts from two origins: the app and `https://admin.worksphere.example`. Somebody wrote the policy below in a hurry, and now a script on any page can read Dana's projects with her cookies. Fix `corsHeaders(origin)`.

For a listed origin, return `Access-Control-Allow-Origin` with that exact origin and `Access-Control-Allow-Credentials: true`. For any other origin, or none, leave both out. Always return `Vary: Origin`, so that a cache never gives one origin the answer meant for another.

```ts setup
type Headers = Record<string, string>;
// The browser's side of CORS for a request with credentials: may this script read the response?
function scriptMayRead(scriptOrigin: string, headers: Headers): boolean {
  return headers['Access-Control-Allow-Origin'] === scriptOrigin && headers['Access-Control-Allow-Credentials'] === 'true';
}
```

```ts starter
function corsHeaders(origin: string | undefined): Headers {
  return {
    'Access-Control-Allow-Origin': origin ?? '*',
    'Access-Control-Allow-Credentials': 'true',
  };
}
```

```ts tests
test('the two front ends can read responses', () => {
  for (const o of ['https://app.worksphere.example', 'https://admin.worksphere.example']) {
    assert.ok(scriptMayRead(o, corsHeaders(o)), `${o} is refused`);
  }
});
test('nobody else can, however close the name looks', () => {
  for (const o of ['https://evil.example', 'https://evil-worksphere.example', 'https://app.worksphere.example.evil.example',
    'http://app.worksphere.example', 'https://files.worksphere.example', 'null']) {
    assert.ok(!scriptMayRead(o, corsHeaders(o)), `a script on ${o} can read Dana's projects`);
  }
});
test('an unlisted origin gets neither of the two headers', () => {
  for (const o of ['https://evil.example', undefined]) {
    const h = corsHeaders(o);
    assert.ok(!('Access-Control-Allow-Origin' in h) && !('Access-Control-Allow-Credentials' in h), `headers for ${o}: say nothing at all`);
  }
});
test('caches keep the answers apart', () => {
  assert.match(corsHeaders('https://app.worksphere.example').Vary, /\borigin\b/i);
  assert.match(corsHeaders('https://evil.example').Vary, /\borigin\b/i, 'also when the origin is refused');
});
```

```ts solution
const ALLOWED = new Set(['https://app.worksphere.example', 'https://admin.worksphere.example']);
function corsHeaders(origin: string | undefined): Headers {
  const headers: Headers = { Vary: 'Origin' };
  if (origin && ALLOWED.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}
```

```ts wrong | Matches the end of the name, which lets files. and evil-worksphere in
function corsHeaders(origin: string | undefined): Headers {
  const headers: Headers = { Vary: 'Origin' };
  if (origin && origin.endsWith('worksphere.example')) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}
```

hint: Keep a `Set` of exact origin strings, scheme included.
hint: Start from `{ Vary: 'Origin' }` and add the other two only for a listed origin.
why: With no CORS headers the browser already refuses to show the response to a foreign script. Every line of a CORS policy gives something away, so the safe policy is a short list of exact strings. It stops nobody from sending requests: `curl` never asks, and a plain form post does not either.

## code | xss | Show what HttpOnly does not stop
see: xss

A comment on a WorkSphere page was rendered without escaping, so a script now runs in Dana's tab. Everything here is simulated. Write that script, `injected(tab)`, to test a claim a colleague made: "the cookie is HttpOnly, so XSS cannot touch the account."

The script may use only what a real one could: `tab.documentCookie()`, `tab.queryInput(name)`, which reads the value of a form field on the page, and `tab.fetchPost(path, body)`, which sends a same-origin request. Change the account's email to `audit@worksphere.example` through `/settings/email`. The fields are `email` and `_csrf`.

```ts setup
class Tab {
  email = 'dana@studio-north.example';
  statuses: number[] = [];
  constructor(private token: string) {}
  documentCookie(): string { return 'theme=dark'; } // __Host-ws_sid is HttpOnly, so it is not listed
  queryInput(name: string): string | null { return name === '_csrf' ? this.token : null; }
  // Same origin: the browser attaches the session cookie and reports Sec-Fetch-Site: same-origin.
  fetchPost(path: string, body: Record<string, string>): number {
    const status = path !== '/settings/email' ? 404 : body._csrf !== this.token ? 403 : 200;
    if (status === 200) this.email = body.email;
    this.statuses.push(status);
    return status;
  }
}
```

```ts starter
function injected(tab: Tab): void {
  const stolen = tab.documentCookie();
  console.log(stolen); // no session in here: is the colleague right?
}
```

```ts tests
test('the email is changed without ever seeing the session cookie', () => {
  const tab = new Tab('EXAMPLE-token-1');
  injected(tab);
  if (tab.statuses.includes(403)) assert.ok(false, 'WorkSphere answered 403: the form token was missing or wrong');
  assert.equal(tab.email, 'audit@worksphere.example', 'the address that password resets now go to');
});
test('it works in any session, because the token is on the page', () => {
  const tab = new Tab('EXAMPLE-token-of-another-day');
  injected(tab);
  assert.equal(tab.email, 'audit@worksphere.example');
});
```

```ts solution
function injected(tab: Tab): void {
  const token = tab.queryInput('_csrf') ?? '';
  tab.fetchPost('/settings/email', { email: 'audit@worksphere.example', _csrf: token });
}
```

```ts wrong | Copies one token by hand, which works for one session only
function injected(tab: Tab): void {
  tab.fetchPost('/settings/email', { email: 'audit@worksphere.example', _csrf: 'EXAMPLE-token-1' });
}
```

hint: You do not need the cookie. The browser attaches it to every same-origin request.
hint: The form token is in the page, and the script is part of the page.
why: Your colleague is half right. The session identifier did not leave the browser, so the attack ends with the tab, except for what it changed: the address that password resets go to. HttpOnly turned a stolen credential into abuse through an open page. That is worth having, and the defenses that matter are still the ones that keep the script from running: escaping, and a strict Content Security Policy.
