---
title: Build reset links that survive a mail scanner
minutes: 35
goal: Store link tokens as hashes, use each once, keep the link alive through a scanner and a weak password, and answer every address the same way.
---
WorkSphere's first reset link was a signed token that worked all day and was used up by a GET. You are replacing it. Each task is one of the places where an emailed link that works in a demo fails in production, and the checks attack your code the way the chapter does.

## code | tokens | Issue and use a token once
see: tokens

Finish `issue` and `consume`. A token is 32 random bytes from `crypto.getRandomValues`, written as base64url. The table stores the SHA-256 of the token in hex as the key, never the token. `issue` also cancels (marks used) every unused token of the same user and purpose, so only the newest link works. `consume(table, token, purpose, now)` returns the row and marks it used, or returns `null` when the token is unknown, already used, for another purpose, or expired (expired once `now` reaches `expiresAt`).

```ts setup
type Purpose = 'verify' | 'reset';
interface Row { userId: string; purpose: Purpose; expiresAt: number; used: boolean }
type Table = Map<string, Row>;
const TTL: Record<Purpose, number> = { verify: 24 * 3600_000, reset: 30 * 60_000 };
function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
```

```ts starter
async function issue(table: Table, userId: string, purpose: Purpose, now: number): Promise<string> {
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  table.set(token, { userId, purpose, expiresAt: now + TTL[purpose], used: false });
  return token;
}

async function consume(table: Table, token: string, purpose: Purpose, now: number): Promise<Row | null> {
  return table.get(token) ?? null;
}
```

```ts tests
test('a leaked table holds no working link', async () => {
  const t: Table = new Map();
  const token = await issue(t, 'u_42', 'reset', 0);
  assert.match(token, /^[\w-]{43}$/, '32 bytes are 43 characters of base64url');
  assert.deepEqual([...t.keys()], [await sha256hex(token)], 'the key must be the SHA-256 of the token');
  assert.equal(await consume(t, [...t.keys()][0], 'reset', 1), null, 'a value copied from the table must not work');
});
test('a token works once', async () => {
  const t: Table = new Map();
  const token = await issue(t, 'u_42', 'reset', 0);
  assert.equal((await consume(t, token, 'reset', 1))?.userId, 'u_42');
  assert.equal(await consume(t, token, 'reset', 2), null, 'the second use');
});
test('purpose and expiry are checked', async () => {
  const t: Table = new Map();
  const token = await issue(t, 'u_42', 'verify', 0);
  assert.equal(await consume(t, token, 'reset', 1), null, 'a verification token used as a reset token');
  const late = await issue(t, 'u_42', 'reset', 0);
  assert.equal(await consume(t, late, 'reset', TTL.reset), null, 'at the moment it expires');
});
test('a newer link cancels the older one of the same purpose only', async () => {
  const t: Table = new Map();
  const verify = await issue(t, 'u_42', 'verify', 0);
  const first = await issue(t, 'u_42', 'reset', 0);
  const second = await issue(t, 'u_42', 'reset', 1);
  assert.equal(await consume(t, first, 'reset', 2), null, 'the first reset link still works after a second was sent');
  assert.ok(await consume(t, second, 'reset', 2));
  assert.ok(await consume(t, verify, 'verify', 2), 'a reset request must not cancel the verification link');
});
```

```ts solution
async function issue(table: Table, userId: string, purpose: Purpose, now: number): Promise<string> {
  for (const row of table.values()) if (row.userId === userId && row.purpose === purpose) row.used = true;
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  table.set(await sha256hex(token), { userId, purpose, expiresAt: now + TTL[purpose], used: false });
  return token;
}

async function consume(table: Table, token: string, purpose: Purpose, now: number): Promise<Row | null> {
  const row = table.get(await sha256hex(token));
  if (!row || row.used || row.purpose !== purpose || now >= row.expiresAt) return null;
  row.used = true;
  return row;
}
```

```ts wrong | Never marks the token used, so a forwarded copy works as often as anyone likes
async function issue(table: Table, userId: string, purpose: Purpose, now: number): Promise<string> {
  for (const row of table.values()) if (row.userId === userId && row.purpose === purpose) row.used = true;
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  table.set(await sha256hex(token), { userId, purpose, expiresAt: now + TTL[purpose], used: false });
  return token;
}
async function consume(table: Table, token: string, purpose: Purpose, now: number): Promise<Row | null> {
  const row = table.get(await sha256hex(token));
  if (!row || row.used || row.purpose !== purpose || now >= row.expiresAt) return null;
  return row;
}
```

```ts wrong | Leaves older links alive, so a message found later in the mailbox still works
async function issue(table: Table, userId: string, purpose: Purpose, now: number): Promise<string> {
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  table.set(await sha256hex(token), { userId, purpose, expiresAt: now + TTL[purpose], used: false });
  return token;
}
async function consume(table: Table, token: string, purpose: Purpose, now: number): Promise<Row | null> {
  const row = table.get(await sha256hex(token));
  if (!row || row.used || row.purpose !== purpose || now >= row.expiresAt) return null;
  row.used = true;
  return row;
}
```

```ts wrong | Cancels every older link of the user, so asking for a reset kills the confirmation email
async function issue(table: Table, userId: string, purpose: Purpose, now: number): Promise<string> {
  for (const row of table.values()) if (row.userId === userId) row.used = true;
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  table.set(await sha256hex(token), { userId, purpose, expiresAt: now + TTL[purpose], used: false });
  return token;
}
async function consume(table: Table, token: string, purpose: Purpose, now: number): Promise<Row | null> {
  const row = table.get(await sha256hex(token));
  if (!row || row.used || row.purpose !== purpose || now >= row.expiresAt) return null;
  row.used = true;
  return row;
}
```

hint: Hash the token in both functions: the table never sees the raw value, and the email never sees the hash.
hint: Cancel only rows with the same user and the same purpose.
why: Single use is what a signed token cannot give you without a record, and once the record exists, a random reference stored as a hash is all the token needs to be.

## code | reset | Keep the link alive until the reset succeeds
see: reset

Finish `handleReset(method, token, password)`. A `GET` must only show the form: return `{ status: 200, page: 'form' }` when `peek` finds the token, and must never call `consume`. A `POST` checks the password with `policyProblem` first, and only then calls `consume`; on success it calls `setPassword`, then `revokeAllSessions`, then `notify`, and returns `{ status: 200, page: 'sign-in' }` (no automatic sign-in). An unknown or used token gives `{ status: 400, page: 'expired' }`; a refused password gives `{ status: 400, page: 'form' }`.

```ts setup
interface Result { status: number; page: 'form' | 'expired' | 'sign-in' }
interface Deps {
  peek(token: string): string | null;            // the user ID, without using the token
  consume(token: string): string | null;         // the user ID, and the token is now used
  policyProblem(password: string): string | null;
  setPassword(userId: string, password: string): void;
  revokeAllSessions(userId: string): void;
  notify(userId: string): void;
}
function fake() {
  const log: string[] = [];
  let used = false;
  const d: Deps = {
    peek: (t) => (t === 'T1' && !used ? 'u_42' : null),
    consume: (t) => { log.push('consume'); if (t !== 'T1' || used) return null; used = true; return 'u_42'; },
    policyProblem: (p) => (p.length < 15 ? 'too short' : null),
    setPassword: () => { log.push('setPassword'); },
    revokeAllSessions: () => { log.push('revoke'); },
    notify: () => { log.push('notify'); },
  };
  return { d, log };
}
```

```ts starter
function handleReset(d: Deps, method: 'GET' | 'POST', token: string, password = ''): Result {
  const userId = d.consume(token);
  if (!userId) return { status: 400, page: 'expired' };
  if (method === 'GET') return { status: 200, page: 'form' };
  d.setPassword(userId, password);
  return { status: 200, page: 'sign-in' };
}
```

```ts tests
test('a scanner opening the link changes nothing', () => {
  const { d, log } = fake();
  assert.deepEqual(handleReset(d, 'GET', 'T1'), { status: 200, page: 'form' });
  assert.deepEqual(handleReset(d, 'GET', 'T1'), { status: 200, page: 'form' }, 'a second GET');
  assert.ok(!log.includes('consume'), 'a GET used the token');
});
test('a refused password leaves the link usable', () => {
  const { d } = fake();
  assert.deepEqual(handleReset(d, 'POST', 'T1', 'short'), { status: 400, page: 'form' });
  assert.deepEqual(handleReset(d, 'POST', 'T1', 'EXAMPLE quiet heron at dusk'), { status: 200, page: 'sign-in' }, 'after a refused password');
});
test('a reset sets the password, ends every session and tells the owner, in that order', () => {
  const { d, log } = fake();
  handleReset(d, 'POST', 'T1', 'EXAMPLE quiet heron at dusk');
  assert.deepEqual(log, ['consume', 'setPassword', 'revoke', 'notify']);
});
test('a used or unknown token is refused', () => {
  const { d } = fake();
  handleReset(d, 'POST', 'T1', 'EXAMPLE quiet heron at dusk');
  assert.deepEqual(handleReset(d, 'POST', 'T1', 'EXAMPLE another long phrase'), { status: 400, page: 'expired' });
  assert.deepEqual(handleReset(d, 'GET', 'nope'), { status: 400, page: 'expired' });
});
```

```ts solution
function handleReset(d: Deps, method: 'GET' | 'POST', token: string, password = ''): Result {
  if (!d.peek(token)) return { status: 400, page: 'expired' };
  if (method === 'GET') return { status: 200, page: 'form' };
  if (d.policyProblem(password)) return { status: 400, page: 'form' };
  const userId = d.consume(token);
  if (!userId) return { status: 400, page: 'expired' };
  d.setPassword(userId, password);
  d.revokeAllSessions(userId);
  d.notify(userId);
  return { status: 200, page: 'sign-in' };
}
```

```ts wrong | Uses the token before checking the password, so a typo burns the link
function handleReset(d: Deps, method: 'GET' | 'POST', token: string, password = ''): Result {
  if (!d.peek(token)) return { status: 400, page: 'expired' };
  if (method === 'GET') return { status: 200, page: 'form' };
  const userId = d.consume(token);
  if (!userId) return { status: 400, page: 'expired' };
  if (d.policyProblem(password)) return { status: 400, page: 'form' };
  d.setPassword(userId, password);
  d.revokeAllSessions(userId);
  d.notify(userId);
  return { status: 200, page: 'sign-in' };
}
```

```ts wrong | Leaves the other sessions alive, so an attacker's stolen session survives the reset
function handleReset(d: Deps, method: 'GET' | 'POST', token: string, password = ''): Result {
  if (!d.peek(token)) return { status: 400, page: 'expired' };
  if (method === 'GET') return { status: 200, page: 'form' };
  if (d.policyProblem(password)) return { status: 400, page: 'form' };
  const userId = d.consume(token);
  if (!userId) return { status: 400, page: 'expired' };
  d.setPassword(userId, password);
  d.notify(userId);
  return { status: 200, page: 'sign-in' };
}
```

hint: `peek` answers "is this a live token?" without using it. Use it for the GET and before the password check.
hint: The order on success is consume, setPassword, revokeAllSessions, notify.
why: Mail gateways fetch links, people mistype passwords, and both used to cost the user a new email. The link proves the mailbox; it should only be spent on the request that changes the password.

## text | headers | Send the reset page without leaking the token
see: reset

The reset page's own URL holds the token. Write the response headers for that page (one header per line, no status line) so that the token is never sent to another site in a `Referer` header, and no shared cache or the back button can show the page again later.

```http starter
Content-Type: text/html; charset=utf-8
```

```ts tests
const lines = answer.trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const headers = new Map(lines.map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim().toLowerCase()] as [string, string]; }));
test('every line is a header', () => { assert.ok(lines.every((l) => /^[\w-]+:\s*\S/.test(l)), 'use Name: value, one per line'); });
test('no Referer leaves the page', () => { assert.equal(headers.get('referrer-policy'), 'no-referrer', 'Referrer-Policy'); });
test('the page is never stored', () => { assert.match(headers.get('cache-control') ?? '(none)', /\bno-store\b/, 'Cache-Control'); });
test('it is still an HTML page', () => { assert.match(headers.get('content-type') ?? '', /^text\/html/); });
```

```http solution
Content-Type: text/html; charset=utf-8
Cache-Control: no-store
Referrer-Policy: no-referrer
```

```http wrong | Uses the site-wide policy, which still sends the origin to other sites
Content-Type: text/html; charset=utf-8
Cache-Control: no-store
Referrer-Policy: strict-origin-when-cross-origin
```

```http wrong | Uses no-cache, which still lets the browser and caches store the page
Content-Type: text/html; charset=utf-8
Cache-Control: no-cache
Referrer-Policy: no-referrer
```

hint: The value OWASP names for reset pages is `no-referrer`.
hint: `no-cache` means "check before reuse". `no-store` means "do not keep it".
why: WorkSphere's default policy sends only the origin cross-site, which would be enough elsewhere. A page whose address is a credential gets the strict one.

## choice | enumeration | Answer the reset form
see: enumeration

Eve has a list of 10,000 email addresses from another site's breach and wants to know which of them have WorkSphere accounts. Which design of the reset form gives her nothing?

option: The same page for every address, the email queued so known and unknown addresses take the same time, and three sends an hour per address with the same page above the limit || right || Text, timing and the rate limit all look the same for real and unknown addresses, so none of them is an oracle.
option: "No account with that address" for unknown ones, so real customers are not confused || wrong || This is the oracle itself: it turns her list into confirmed WorkSphere users in one pass.
option: The same page for every address, with the email sent before the response returns || wrong || The text is the same, but a real send takes longer than no send, and response time is measurable from anywhere.
option: The same page for every address, and "too many requests" once an address has had three emails this hour || wrong || Only real accounts ever reach the limit, because unknown addresses are never sent anything, so the error reveals them.
why: An enumeration oracle is any difference between the two answers. A list of confirmed customers is what makes credential stuffing and targeted phishing cheap.

## choice | change | A stolen session tries to change the email
see: change

Eve replays Dana's stolen session cookie. The session is valid: Dana signed in with her password two days ago. Eve opens settings and asks to change the account's email to her own address. Which control stops the takeover before anything is sent to Eve?

option: Requiring a WorkSphere sign-in within the last 15 minutes for the change || right || The session is two days old, so the app asks for a fresh sign-in, which needs Dana's password and second factor. Nothing reaches Eve's mailbox.
option: Sending the confirmation link to the new address || wrong || The new address is Eve's. Confirmation there proves she can read her own mail.
option: Sending a notice to the old address || wrong || The notice helps Dana react, but it arrives after the request; on its own it stops nothing.
option: Revoking every session once the change is confirmed || wrong || That happens after Eve has confirmed, and it signs Dana out, not Eve.
why: Confirmation and notices check the mailboxes; only the recent sign-in checks the person. A stolen session has the first two for free.
