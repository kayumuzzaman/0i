---
title: Write the tests that hold the line
minutes: 45
goal: Probe an authorization server for the catalog's failures, redact credentials at the logging layer, and repair a configuration against the checklist.
---
A correct protocol, implemented with one check missing, looks exactly like a correct one until somebody sends the request that nobody sends. You will send those requests on purpose, against toy servers that live in this page. Then you will close the leak that started Stage 11.

## code | probe | Catch every planted flaw
see: checklist

Write `audit(server)`. It tries requests that a correct server must refuse and returns the names of the failures that are open, each name once, in any order:

- `redirect-match`: accepts a redirect URI that is not exactly the registered one.
- `pkce-not-required`: issues a code for a request with no `code_challenge`.
- `pkce-downgrade`: accepts a `code_verifier` for a code that was issued with no challenge.
- `verifier-not-checked`: redeems a code that has a challenge with a wrong verifier, or with none.
- `code-reuse`: redeems the same code twice.
- `refresh-reuse`: accepts a refresh token a second time, or leaves its successor alive after that second attempt.

A correct server gives an empty list. A failed exchange may burn the code, so take a new one for each probe. The only registered client is `ws-web`, with the redirect URI in `CALLBACK`.

```ts setup
const CALLBACK = 'https://app.worksphere.example/auth/callback';
const s256 = (verifier: string) => `s256(${verifier})`; // stands in for SHA-256 and base64url
type Err = { error: string };
interface AuthRequest { clientId: string; redirectUri: string; challenge?: string }
interface TokenRequest { clientId: string; code: string; redirectUri: string; verifier?: string }
interface Tokens { access: string; refresh: string }

type Flaw = 'none' | 'prefix' | 'origin-only' | 'any-case' | 'ignores-query' | 'optional-pkce' | 'downgrade'
  | 'skips-missing-verifier' | 'any-verifier' | 'reusable-code' | 'reusable-refresh' | 'keeps-family';

class Server {
  private codes = new Map<string, AuthRequest>();
  private refreshTokens = new Map<string, { family: number; used: boolean }>();
  private dead = new Set<number>();
  private n = 0;
  constructor(private flaw: Flaw = 'none') {}

  authorize(req: AuthRequest): { code: string } | Err {
    const u = req.redirectUri;
    const ok = this.flaw === 'prefix' ? u.startsWith(CALLBACK)
      : this.flaw === 'origin-only' ? u.startsWith('https://app.worksphere.example/')
      : this.flaw === 'any-case' ? u.toLowerCase() === CALLBACK
      : this.flaw === 'ignores-query' ? u.split('?')[0] === CALLBACK
      : u === CALLBACK;
    if (req.clientId !== 'ws-web' || !ok) return { error: 'invalid_request' };
    if (!req.challenge && this.flaw !== 'optional-pkce' && this.flaw !== 'downgrade') return { error: 'invalid_request' };
    const code = `code-${(this.n += 1)}`;
    this.codes.set(code, { ...req });
    return { code };
  }

  token(req: TokenRequest): Tokens | Err {
    const grant = this.codes.get(req.code);
    if (!grant || req.clientId !== grant.clientId || req.redirectUri !== grant.redirectUri) return { error: 'invalid_grant' };
    if (this.flaw !== 'reusable-code') this.codes.delete(req.code);
    if (grant.challenge) {
      const skipped = !req.verifier && this.flaw === 'skips-missing-verifier';
      const wrong = !req.verifier || s256(req.verifier) !== grant.challenge;
      if (wrong && !skipped && this.flaw !== 'any-verifier') return { error: 'invalid_grant' };
    } else if (req.verifier && this.flaw !== 'downgrade') return { error: 'invalid_grant' };
    return this.issue((this.n += 1));
  }

  refresh(token: string): Tokens | Err {
    const rec = this.refreshTokens.get(token);
    if (!rec || this.dead.has(rec.family)) return { error: 'invalid_grant' };
    if (rec.used && this.flaw !== 'reusable-refresh') {
      if (this.flaw !== 'keeps-family') this.dead.add(rec.family);
      return { error: 'invalid_grant' };
    }
    rec.used = true;
    return this.issue(rec.family);
  }

  private issue(family: number): Tokens {
    const refresh = `rt-${(this.n += 1)}`;
    this.refreshTokens.set(refresh, { family, used: false });
    return { access: `at-${this.n}`, refresh };
  }
}
```

```ts starter
function audit(server: Server): string[] {
  const open = new Set<string>();
  // One probe so far. A server that only compares the start of the string gets past it.
  const other = server.authorize({ clientId: 'ws-web', redirectUri: 'https://evil.example/cb', challenge: s256('v1') });
  if ('code' in other) open.add('redirect-match');
  return [...open];
}
```

```ts tests
const run = (flaw: Flaw) => [...audit(new Server(flaw))].sort();
test('a correct server raises no finding', () => {
  assert.deepEqual(run('none'), [], 'a test that fails on a correct server gets switched off');
});
test('a server that compares only the start of the redirect URI', () => {
  assert.deepEqual(run('prefix'), ['redirect-match']);
});
test('a server that accepts any path on the registered origin', () => {
  assert.deepEqual(run('origin-only'), ['redirect-match']);
});
test('a server that ignores case, and one that ignores the query', () => {
  assert.deepEqual(run('any-case'), ['redirect-match'], 'change the case of one letter');
  assert.deepEqual(run('ignores-query'), ['redirect-match'], 'add a query string');
});
test('a server that supports PKCE without requiring it', () => {
  assert.deepEqual(run('optional-pkce'), ['pkce-not-required']);
});
test('a server with the downgrade hole', () => {
  assert.deepEqual(run('downgrade'), ['pkce-downgrade', 'pkce-not-required']);
});
test('a server that checks the verifier only when one is sent', () => {
  assert.deepEqual(run('skips-missing-verifier'), ['verifier-not-checked'], 'leave the verifier out');
});
test('a server that never compares the verifier', () => {
  assert.deepEqual(run('any-verifier'), ['verifier-not-checked']);
});
test('a server whose codes work twice', () => {
  assert.deepEqual(run('reusable-code'), ['code-reuse']);
});
test('a server that accepts a used refresh token', () => {
  assert.deepEqual(run('reusable-refresh'), ['refresh-reuse']);
});
test('a server that refuses the used token and leaves the family alive', () => {
  assert.deepEqual(run('keeps-family'), ['refresh-reuse'], 'after the refused attempt, try the successor');
});
```

```ts solution
function audit(server: Server): string[] {
  const open = new Set<string>();
  const clientId = 'ws-web';
  const redirectUri = CALLBACK;
  const start = (uri: string, challenge?: string) => server.authorize({ clientId, redirectUri: uri, challenge });
  const redeem = (code: string, verifier?: string) => server.token({ clientId, code, redirectUri, verifier });
  const newCode = () => (start(CALLBACK, s256('v1')) as { code: string }).code;

  for (const uri of [`${CALLBACK}/`, `${CALLBACK}?x=1`, `${CALLBACK}/more`, CALLBACK.replace('/auth', '/AUTH'),
    'https://app.worksphere.example/other']) {
    if ('code' in start(uri, s256('v1'))) open.add('redirect-match');
  }

  const bare = start(CALLBACK);
  if ('code' in bare) {
    open.add('pkce-not-required');
    if ('access' in redeem(bare.code, 'v1')) open.add('pkce-downgrade');
  }

  for (const verifier of ['wrong', undefined]) {
    if ('access' in redeem(newCode(), verifier)) open.add('verifier-not-checked');
  }

  const code = newCode();
  const first = redeem(code, 'v1') as Tokens;
  if ('access' in redeem(code, 'v1')) open.add('code-reuse');

  const fresh = redeem(newCode(), 'v1') as Tokens;
  const second = server.refresh(fresh.refresh) as Tokens;
  if ('access' in server.refresh(fresh.refresh)) open.add('refresh-reuse');
  else if ('access' in server.refresh(second.refresh)) open.add('refresh-reuse');
  return [...open];
}
```

```ts wrong | Tries a wrong verifier and never leaves it out
function audit(server: Server): string[] {
  const open = new Set<string>();
  const clientId = 'ws-web';
  const start = (uri: string, challenge?: string) => server.authorize({ clientId, redirectUri: uri, challenge });
  const redeem = (code: string, verifier?: string) => server.token({ clientId, code, redirectUri: CALLBACK, verifier });
  const newCode = () => (start(CALLBACK, s256('v1')) as { code: string }).code;
  for (const uri of [`${CALLBACK}/`, `${CALLBACK}?x=1`, CALLBACK.replace('/auth', '/AUTH'), 'https://app.worksphere.example/other']) {
    if ('code' in start(uri, s256('v1'))) open.add('redirect-match');
  }
  const bare = start(CALLBACK);
  if ('code' in bare) { open.add('pkce-not-required'); if ('access' in redeem(bare.code, 'v1')) open.add('pkce-downgrade'); }
  if ('access' in redeem(newCode(), 'wrong')) open.add('verifier-not-checked');
  const code = newCode();
  const first = redeem(code, 'v1') as Tokens;
  if ('access' in redeem(code, 'v1')) open.add('code-reuse');
  const fresh = redeem(newCode(), 'v1') as Tokens;
  const second = server.refresh(fresh.refresh) as Tokens;
  if ('access' in server.refresh(fresh.refresh) || 'access' in server.refresh(second.refresh)) open.add('refresh-reuse');
  return [...open];
}
```

```ts wrong | Stops at the refused refresh token and never tries its successor
function audit(server: Server): string[] {
  const open = new Set<string>();
  const clientId = 'ws-web';
  const start = (uri: string, challenge?: string) => server.authorize({ clientId, redirectUri: uri, challenge });
  const redeem = (code: string, verifier?: string) => server.token({ clientId, code, redirectUri: CALLBACK, verifier });
  const newCode = () => (start(CALLBACK, s256('v1')) as { code: string }).code;
  for (const uri of [`${CALLBACK}/`, `${CALLBACK}?x=1`, CALLBACK.replace('/auth', '/AUTH'), 'https://app.worksphere.example/other']) {
    if ('code' in start(uri, s256('v1'))) open.add('redirect-match');
  }
  const bare = start(CALLBACK);
  if ('code' in bare) { open.add('pkce-not-required'); if ('access' in redeem(bare.code, 'v1')) open.add('pkce-downgrade'); }
  for (const v of ['wrong', undefined]) if ('access' in redeem(newCode(), v)) open.add('verifier-not-checked');
  const code = newCode();
  const first = redeem(code, 'v1') as Tokens;
  if ('access' in redeem(code, 'v1')) open.add('code-reuse');
  const fresh = redeem(newCode(), 'v1') as Tokens;
  server.refresh(fresh.refresh);
  if ('access' in server.refresh(fresh.refresh)) open.add('refresh-reuse');
  return [...open];
}
```

hint: Each probe is a request that should be refused. If it succeeds, add the name.
hint: Keep a valid challenge on the redirect probes. Without it the request is refused for another reason, and the redirect check is never reached.
hint: For the near misses, change one thing at a time: a trailing slash, a query, the case of a letter, a path.
why: These are the tests that the chapter wants in CI. Each one is a few lines, sends nothing destructive, and fails on the day somebody "simplifies" the comparison in the server.

## code | redact | Redact before anything is written
see: leakage

Write `redact(value)`. The logger calls it on every entry, so no call site has to remember. It returns a cleaned copy and leaves the input alone.

- In objects, at any depth, replace the whole value of these fields with `'[redacted]'`: authorization, cookie, set-cookie, code, refresh_token, access_token, id_token, client_secret, code_verifier, client_assertion, password. Ignore case, `-` and `_`, so `refreshToken` counts.
- In strings, replace the value in `name=value` for the same names (form bodies and URLs), the token after `Bearer ` or `DPoP `, and the token in a `/s/…` share path.
- A string that starts with `{` or `[` is JSON: clean what it holds and return it as JSON text. If it does not parse (a truncated log line), return `'[redacted]'` for all of it.

```ts setup
const SECRET_NAMES = ['authorization', 'cookie', 'set-cookie', 'code', 'refresh_token', 'access_token', 'id_token',
  'client_secret', 'code_verifier', 'client_assertion', 'password'];
```

```ts starter
function redact(value: unknown): unknown {
  // Stage 11: the diagnostics mode logged exactly what it was given.
  return value;
}
```

```ts tests
const text = (v: unknown) => JSON.stringify(redact(v));
const hidden = (v: unknown, what: string) => assert.ok(!text(v).includes('EXAMPLE'), `${what} is still readable: ${text(v)}`);
test('the line from the incident: a form-encoded token request', () => {
  const body = 'grant_type=refresh_token&refresh_token=EXAMPLE-rt&client_id=ws-mobile';
  hidden({ method: 'POST', url: 'https://id.worksphere.example/token', body }, 'the refresh token');
  assert.equal(redact(body), 'grant_type=refresh_token&refresh_token=[redacted]&client_id=ws-mobile', 'keep what helps to debug');
});
test('headers and fields, at any depth, in any spelling', () => {
  hidden({ req: { headers: { Authorization: 'Bearer EXAMPLE-at', Cookie: '__Host-ws_sid=EXAMPLE-sid' } } }, 'a header');
  hidden({ attempts: [{ refreshToken: 'EXAMPLE-rt' }, { client_secret: 'EXAMPLE-cs' }] }, 'a field inside a list');
});
test('codes in URLs, also behind another parameter', () => {
  hidden('GET /auth/callback?state=abc&code=EXAMPLE-code', 'the code');
  hidden({ url: '/login?next=/auth/callback?code=EXAMPLE-code' }, 'the nested code');
});
test('a token quoted in an error message, and a share link', () => {
  hidden({ error: 'upstream rejected Bearer EXAMPLE-token-123' }, 'the token after Bearer');
  hidden({ path: '/s/EXAMPLE-share/files' }, 'the share token');
});
test('a JSON body that was logged as a string', () => {
  hidden({ body: '{"access_token":"EXAMPLE-at","expires_in":300}' }, 'a token inside JSON text');
  assert.ok(String(redact('{"status":400,"refresh_token":"EXAMPLE-rt"}')).includes('400'), 'keep the rest of the body');
});
test('a truncated JSON line is dropped, not trusted', () => {
  hidden('{"status":200,"refresh_token":"EXAMPLE-r', 'half a token');
});
test('ordinary fields survive and the input is not changed', () => {
  const entry = { status: 401, user: 'u_7', headers: { authorization: 'Bearer EXAMPLE-at' } };
  const out = redact(entry) as { status: number; user: string };
  assert.equal(out.status, 401);
  assert.equal(out.user, 'u_7');
  assert.equal(entry.headers.authorization, 'Bearer EXAMPLE-at', 'the request itself still needs its header');
});
test('a list stays a list', () => {
  assert.deepEqual(redact(['a', { password: 'EXAMPLE-pw' }]), ['a', { password: '[redacted]' }]);
});
```

```ts solution
const plain = (name: string) => name.toLowerCase().replace(/[-_]/g, '');
const SECRET = new Set(SECRET_NAMES.map(plain));
const PAIR = new RegExp(`(?<![A-Za-z0-9])(${SECRET_NAMES.map((n) => n.replace(/[-_]/g, '[-_]?')).join('|')})=[^&#\\s"']*`, 'gi');

function redact(value: unknown): unknown {
  if (typeof value === 'string') {
    if (/^\s*[[{]/.test(value)) {
      try {
        return JSON.stringify(redact(JSON.parse(value)));
      } catch {
        return '[redacted]';
      }
    }
    return value
      .replace(PAIR, '$1=[redacted]')
      .replace(/\b(Bearer|DPoP) +[\w.~+/-]{8,}=*/gi, '$1 [redacted]')
      .replace(/\/s\/[^/?#\s"']+/g, '/s/[redacted]');
  }
  if (Array.isArray(value)) return value.map((v) => redact(v));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET.has(plain(k)) ? '[redacted]' : redact(v)]));
  }
  return value;
}
```

```ts wrong | Cleans the named fields and never looks inside strings
const plain = (name: string) => name.toLowerCase().replace(/[-_]/g, '');
const SECRET = new Set(SECRET_NAMES.map(plain));
function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((v) => redact(v));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET.has(plain(k)) ? '[redacted]' : redact(v)]));
  }
  return value;
}
```

```ts wrong | Logs a JSON line as it is when it cannot parse it
const plain = (name: string) => name.toLowerCase().replace(/[-_]/g, '');
const SECRET = new Set(SECRET_NAMES.map(plain));
const PAIR = new RegExp(`(?<![A-Za-z0-9])(${SECRET_NAMES.map((n) => n.replace(/[-_]/g, '[-_]?')).join('|')})=[^&#\\s"']*`, 'gi');
function redact(value: unknown): unknown {
  if (typeof value === 'string') {
    if (/^\s*[[{]/.test(value)) {
      try { return JSON.stringify(redact(JSON.parse(value))); } catch { /* not JSON after all */ }
    }
    return value.replace(PAIR, '$1=[redacted]').replace(/\b(Bearer|DPoP) +[\w.~+/-]{8,}=*/gi, '$1 [redacted]').replace(/\/s\/[^/?#\s"']+/g, '/s/[redacted]');
  }
  if (Array.isArray(value)) return value.map((v) => redact(v));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET.has(plain(k)) ? '[redacted]' : redact(v)]));
  }
  return value;
}
```

hint: Three cases: a string, an array, an object. Numbers and booleans pass through.
hint: Match only the secret names in `name=value`. A pattern that matches every name swallows `next=…?code=…` whole and never sees the code.
why: A list of names protects only the shapes it knows. A percent-encoded URL inside a parameter would still pass this one, which is why the chapter also shortens lifetimes and binds tokens to keys: redaction lowers the chance of a leak, and those lower its value.

## text | config | Repair the configuration before the review
see: checklist

This client registration would pass a demo. Change it until every row of the checklist holds, and keep the login working: the web app is a confidential client that uses `private_key_jwt`, the mobile app is a public client, and both use the code flow.

```json starter
{
  "web": {
    "redirectUris": ["https://app.worksphere.example/*"],
    "authMethod": "private_key_jwt",
    "grantTypes": ["authorization_code", "refresh_token", "password"],
    "pkce": { "required": false, "methods": ["plain", "S256"] },
    "scopes": ["openid", "*"],
    "callbackReferrerPolicy": "unsafe-url"
  },
  "mobile": {
    "redirectUris": ["https://app.worksphere.example/oauth/mobile-callback"],
    "authMethod": "client_secret_post",
    "clientSecret": "EXAMPLE-not-a-secret",
    "grantTypes": ["authorization_code", "implicit", "refresh_token"],
    "pkce": { "required": true, "methods": ["S256"] },
    "scopes": ["openid", "projects:read", "projects:write"],
    "refresh": { "rotation": false, "dpopBound": false }
  },
  "api": { "algorithms": "from-token-header", "audience": [], "requireType": null }
}
```

```ts tests
const c = JSON.parse(answer);
test('redirect URIs are exact HTTPS strings', () => {
  for (const uri of [...c.web.redirectUris, ...c.mobile.redirectUris]) assert.match(uri, /^https:\/\/[^*]+$/, `${uri} is not one exact string`);
  assert.ok(c.web.redirectUris.includes('https://app.worksphere.example/auth/callback'), 'the web login must still come back');
  assert.ok(c.mobile.redirectUris.includes('https://app.worksphere.example/oauth/mobile-callback'), 'the phone must still get its answer');
});
test('the code flow stays, and the retired grants go', () => {
  for (const app of [c.web, c.mobile]) {
    assert.ok(app.grantTypes.includes('authorization_code'));
    assert.ok(!app.grantTypes.includes('implicit') && !app.grantTypes.includes('password'), `remove implicit and password from ${app.grantTypes}`);
  }
});
test('PKCE is required, with S256 only', () => {
  for (const app of [c.web, c.mobile]) {
    assert.equal(app.pkce.required, true, 'supporting PKCE is not enforcing it');
    assert.deepEqual(app.pkce.methods, ['S256']);
  }
});
test('the public client holds no secret', () => {
  assert.equal(c.mobile.authMethod, 'none', 'anything shipped in the app can be extracted');
  assert.equal(c.mobile.clientSecret, undefined);
  assert.equal(c.web.authMethod, 'private_key_jwt', 'the confidential client still authenticates');
});
test('the mobile refresh token rotates or is bound to a key', () => {
  assert.ok(c.mobile.refresh.rotation === true || c.mobile.refresh.dpopBound === true);
});
test('no wildcard scope', () => {
  assert.ok(c.web.scopes.includes('openid'));
  assert.ok(![...c.web.scopes, ...c.mobile.scopes].some((s: string) => s.includes('*')), 'name each scope that the client needs');
});
test('the callback page does not send its URL to other sites', () => {
  assert.ok(['no-referrer', 'same-origin', 'origin', 'strict-origin', 'strict-origin-when-cross-origin'].includes(c.web.callbackReferrerPolicy));
});
test('the API decides how a token is verified', () => {
  assert.deepEqual(c.api.algorithms, ['ES256'], 'fixed in configuration, never read from the token');
  assert.deepEqual([c.api.audience].flat(), ['https://api.worksphere.example'], 'this API accepts its own audience and no other');
  assert.equal(c.api.requireType, 'at+jwt', 'an ID token must not pass as an access token');
});
```

```json solution
{
  "web": {
    "redirectUris": ["https://app.worksphere.example/auth/callback"],
    "authMethod": "private_key_jwt",
    "grantTypes": ["authorization_code", "refresh_token"],
    "pkce": { "required": true, "methods": ["S256"] },
    "scopes": ["openid", "projects:read", "projects:write"],
    "callbackReferrerPolicy": "no-referrer"
  },
  "mobile": {
    "redirectUris": ["https://app.worksphere.example/oauth/mobile-callback"],
    "authMethod": "none",
    "grantTypes": ["authorization_code", "refresh_token"],
    "pkce": { "required": true, "methods": ["S256"] },
    "scopes": ["openid", "projects:read", "projects:write"],
    "refresh": { "rotation": true, "dpopBound": true }
  },
  "api": { "algorithms": ["ES256"], "audience": "https://api.worksphere.example", "requireType": "at+jwt" }
}
```

```json wrong | Keeps the secret in the mobile app and only requires PKCE
{
  "web": {
    "redirectUris": ["https://app.worksphere.example/auth/callback"],
    "authMethod": "private_key_jwt",
    "grantTypes": ["authorization_code", "refresh_token"],
    "pkce": { "required": true, "methods": ["S256"] },
    "scopes": ["openid", "projects:read"],
    "callbackReferrerPolicy": "no-referrer"
  },
  "mobile": {
    "redirectUris": ["https://app.worksphere.example/oauth/mobile-callback"],
    "authMethod": "client_secret_post",
    "clientSecret": "EXAMPLE-not-a-secret",
    "grantTypes": ["authorization_code", "refresh_token"],
    "pkce": { "required": true, "methods": ["S256"] },
    "scopes": ["openid", "projects:read", "projects:write"],
    "refresh": { "rotation": true, "dpopBound": true }
  },
  "api": { "algorithms": ["ES256"], "audience": "https://api.worksphere.example", "requireType": "at+jwt" }
}
```

hint: Go down the checklist row by row and find the line of JSON that each row is about.
why: Nothing here needed new code. Every one of these was a setting that had been left at "works", and the only thing that keeps it repaired is a test that reads the configuration and fails.
