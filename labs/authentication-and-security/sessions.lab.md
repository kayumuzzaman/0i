---
title: Issue a session that is hard to steal
minutes: 30
goal: Write the cookie, store only a hash of the identifier, replace the identifier at login, and refuse a redirect that leaves your site.
---
You are writing the login code for WorkSphere. Each task is one of the places where a login that works in a demo is unsafe in production. The checks attack your code the way the chapter describes.

## text | cookie | Write the Set-Cookie header
see: login

Write the full `Set-Cookie` line that WorkSphere sends after a correct password. The identifier is `EXAMPLE-r8Jv2nQ0x`. The cookie's name must make the browser itself refuse the cookie if it lacks `Secure`, carries a `Domain`, or has a path other than `/`. Page scripts must not be able to read it, and other sites must not be able to send it with a form post. The server decides when the session ends, so give the browser no lifetime.

```http starter
Set-Cookie: sid=EXAMPLE-r8Jv2nQ0x
```

```ts tests
const line = answer.trim();
const [pair, ...rest] = line.replace(/^set-cookie:\s*/i, '').split(';').map((s) => s.trim());
const attrs = new Map(rest.filter(Boolean).map((a) => { const [k, v = ''] = a.split('='); return [k.toLowerCase(), v] as [string, string]; }));
test('it is one Set-Cookie line that carries the identifier', () => {
  assert.match(line, /^Set-Cookie:/i);
  assert.ok(!line.includes('\n'), 'one line only');
  assert.equal(pair.split('=')[1], 'EXAMPLE-r8Jv2nQ0x');
});
test('the name starts with the prefix that locks the cookie to this host', () => {
  assert.match(pair, /^__Host-[\w-]+=/);
});
test('the browser will accept the prefix: Secure, Path=/ and no Domain', () => {
  assert.ok(attrs.has('secure'), 'Secure is missing');
  assert.equal(attrs.get('path'), '/', 'Path');
  assert.ok(!attrs.has('domain'), 'a __Host- cookie must not have a Domain');
});
test('page scripts cannot read it', () => { assert.ok(attrs.has('httponly'), 'HttpOnly is missing'); });
test('another site cannot send it with a form post', () => { assert.match(attrs.get('samesite') ?? '(not set)', /^(lax|strict)$/i); });
test('the browser is given no lifetime', () => { assert.ok(!attrs.has('max-age') && !attrs.has('expires'), 'leave out Max-Age and Expires'); });
```

```http solution
Set-Cookie: __Host-ws_sid=EXAMPLE-r8Jv2nQ0x; Path=/; Secure; HttpOnly; SameSite=Lax
```

```http wrong | Adds a Domain, so the browser drops the whole cookie
Set-Cookie: __Host-ws_sid=EXAMPLE-r8Jv2nQ0x; Path=/; Domain=worksphere.example; Secure; HttpOnly; SameSite=Lax
```

```http wrong | Leaves out HttpOnly, so one script injection steals the session
Set-Cookie: __Host-ws_sid=EXAMPLE-r8Jv2nQ0x; Path=/; Secure; SameSite=Lax
```

hint: The prefix is `__Host-`. A browser accepts such a cookie only with `Secure`, with `Path=/` and without `Domain`.
hint: `HttpOnly` hides the cookie from scripts. `SameSite` controls whether other sites' requests carry it.
why: Each attribute closes a different route to the same credential. The prefix is the only one the browser checks for you: a cookie planted by a sibling subdomain cannot carry that name.

## code | store-hash | Keep a table that is useless to a thief
see: store

Finish `createSession` and `findSession`. A new identifier is 32 random bytes from `crypto.getRandomValues`, written as base64url. The table stores only the SHA-256 of the identifier, in hex, as the key. `findSession` takes the identifier from the cookie and returns the record, or `null` for an unknown, revoked or expired one. A session is expired once `now` reaches `expiresAt`.

```ts setup
interface Session { userId: number; expiresAt: number; revoked: boolean }
type Table = Map<string, Session>;
function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
```

```ts starter
async function createSession(table: Table, userId: number, now: number, ttlMs: number): Promise<string> {
  const id = base64url(new Uint8Array(32)); // this is 32 zero bytes, not random ones
  table.set(id, { userId, expiresAt: now + ttlMs, revoked: false });
  return id;
}

async function findSession(table: Table, id: string, now: number): Promise<Session | null> {
  return table.get(id) ?? null;
}
```

```ts tests
test('identifiers are 256 bits and never repeat', async () => {
  const table: Table = new Map();
  const ids = new Set<string>();
  for (let i = 0; i < 200; i += 1) ids.add(await createSession(table, 42, 0, 1000));
  assert.equal(ids.size, 200, 'different identifiers out of 200 logins');
  assert.ok([...ids].every((id) => /^[\w-]{43}$/.test(id)), '32 bytes are 43 characters of base64url');
});
test('a stolen table contains no working identifier', async () => {
  const table: Table = new Map();
  const id = await createSession(table, 42, 0, 1000);
  assert.ok(!JSON.stringify([...table]).includes(id), 'the raw identifier is in the table');
  assert.deepEqual([...table.keys()], [await sha256hex(id)]);
  assert.equal(await findSession(table, [...table.keys()][0], 1), null, 'a value copied from the table must not log anyone in');
});
test('the right identifier finds its user', async () => {
  const table: Table = new Map();
  const id = await createSession(table, 42, 0, 1000);
  assert.equal((await findSession(table, id, 999))?.userId, 42);
  assert.equal(await findSession(table, 'not-a-session', 1), null);
});
test('expired and revoked sessions are refused', async () => {
  const table: Table = new Map();
  const id = await createSession(table, 42, 0, 1000);
  assert.equal(await findSession(table, id, 1000), null, 'at the moment it expires');
  const other = await createSession(table, 42, 0, 1000);
  table.get(await sha256hex(other))!.revoked = true;
  assert.equal(await findSession(table, other, 1), null, 'after it was revoked');
});
```

```ts solution
async function createSession(table: Table, userId: number, now: number, ttlMs: number): Promise<string> {
  const id = base64url(crypto.getRandomValues(new Uint8Array(32)));
  table.set(await sha256hex(id), { userId, expiresAt: now + ttlMs, revoked: false });
  return id;
}

async function findSession(table: Table, id: string, now: number): Promise<Session | null> {
  const session = table.get(await sha256hex(id));
  if (!session || session.revoked || now >= session.expiresAt) return null;
  return session;
}
```

```ts wrong | Stores the identifier itself, so a leaked backup is a list of logins
async function createSession(table: Table, userId: number, now: number, ttlMs: number): Promise<string> {
  const id = base64url(crypto.getRandomValues(new Uint8Array(32)));
  table.set(id, { userId, expiresAt: now + ttlMs, revoked: false });
  return id;
}
async function findSession(table: Table, id: string, now: number): Promise<Session | null> {
  const session = table.get(id);
  if (!session || session.revoked || now >= session.expiresAt) return null;
  return session;
}
```

```ts wrong | Never looks at the revoked flag, so logging out does nothing
async function createSession(table: Table, userId: number, now: number, ttlMs: number): Promise<string> {
  const id = base64url(crypto.getRandomValues(new Uint8Array(32)));
  table.set(await sha256hex(id), { userId, expiresAt: now + ttlMs, revoked: false });
  return id;
}
async function findSession(table: Table, id: string, now: number): Promise<Session | null> {
  const session = table.get(await sha256hex(id));
  return session && now < session.expiresAt ? session : null;
}
```

hint: `crypto.getRandomValues(new Uint8Array(32))` fills the array and returns it.
hint: Hash the identifier in both functions. The table never sees the raw value, and the browser never sees the hash.
why: A fast hash is enough here because a 256-bit random value has no list of likely guesses. It would be the wrong choice for a password, which does.

## code | rotate | Close the session fixation hole
see: fixation

An attacker opened the site, got a session of their own and planted its identifier in Dana's browser. If login keeps the identifier, the attacker is now logged in as Dana. Fix `login`: end the old session, then give the browser a new identifier. Keep the `returnTo` value the visitor had before logging in.

```ts setup
interface Visit { userId: number | null; returnTo: string }
class Sessions {
  private rows = new Map<string, Visit>();
  private n = 0;
  create(visit: Visit): string { this.n += 1; const id = `sid-${this.n}`; this.rows.set(id, { ...visit }); return id; }
  get(id: string): Visit | undefined { return this.rows.get(id); }
  update(id: string, change: Partial<Visit>) { const row = this.rows.get(id); if (row) Object.assign(row, change); }
  destroy(id: string) { this.rows.delete(id); }
}
```

```ts starter
// Returns the identifier to put in the browser's cookie.
function login(sessions: Sessions, currentId: string, userId: number): string {
  sessions.update(currentId, { userId });
  return currentId;
}
```

```ts tests
test('the browser gets a new identifier that belongs to Dana', () => {
  const s = new Sessions();
  const planted = s.create({ userId: null, returnTo: '/' });
  const fresh = login(s, planted, 42);
  assert.notEqual(fresh, planted, 'the identifier after login');
  assert.equal(s.get(fresh)?.userId, 42);
});
test('the planted identifier no longer works for anyone', () => {
  const s = new Sessions();
  const planted = s.create({ userId: null, returnTo: '/' });
  login(s, planted, 42);
  assert.equal(s.get(planted), undefined, 'the session the attacker still holds');
});
test('the page the visitor wanted survives the change', () => {
  const s = new Sessions();
  const before = s.create({ userId: null, returnTo: '/projects/p_19' });
  assert.equal(s.get(login(s, before, 42))?.returnTo, '/projects/p_19');
});
test('login also works when the old session has already gone', () => {
  const s = new Sessions();
  assert.equal(s.get(login(s, 'sid-unknown', 42))?.userId, 42);
});
```

```ts solution
// Returns the identifier to put in the browser's cookie.
function login(sessions: Sessions, currentId: string, userId: number): string {
  const before = sessions.get(currentId);
  sessions.destroy(currentId);
  return sessions.create({ userId, returnTo: before?.returnTo ?? '/' });
}
```

```ts wrong | Issues a new identifier but leaves the old session logged in
function login(sessions: Sessions, currentId: string, userId: number): string {
  sessions.update(currentId, { userId });
  return sessions.create({ userId, returnTo: sessions.get(currentId)?.returnTo ?? '/' });
}
```

hint: Read what you need from the old session before you destroy it.
hint: The old session may be missing, so `returnTo` needs a default.
why: Fixation works because the attacker knows the identifier before the login gives it value. Changing it at the moment of login makes that knowledge worthless. The same rule applies at every rise in privilege, such as a step-up check.

## code | return-to | Refuse to send people elsewhere
see: redirects

`returnTo` comes from the URL, so an attacker can write it. Finish `safeReturnTo`: return the path, query and fragment when the value stays on `https://app.worksphere.example`, and `/` for everything else. Let the URL parser decide where a value leads, because browsers accept more spellings than a string check will think of. Then look at what you are about to return: the browser will read that text again, on its own.

```ts setup
const ORIGIN = 'https://app.worksphere.example';
```

```ts starter
function safeReturnTo(value: string): string {
  if (value.startsWith('/')) return value;
  return '/';
}
```

```ts tests
test('ordinary paths are kept whole', () => {
  assert.equal(safeReturnTo('/projects/p_19'), '/projects/p_19');
  assert.equal(safeReturnTo('/search?q=a%20b#top'), '/search?q=a%20b#top');
});
test('other sites are refused, however they are written', () => {
  for (const bad of ['https://evil.example/', '//evil.example/login', '/\\evil.example', '\\\\evil.example', 'https://app.worksphere.example@evil.example/', 'https://app.worksphere.example.evil.example/']) {
    assert.equal(safeReturnTo(bad), '/', `returnTo=${bad}`);
  }
});
test('the returned text is itself safe to follow', () => {
  for (const bad of ['/.//evil.example', '/x/..//evil.example', 'https://app.worksphere.example//evil.example']) {
    const result = safeReturnTo(bad);
    assert.equal(new URL(result, ORIGIN).origin, ORIGIN, `returnTo=${bad} came back as ${result}, which a browser reads as`);
  }
});
test('script URLs and broken input are refused', () => {
  assert.equal(safeReturnTo('javascript:alert(1)'), '/');
  assert.equal(safeReturnTo('https://'), '/');
});
```

```ts solution
function safeReturnTo(value: string): string {
  let url: URL;
  try { url = new URL(value, ORIGIN); } catch { return '/'; }
  if (url.origin !== ORIGIN || url.pathname.startsWith('//')) return '/';
  return url.pathname + url.search + url.hash;
}
```

```ts wrong | Checks the origin but returns a path that starts with //, which leads elsewhere
function safeReturnTo(value: string): string {
  let url: URL;
  try { url = new URL(value, ORIGIN); } catch { return '/'; }
  if (url.origin !== ORIGIN) return '/';
  return url.pathname + url.search + url.hash;
}
```

```ts wrong | Blocks // but not the backslash that browsers read as a slash
function safeReturnTo(value: string): string {
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  return '/';
}
```

```ts wrong | Compares the start of the text, which a longer host name also matches
function safeReturnTo(value: string): string {
  const full = value.startsWith('/') && !/^\/[\\/]/.test(value) ? ORIGIN + value : value;
  return full.startsWith(ORIGIN) ? full.slice(ORIGIN.length) || '/' : '/';
}
```

hint: `new URL(value, ORIGIN)` resolves a relative value the way a browser would, and throws when it cannot.
hint: Compare `url.origin` with `ORIGIN`, then build the answer from `pathname`, `search` and `hash`.
hint: `/.//evil.example` has the right origin, and its `pathname` is `//evil.example`. What does a browser do with that?
why: The browser is the one that will follow the redirect, so the check has to read the value as the browser does. A comparison on the parsed origin does that; a comparison on the text does not.
