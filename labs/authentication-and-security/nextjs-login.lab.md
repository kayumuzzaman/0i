---
title: Put the real checks where Next.js runs them
minutes: 30
goal: Write the data access layer's session check, guard a Route Handler against cross-site posts, and configure a library to WorkSphere's revocation and callback rules.
---
WorkSphere Reports is a Next.js app that signs in through WorkSphere's OpenID Provider. The framework splits a request across a proxy, Server Components, Server Actions and Route Handlers, and each task is one of the places where a check ends up in the wrong one. The code here is framework-neutral TypeScript with the same shapes, because a lab page cannot run Next.js.

## code | dal | Write verifySession for the data access layer
see: map

`proxy` is already written: it only checks that a session cookie exists, as Next.js advises. Write `verifySession(cookie, table, now)` for the data access layer. It returns the session when the cookie's SHA-256 (hex) is a key in the table and that session is not revoked, has not passed `idleExpiresAt` or `absoluteExpiresAt` (expired once `now` reaches either), and belongs to an active account. Otherwise it returns `null`. Reject a missing cookie or one over 64 characters before hashing.

```ts setup
interface Session { userId: string; revoked: boolean; idleExpiresAt: number; absoluteExpiresAt: number; accountActive: boolean }
type Table = Map<string, Session>;
async function sha256hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function proxy(cookie: string | undefined): 'next' | 'redirect' { return cookie ? 'next' : 'redirect'; }
async function tableWith(id: string, s: Partial<Session> = {}): Promise<Table> {
  return new Map([[await sha256hex(id), { userId: 'u_42', revoked: false, idleExpiresAt: 1000, absoluteExpiresAt: 5000, accountActive: true, ...s }]]);
}
```

```ts starter
async function verifySession(cookie: string | undefined, table: Table, now: number): Promise<Session | null> {
  // The proxy already checked that the cookie exists.
  return cookie ? { userId: 'u_42', revoked: false, idleExpiresAt: 0, absoluteExpiresAt: 0, accountActive: true } : null;
}
```

```ts tests
test('a real session is found', async () => {
  const t = await tableWith('S7');
  assert.equal((await verifySession('S7', t, 10))?.userId, 'u_42');
});
test('a typed cookie passes the proxy but not the data access layer', async () => {
  const t = await tableWith('S7');
  assert.equal(proxy('abc'), 'next', 'the proxy is only optimistic');
  assert.equal(await verifySession('abc', t, 10), null, 'a made-up cookie value');
  assert.equal(await verifySession(undefined, t, 10), null);
  assert.equal(await verifySession('x'.repeat(65), t, 10), null, 'an absurdly long value');
});
test('revoked, expired and disabled sessions are refused', async () => {
  assert.equal(await verifySession('S7', await tableWith('S7', { revoked: true }), 10), null, 'revoked by sign out everywhere');
  assert.equal(await verifySession('S7', await tableWith('S7'), 1000), null, 'at the idle expiry');
  assert.equal(await verifySession('S7', await tableWith('S7', { idleExpiresAt: 9000 }), 5000), null, 'at the absolute expiry');
  assert.equal(await verifySession('S7', await tableWith('S7', { accountActive: false }), 10), null, 'a deprovisioned account');
});
```

```ts solution
async function verifySession(cookie: string | undefined, table: Table, now: number): Promise<Session | null> {
  if (!cookie || cookie.length > 64) return null;
  const s = table.get(await sha256hex(cookie));
  if (!s || s.revoked || now >= s.idleExpiresAt || now >= s.absoluteExpiresAt || !s.accountActive) return null;
  return s;
}
```

```ts wrong | Trusts the cookie's existence, like the proxy, so any typed value reads data
async function verifySession(cookie: string | undefined, table: Table, now: number): Promise<Session | null> {
  if (!cookie || cookie.length > 64) return null;
  const s = table.get(await sha256hex(cookie));
  return s ?? { userId: 'unknown', revoked: false, idleExpiresAt: now + 1, absoluteExpiresAt: now + 1, accountActive: true };
}
```

```ts wrong | Checks only one expiry, so an active user is never signed out after 30 days
async function verifySession(cookie: string | undefined, table: Table, now: number): Promise<Session | null> {
  if (!cookie || cookie.length > 64) return null;
  const s = table.get(await sha256hex(cookie));
  if (!s || s.revoked || now >= s.idleExpiresAt || !s.accountActive) return null;
  return s;
}
```

hint: The proxy's answer is a hint for page redirects. This function is the one that decides whether data is served.
hint: Libraries such as Auth.js and Better Auth keep one sliding lifetime; the absolute cap from ADR-002 is a check you add.
why: Next.js runs the proxy on every route and prefetch and advises reading only the cookie there, so a check that reads the session record must live next to the data, and run every time.

## code | route | Guard a Route Handler against cross-site posts
see: pitfalls

Next.js checks `Origin` against `Host` for Server Actions, not for your Route Handlers. Write `crossSite(req: Request, origin: string)`: it returns `null` when the request may change state, or a reason. `GET` and `HEAD` pass. Otherwise, when `Sec-Fetch-Site` is present only `same-origin` passes; when it is missing, `Origin` must equal `origin`; when both are missing, refuse.

```ts setup
const ORIGIN = 'https://reports.worksphere.example';
const req = (method: string, headers: Record<string, string>) => new Request(`${ORIGIN}/api/export`, { method, headers });
```

```ts starter
function crossSite(req: Request, origin: string): string | null {
  return null;
}
```

```ts tests
test('reads and same-origin posts pass', () => {
  assert.equal(crossSite(req('GET', { 'sec-fetch-site': 'cross-site' }), ORIGIN), null, 'a GET changes nothing');
  assert.equal(crossSite(req('POST', { 'sec-fetch-site': 'same-origin' }), ORIGIN), null);
  assert.equal(crossSite(req('POST', { origin: ORIGIN }), ORIGIN), null, 'an older browser that sends only Origin');
});
test('Eve’s page is refused', () => {
  assert.ok(crossSite(req('POST', { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }), ORIGIN));
  assert.ok(crossSite(req('POST', { origin: 'https://evil.example' }), ORIGIN), 'Origin of another site');
});
test('a sibling subdomain is same-site, not same-origin, and is refused', () => {
  assert.ok(crossSite(req('POST', { 'sec-fetch-site': 'same-site', origin: 'https://www.worksphere.example' }), ORIGIN));
});
test('no signal at all is refused', () => {
  assert.ok(crossSite(req('DELETE', {}), ORIGIN));
});
```

```ts solution
function crossSite(req: Request, origin: string): string | null {
  if (req.method === 'GET' || req.method === 'HEAD') return null;
  const site = req.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin' ? null : `Sec-Fetch-Site is ${site}`;
  const o = req.headers.get('origin');
  if (o === null) return 'no Sec-Fetch-Site and no Origin';
  return o === origin ? null : `Origin is ${o}`;
}
```

```ts wrong | Accepts same-site, so any WorkSphere subdomain can post to Reports
function crossSite(req: Request, origin: string): string | null {
  if (req.method === 'GET' || req.method === 'HEAD') return null;
  const site = req.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin' || site === 'same-site' ? null : `Sec-Fetch-Site is ${site}`;
  const o = req.headers.get('origin');
  if (o === null) return 'no Sec-Fetch-Site and no Origin';
  return o === origin ? null : `Origin is ${o}`;
}
```

```ts wrong | Lets a request with neither header through
function crossSite(req: Request, origin: string): string | null {
  if (req.method === 'GET' || req.method === 'HEAD') return null;
  const site = req.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin' ? null : `Sec-Fetch-Site is ${site}`;
  const o = req.headers.get('origin');
  if (o !== null && o !== origin) return `Origin is ${o}`;
  return null;
}
```

hint: `req.headers.get(name)` returns `null` when a header is missing.
hint: `same-site` covers `www.worksphere.example`, the marketing site that is not trusted with sessions.
why: The framework's protection covers the kind of endpoint it generates. A hand-written handler is a plain HTTP endpoint again, and gets Chapter 3's check or nothing.

## text | config | Configure the library to WorkSphere's rules
see: authjs

Write the JSON fragment for Reports' Auth.js configuration (only these two keys): a `session` object whose `strategy` lets "sign out everywhere" end a session on the next request, and a `provider` object for WorkSphere's OpenID Provider with `type`, `issuer` (`https://id.worksphere.example`) and `checks` covering PKCE, state and nonce.

```json starter
{
  "session": { "strategy": "jwt" },
  "provider": { "type": "oauth", "issuer": "https://id.worksphere.example" }
}
```

```ts tests
let cfg: { session?: { strategy?: string }; provider?: { type?: string; issuer?: string; checks?: string[] } } = {};
let parsed = true;
try { cfg = JSON.parse(answer); } catch { parsed = false; }
test('it is valid JSON', () => { assert.ok(parsed, 'the answer does not parse as JSON'); });
test('sessions can be ended on the server', () => { assert.equal(cfg.session?.strategy, 'database', 'an encrypted JWT session stays valid until it expires'); });
test('the provider is OpenID Connect at the pinned issuer', () => {
  assert.equal(cfg.provider?.type, 'oidc');
  assert.equal(cfg.provider?.issuer, 'https://id.worksphere.example', 'exactly, with no trailing slash');
});
test('the callback checks PKCE, state and nonce', () => {
  const c = new Set(cfg.provider?.checks ?? []);
  for (const k of ['pkce', 'state', 'nonce']) assert.ok(c.has(k), `checks lacks ${k}`);
  assert.ok(!c.has('none'), '"none" turns the checks off');
});
```

```json solution
{
  "session": { "strategy": "database" },
  "provider": { "type": "oidc", "issuer": "https://id.worksphere.example", "checks": ["pkce", "state", "nonce"] }
}
```

```json wrong | Keeps the default checks, which are PKCE only
{
  "session": { "strategy": "database" },
  "provider": { "type": "oidc", "issuer": "https://id.worksphere.example", "checks": ["pkce"] }
}
```

```json wrong | Keeps the JWT strategy, so revocation waits for expiry
{
  "session": { "strategy": "jwt" },
  "provider": { "type": "oidc", "issuer": "https://id.worksphere.example", "checks": ["pkce", "state", "nonce"] }
}
```

hint: With an adapter configured, Auth.js's strategy defaults to `database`; say it explicitly anyway.
hint: `@auth/core` types the checks as `"pkce" | "state" | "none"`, plus `"nonce"` for OIDC providers.
why: Library defaults are reasonable for a demo and silent about your ADRs. Writing the two lines down is what makes them reviewable.

## sort | where | Where does each piece of Reports' login live?
see: map

Sort each piece into the place Next.js gives it.

item: Redirect to the sign-in page when there is no session cookie || proxy.ts || Optimistic and cheap, and only a convenience for pages.
item: Look up the session row and check revocation and both expiries || Data access layer || The real check, called by everything that reads data.
item: Exchange the code with the PKCE verifier and validate the ID token || Route Handler || The callback lives at the registered redirect URI.
item: Revoke the session row and clear the cookie on logout || Server Action || A POST from the app's own page, covered by Next.js's Origin check.
item: Keep the provider's access and refresh tokens || Server-side storage || Never in the session callback's return value, which reaches the browser.
item: Decide whether Dana may export Acme's workspace || Data access layer || Authorization next to the data, after the session check.
why: Next.js gives each kind of code a different entry point. A check placed where it is convenient (the proxy, a layout) is skipped by requests that enter somewhere else.

## choice | revoke | Deprovisioning with a JWT session
see: flows

Acme removes Dana through SCIM at 14:02, and WorkSphere signs her out everywhere. Reports uses Auth.js with no adapter, so its session strategy is the default. When does a copy of Dana's Reports session cookie stop working?

option: When the encrypted JWT in it expires, up to the 30-day default, unless Reports checks a blocklist on every request || right || The cookie is the session and nothing on the server is consulted, which is the disadvantage Auth.js's own documentation lists for the JWT strategy.
option: On the next request, because sign-out deletes the cookie || wrong || Sign-out deletes the cookie in the browser that signs out. A copy elsewhere is unaffected.
option: Within 5 minutes, when Dana's access token expires || wrong || The Reports session does not depend on the API access token's lifetime.
option: Immediately, because the JWT is encrypted || wrong || Encryption hides the contents. It gives the server no way to end the session.
why: A self-contained session trades revocation for a saved lookup. WorkSphere's ADR-002 promises revocation on the next request, so Reports pays for the lookup.
