---
title: Use the reference to repair three broken things
minutes: 35
goal: Repair a token request, turn the status and error tables into client behavior, and fix a new service's validation plan until the planted attacks fail.
---
A new teammate built three things from memory: the export worker's token request, the client's error handling and the validation plan for a new reports service. The reference has every answer. All tokens and secrets here are fictional.

## text | request | Repair the worker's token request
see: flows
The export worker (`ws-export-worker`) acts for no user. It needs one access token with the scope `exports:run`, and it proves who it is with the signed assertion it already builds. Fix the request. Keep the body as `name=value` pairs joined by `&`, and send nothing that this grant does not use. You may leave the URN and `exports:run` unencoded.

```http starter
POST /token?client_secret=EXAMPLE-s3cret HTTP/1.1
Host: id.worksphere.example
Content-Type: application/json
Authorization: Bearer EXAMPLE-token-copied-from-dana

grant_type=authorization_code
&client_id=ws-export-worker
&redirect_uri=https://app.worksphere.example/callback
&scope=exports:run offline_access
&state=EXAMPLE-state
&nonce=EXAMPLE-nonce
&client_assertion_type=jwt
&client_assertion=EXAMPLE.signed.assertion
```

```ts tests
const [head = '', ...rest] = answer.replace(/\r/g, '').trim().split(/\n[ \t]*\n/);
const [requestLine = '', ...headerLines] = head.split('\n').map((l) => l.trim());
const headers = new Map(headerLines.map((l) => {
  const at = l.indexOf(':');
  return [l.slice(0, at).trim().toLowerCase(), l.slice(at + 1).trim()] as const;
}));
const body = rest.join('').split('\n').map((l) => l.trim()).join('');
const pairs = body.split('&').filter(Boolean).map((p) => {
  const at = p.indexOf('=');
  const decode = (v: string) => decodeURIComponent(v.replace(/\+/g, ' '));
  return [decode(p.slice(0, at)), decode(p.slice(at + 1))] as const;
});
const params = new Map(pairs);
test('nothing secret travels in the URL', () => {
  assert.equal(requestLine, 'POST /token HTTP/1.1', 'URLs end up in access logs: the request line carries no query');
  assert.ok(!/client_secret|s3cret/.test(answer), 'this client authenticates with a key, not a shared secret');
});
test('the message is addressed and encoded as a token request', () => {
  assert.equal(headers.get('host'), 'id.worksphere.example');
  assert.match(headers.get('content-type') ?? '', /^application\/x-www-form-urlencoded/i, 'the token endpoint takes a form body');
});
test('the worker borrows nobody else’s identity', () => {
  assert.ok(!headers.has('authorization'), 'a user’s token is not how the worker authenticates');
  const extra = [...headers.keys()].filter((h) => !['host', 'content-type', 'content-length', 'accept', 'user-agent'].includes(h));
  assert.deepEqual(extra, [], 'headers this request has no use for');
});
test('the grant is the one for a machine with no user', () => {
  assert.equal(params.get('grant_type'), 'client_credentials');
});
test('it asks for the one scope it needs', () => {
  assert.equal(params.get('scope'), 'exports:run', 'there is no refresh token to ask for here');
});
test('the assertion is labeled with the registered type', () => {
  assert.equal(params.get('client_assertion_type'), 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer');
  assert.equal(params.get('client_assertion'), 'EXAMPLE.signed.assertion');
});
test('no parameter from the browser flows is left over', () => {
  assert.equal(pairs.length, params.size, 'a parameter appears twice');
  const allowed = ['grant_type', 'scope', 'client_assertion_type', 'client_assertion', 'client_id', 'resource'];
  assert.deepEqual([...params.keys()].filter((k) => !allowed.includes(k)), [], 'these belong to flows with a browser or a user');
  assert.equal(params.get('client_id') ?? 'ws-export-worker', 'ws-export-worker');
  assert.equal(params.get('resource') ?? 'https://api.worksphere.example', 'https://api.worksphere.example');
});
```

```http solution
POST /token HTTP/1.1
Host: id.worksphere.example
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials
&scope=exports%3Arun
&client_assertion_type=urn%3Aietf%3Aparams%3Aoauth%3Aclient-assertion-type%3Ajwt-bearer
&client_assertion=EXAMPLE.signed.assertion
```

```http wrong | changes the grant type and leaves the browser parameters in place
POST /token HTTP/1.1
Host: id.worksphere.example
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials
&client_id=ws-export-worker
&redirect_uri=https://app.worksphere.example/callback
&scope=exports:run
&state=EXAMPLE-state
&client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer
&client_assertion=EXAMPLE.signed.assertion
```

hint: Read the Client Credentials column of the matrix: `redirect_uri`, `state` and `nonce` say "none".
hint: The assertion type is a URN that names a JWT bearer assertion.
why: A secret in a query string is written to logs by proxies and servers, so the real fix also includes revoking it. The token that comes back names the worker, not a person, and there is no refresh token to steal.

## code | next-step | Turn the error table into client behavior
see: errors
The API refused a call. Write `nextStep(reply, tried)` and return one step. `parseChallenge` is given and accepts both the `Bearer` and `DPoP` schemes.

- 401 with `use_dpop_nonce`: `retry-with-nonce`, using the `DPoP-Nonce` value.
- 401 with `insufficient_user_authentication`: `step-up`, passing on `acr_values` as `acr` and `max_age` as the number `maxAge`, each only if present.
- 401 with `invalid_token` or with no error code: `refresh`, and `login` if you already refreshed.
- 403 with `insufficient_scope`: `request-scope` with the scope the API named.
- 429 or 503: `wait` for `retryAfter` seconds, 30 if absent.
- Anything else: `stop`.

Never loop: a nonce retry, a step-up or a scope request that was already tried ends in `stop`, and so does a nonce error without a nonce.

```ts setup
interface Reply { status: number; wwwAuthenticate?: string; dpopNonce?: string; retryAfter?: number }
interface Tried { refreshed: boolean; nonceRetried: boolean; steppedUp: boolean; scopeRequested: boolean }
type Step =
  | { do: 'refresh' } | { do: 'login' } | { do: 'stop' }
  | { do: 'retry-with-nonce'; nonce: string }
  | { do: 'step-up'; acr?: string; maxAge?: number }
  | { do: 'request-scope'; scope: string }
  | { do: 'wait'; seconds: number };
function parseChallenge(header = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of header.matchAll(/(\w+)=(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/g)) out[m[1]!] = m[2] ?? m[3]!;
  return out;
}
```

```ts starter
function nextStep(reply: Reply, tried: Tried): Step {
  if (reply.status === 401) return { do: 'refresh' };
  return { do: 'login' };
}
```

```ts tests
const fresh: Tried = { refreshed: false, nonceRetried: false, steppedUp: false, scopeRequested: false };
const all: Tried = { refreshed: true, nonceRetried: true, steppedUp: true, scopeRequested: true };
const c = (params: string, scheme = 'Bearer') => `${scheme} ${params}`;
test('an expired token is refreshed once, then the user logs in', () => {
  const reply = { status: 401, wwwAuthenticate: c('error="invalid_token"') };
  assert.deepEqual(nextStep(reply, fresh), { do: 'refresh' });
  assert.deepEqual(nextStep(reply, { ...fresh, refreshed: true }), { do: 'login' });
});
test('a challenge with no error code is handled the same way', () => {
  const reply = { status: 401, wwwAuthenticate: c('realm="api.worksphere.example"') };
  assert.deepEqual(nextStep(reply, fresh), { do: 'refresh' });
  assert.deepEqual(nextStep(reply, all), { do: 'login' });
});
test('the nonce is retried once, and only when the server sent one', () => {
  const reply = { status: 401, wwwAuthenticate: c('error="use_dpop_nonce"', 'DPoP'), dpopNonce: 'EXAMPLE-n1' };
  assert.deepEqual(nextStep(reply, fresh), { do: 'retry-with-nonce', nonce: 'EXAMPLE-n1' });
  assert.deepEqual(nextStep(reply, { ...fresh, nonceRetried: true }), { do: 'stop' }, 'no retry loop');
  assert.deepEqual(nextStep({ ...reply, dpopNonce: undefined }, fresh), { do: 'stop' });
});
test('step-up carries what the API asked for, and a refresh is not a step-up', () => {
  const reply = { status: 401, wwwAuthenticate: c('error="insufficient_user_authentication", max_age="900", acr_values="urn:worksphere:acr:mfa"') };
  assert.deepEqual(nextStep(reply, fresh), { do: 'step-up', acr: 'urn:worksphere:acr:mfa', maxAge: 900 });
  assert.deepEqual(nextStep(reply, { ...fresh, steppedUp: true }), { do: 'stop' }, 'no step-up loop');
});
test('max_age of zero is kept, and an absent value stays absent', () => {
  const zero = { status: 401, wwwAuthenticate: c('error="insufficient_user_authentication", max_age=0', 'DPoP') };
  const got = nextStep(zero, fresh);
  assert.ok(got.do === 'step-up' && got.maxAge === 0, 'max_age=0 asks for a login right now');
  assert.ok(got.do === 'step-up' && got.acr === undefined);
});
test('a missing scope is requested once, any other 403 is final', () => {
  const reply = { status: 403, wwwAuthenticate: c('error="insufficient_scope", scope="projects:write"') };
  assert.deepEqual(nextStep(reply, fresh), { do: 'request-scope', scope: 'projects:write' });
  assert.deepEqual(nextStep(reply, { ...fresh, scopeRequested: true }), { do: 'stop' }, 'no consent loop');
  assert.deepEqual(nextStep({ status: 403 }, fresh), { do: 'stop' });
});
test('words inside a description decide nothing', () => {
  const reply = { status: 401, wwwAuthenticate: c('error="invalid_token", error_description="not a use_dpop_nonce or insufficient_user_authentication case"'), dpopNonce: 'x' };
  assert.deepEqual(nextStep(reply, fresh), { do: 'refresh' });
});
test('overload means wait, and a hidden object means stop', () => {
  assert.deepEqual(nextStep({ status: 503, retryAfter: 5 }, fresh), { do: 'wait', seconds: 5 });
  assert.deepEqual(nextStep({ status: 429 }, fresh), { do: 'wait', seconds: 30 });
  assert.deepEqual(nextStep({ status: 404 }, fresh), { do: 'stop' });
});
```

```ts solution
function nextStep(reply: Reply, tried: Tried): Step {
  const p = parseChallenge(reply.wwwAuthenticate);
  if (reply.status === 429 || reply.status === 503) return { do: 'wait', seconds: reply.retryAfter ?? 30 };
  if (reply.status === 403 && p.error === 'insufficient_scope' && p.scope && !tried.scopeRequested) {
    return { do: 'request-scope', scope: p.scope };
  }
  if (reply.status !== 401) return { do: 'stop' };
  if (p.error === 'use_dpop_nonce') {
    return !tried.nonceRetried && reply.dpopNonce ? { do: 'retry-with-nonce', nonce: reply.dpopNonce } : { do: 'stop' };
  }
  if (p.error === 'insufficient_user_authentication') {
    if (tried.steppedUp) return { do: 'stop' };
    return {
      do: 'step-up',
      ...(p.acr_values !== undefined && { acr: p.acr_values }),
      ...(p.max_age !== undefined && { maxAge: Number(p.max_age) }),
    };
  }
  if (p.error === undefined || p.error === 'invalid_token') return tried.refreshed ? { do: 'login' } : { do: 'refresh' };
  return { do: 'stop' };
}
```

```ts wrong | decides from the status code alone
function nextStep(reply: Reply, tried: Tried): Step {
  if (reply.status === 401) return tried.refreshed ? { do: 'login' } : { do: 'refresh' };
  if (reply.status === 429 || reply.status === 503) return { do: 'wait', seconds: reply.retryAfter ?? 30 };
  return { do: 'stop' };
}
```

```ts wrong | searches the header for words and keeps no memory of what it tried
function nextStep(reply: Reply, tried: Tried): Step {
  const h = reply.wwwAuthenticate ?? '';
  const p = parseChallenge(h);
  if (h.includes('use_dpop_nonce') && reply.dpopNonce) return { do: 'retry-with-nonce', nonce: reply.dpopNonce };
  if (h.includes('insufficient_user_authentication')) return { do: 'step-up', acr: p.acr_values, maxAge: Number(p.max_age) };
  if (reply.status === 401) return { do: 'refresh' };
  if (p.scope) return { do: 'request-scope', scope: p.scope };
  if (reply.status === 429 || reply.status === 503) return { do: 'wait', seconds: reply.retryAfter || 30 };
  return { do: 'stop' };
}
```

hint: Parse first, then branch on the status and on `p.error`. Do not search the raw header.
why: The status picks the family of reaction and the error code picks the reaction. A client that only reads 401 refreshes forever against a step-up challenge, and each attempt lands on your identity provider.

## text | plan | Fix the validation plan before the service ships
see: claims
A new reports service, `https://reports.worksphere.example`, serves reports that belong to workspaces. Its plan has planted flaws. Fix the JSON. The tests run forged and honest requests against what you write.

- `typ` and `algorithms`: what the verifier accepts.
- `keysFrom`: `"issuer-jwks"` or `"token-header"`.
- `issuer` and `issuerMatch`: `"exact"` or `"prefix"`.
- `userFrom`: `"token-sub"` or `"x-user-id-header"`.
- `objectCheck`: `"membership"` or `"none"`, applied after the scope check.
- `otherTenantStatus`: the answer for a report in a workspace the user does not belong to.

```json starter
{
  "typ": ["at+jwt", "JWT"],
  "algorithms": ["ES256", "HS256"],
  "keysFrom": "token-header",
  "issuer": "https://id.worksphere.example",
  "issuerMatch": "prefix",
  "audience": ["https://reports.worksphere.example", "ws-web"],
  "leewaySeconds": 600,
  "userFrom": "x-user-id-header",
  "requiredScope": "reports:read",
  "objectCheck": "none",
  "otherTenantStatus": 403
}
```

```ts tests
const plan = JSON.parse(answer);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [v]);
const good = { typ: 'at+jwt', alg: 'ES256', key: 'issuer', iss: 'https://id.worksphere.example', aud: 'https://reports.worksphere.example',
  sub: 'u_42', scope: 'reports:read', expiredFor: 0 };
// A small verifier that does exactly what the plan says.
function call(change: Partial<typeof good> = {}, request: { header?: string; workspace?: string } = {}): number {
  const t = { ...good, ...change };
  const signed = t.alg !== 'none' && (t.key === 'issuer' || plan.keysFrom === 'token-header');
  const issuer = plan.issuerMatch === 'exact' ? t.iss === plan.issuer : t.iss.startsWith(plan.issuer);
  if (!list(plan.typ).includes(t.typ) || !list(plan.algorithms).includes(t.alg) || !signed || !issuer
    || !list(plan.audience).includes(t.aud) || !(t.expiredFor <= plan.leewaySeconds)) return 401;
  if (plan.requiredScope && !t.scope.split(' ').includes(plan.requiredScope)) return 403;
  const user = plan.userFrom === 'token-sub' ? t.sub : request.header ?? t.sub;
  const member: Record<string, string> = { u_42: 'w_acme', u_88: 'w_studio' };
  if (plan.objectCheck === 'membership' && member[user] !== (request.workspace ?? 'w_acme')) return plan.otherTenantStatus;
  return 200;
}
test('the plan uses only the listed choices', () => {
  assert.ok(['issuer-jwks', 'token-header'].includes(plan.keysFrom), 'keysFrom');
  assert.ok(['exact', 'prefix'].includes(plan.issuerMatch), 'issuerMatch');
  assert.ok(['token-sub', 'x-user-id-header'].includes(plan.userFrom), 'userFrom');
  assert.ok(['membership', 'none'].includes(plan.objectCheck), 'objectCheck');
  assert.equal(typeof plan.leewaySeconds, 'number');
});
test('Dana reads her own report, even with a clock 20 seconds off', () => {
  assert.equal(call(), 200);
  assert.equal(call({ expiredFor: 20 }), 200);
});
test('an ID token is not an access token', () => {
  assert.equal(call({ typ: 'JWT' }), 401, 'typ');
  assert.equal(call({ typ: 'dpop+jwt' }), 401, 'typ: a proof is not an access token either');
  assert.equal(call({ aud: 'ws-web' }), 401, 'audience: a token for the web app is not for this service');
  assert.equal(call({ aud: 'https://api.worksphere.example' }), 401, 'audience: another service’s token');
});
test('the token cannot choose how it is verified', () => {
  assert.equal(call({ alg: 'HS256' }), 401, 'the public key used as an HMAC secret');
  assert.equal(call({ alg: 'HS512' }), 401);
  assert.equal(call({ alg: 'none' }), 401);
  assert.equal(call({ key: 'attacker' }), 401, 'a token that brings its own key');
});
test('a look-alike issuer is a stranger', () => {
  assert.equal(call({ iss: 'https://id.worksphere.example.attacker.example' }), 401);
});
test('an expired token stays expired', () => {
  assert.equal(call({ expiredFor: 31 }), 401, 'WorkSphere’s leeway is 30 seconds');
});
test('a header cannot turn one user into another', () => {
  assert.equal(call({ sub: 'u_88' }, { header: 'u_42' }), 404, 'Omar sent X-User-Id: u_42');
});
test('scope is needed and is not enough', () => {
  assert.equal(call({ scope: 'projects:read' }), 403);
  assert.equal(call({}, { workspace: 'w_studio' }), 404, 'another tenant’s report must look absent');
});
```

```json solution
{
  "typ": "at+jwt",
  "algorithms": ["ES256"],
  "keysFrom": "issuer-jwks",
  "issuer": "https://id.worksphere.example",
  "issuerMatch": "exact",
  "audience": "https://reports.worksphere.example",
  "leewaySeconds": 30,
  "userFrom": "token-sub",
  "requiredScope": "reports:read",
  "objectCheck": "membership",
  "otherTenantStatus": 404
}
```

```json wrong | fixes the token checks and trusts the scope for the object
{
  "typ": "at+jwt",
  "algorithms": ["ES256"],
  "keysFrom": "issuer-jwks",
  "issuer": "https://id.worksphere.example",
  "issuerMatch": "exact",
  "audience": "https://reports.worksphere.example",
  "leewaySeconds": 30,
  "userFrom": "token-sub",
  "requiredScope": "reports:read",
  "objectCheck": "none",
  "otherTenantStatus": 404
}
```

```json wrong | keeps the identity header from the gateway
{
  "typ": "at+jwt",
  "algorithms": ["ES256"],
  "keysFrom": "issuer-jwks",
  "issuer": "https://id.worksphere.example",
  "issuerMatch": "exact",
  "audience": "https://reports.worksphere.example",
  "leewaySeconds": 30,
  "userFrom": "x-user-id-header",
  "requiredScope": "reports:read",
  "objectCheck": "membership",
  "otherTenantStatus": 404
}
```

hint: Go down the "Checked by: API" rows one at a time and ask what the plan accepts that the row forbids.
hint: The user's identity comes from a verified claim, never from a header the caller can write.
why: Every flaw here passes an honest test. Only requests built to be wrong tell a plan that checks from one that only reads.
