---
title: Test the edges, then find the bad host
minutes: 40
goal: Write boundary tests that catch broken verifiers, give every refusal its right status, scrub logs through an allowlist, and follow one failed login across four systems.
---
The review after Stage 11 asked for four things: tests for every refusal, status codes that mean one thing, keys that join the logs, and logs that cannot leak. You will build a piece of each.

## code | edges | Write tests that a sloppy verifier fails
see: tests

Write `probe(verify)`. It returns `true` when `verify(token, now)` behaves as WorkSphere's API must, and `false` otherwise. A token is accepted until 30 seconds after `exp`: at `exp + 29` it is accepted and at `exp + 31` it is not. Its `iss` must be `ISS`, its `aud` exactly `AUD` and its `typ` `at+jwt`, and `exp` must be present.

`verify` returns `true` for accepted. Signatures are checked elsewhere, so change only claims and `typ`. Give each refusal test **one** thing that is wrong, so that another check cannot hide the hole.

```ts setup
const ISS = 'https://id.worksphere.example';
const AUD = 'https://api.worksphere.example';
interface Token { typ?: string; iss?: string; aud?: string; exp?: number }
type Verify = (token: Token, now: number) => boolean;

const good = (t: Token, now: number, tolerance = 30) =>
  t.typ === 'at+jwt' && t.iss === ISS && t.aud === AUD && typeof t.exp === 'number' && now < t.exp + tolerance;
const BROKEN: Record<string, Verify> = {
  'no tolerance': (t, n) => good(t, n, 0),
  'five minutes of tolerance': (t, n) => good(t, n, 300),
  'never looks at exp': (t) => good({ ...t, exp: 1e12 }, 0),
  'accepts a token with no exp': (t, n) => good({ ...t, exp: t.exp ?? 1e12 }, n),
  'skips the issuer': (t, n) => good({ ...t, iss: ISS }, n),
  'skips the audience': (t, n) => good({ ...t, aud: AUD }, n),
  'accepts any audience that starts right': (t, n) => good({ ...t, aud: t.aud?.startsWith(AUD) ? AUD : t.aud }, n),
  'takes an ID token': (t, n) => good({ ...t, typ: 'at+jwt' }, n),
};
```

```ts starter
function probe(verify: Verify): boolean {
  const now = 1_000_000;
  const valid = { typ: 'at+jwt', iss: ISS, aud: AUD, exp: now + 300 };
  // Only the happy path and one token that expired an hour ago.
  return verify(valid, now) && !verify({ ...valid, exp: now - 3600 }, now);
}
```

```ts tests
test('the correct verifier passes', () => {
  assert.equal(probe((t, n) => good(t, n)), true, 'your probe rejects a verifier that follows the rules');
});
for (const [name, verify] of Object.entries(BROKEN)) {
  test(`it catches a verifier that ${name === 'no tolerance' || name === 'five minutes of tolerance' ? 'has ' + name : name}`, () => {
    assert.equal(probe(verify), false);
  });
}
```

```ts solution
function probe(verify: Verify): boolean {
  const now = 1_000_000;
  const valid = { typ: 'at+jwt', iss: ISS, aud: AUD, exp: now + 300 };
  const accepted = [valid, { ...valid, exp: now - 29 }];
  const refused: Token[] = [
    { ...valid, exp: now - 31 },
    { ...valid, exp: undefined },
    { ...valid, iss: 'https://id.staging.worksphere.example' },
    { ...valid, aud: 'https://search.worksphere.example' },
    { ...valid, aud: `${AUD}.evil.example` },
    { ...valid, typ: 'JWT' },
  ];
  return accepted.every((t) => verify(t, now)) && !refused.some((t) => verify(t, now));
}
```

```ts wrong | Tests only far from the boundary
function probe(verify: Verify): boolean {
  const now = 1_000_000;
  const valid = { typ: 'at+jwt', iss: ISS, aud: AUD, exp: now + 300 };
  const refused: Token[] = [{ ...valid, exp: now - 3600 }, { ...valid, exp: undefined }, { ...valid, iss: 'https://x.example' },
    { ...valid, aud: 'https://search.worksphere.example' }, { ...valid, aud: `${AUD}.evil.example` }, { ...valid, typ: 'JWT' }];
  return verify(valid, now) && !refused.some((t) => verify(t, now));
}
```

```ts wrong | Changes several claims in one token
function probe(verify: Verify): boolean {
  const now = 1_000_000;
  const valid = { typ: 'at+jwt', iss: ISS, aud: AUD, exp: now + 300 };
  const foreign: Token = { typ: 'JWT', iss: 'https://x.example', aud: `${AUD}.evil.example`, exp: now + 300 };
  return verify(valid, now) && verify({ ...valid, exp: now - 29 }, now) && !verify({ ...valid, exp: now - 31 }, now)
    && !verify(foreign, now) && !verify({ ...valid, exp: undefined }, now);
}
```

hint: Two tokens must be accepted: a fresh one and one that expired 29 seconds ago.
hint: For the audience, try another service and also a longer string that starts with the right one.
why: A change of the tolerance from 30 seconds to 5 minutes passes every test that only uses a token expired an hour ago. The boundary pair is what notices.

## code | status | Answer with the right status
see: status

Write `answer(o)` for the API. It returns the status and, where the chapter asks for one, the headers. The fields of `o` are checked in this order, the order of a request's life:

- no token: `401` with `WWW-Authenticate: Bearer realm="api"`, with no error code;
- a token that fails validation: `401`, and the header contains `error="invalid_token"`. The reason is never sent;
- a missing scope: `403` with `error="insufficient_scope"`. This check reads only the token, so it comes before any lookup;
- the decision cannot be made: `503` with `Retry-After`;
- the caller may not know that the object exists: `404`;
- the action is not allowed: `403`;
- the sign-in is too old for this action: `401` with `error="insufficient_user_authentication"`;
- otherwise `200`.

```ts setup
interface Outcome {
  token: 'none' | 'expired' | 'bad-signature' | 'ok';
  facts: 'ok' | 'unavailable';
  visible: boolean; scope: boolean; allowed: boolean; freshEnough: boolean;
}
interface Answer { status: number; headers?: Record<string, string> }
```

```ts starter
function answer(o: Outcome): Answer {
  if (o.token !== 'ok') return { status: 401, headers: { 'WWW-Authenticate': `Bearer error="${o.token}"` } };
  return { status: o.allowed ? 200 : 403 };
}
```

```ts tests
const ok: Outcome = { token: 'ok', facts: 'ok', visible: true, scope: true, allowed: true, freshEnough: true };
const run = (change: Partial<Outcome>) => answer({ ...ok, ...change });
const challenge = (a: Answer) => a.headers?.['WWW-Authenticate'] ?? '';
test('no credentials gets a bare challenge', () => {
  const a = run({ token: 'none' });
  assert.equal(a.status, 401);
  assert.equal(challenge(a), 'Bearer realm="api"');
});
test('every bad token looks the same from outside', () => {
  const a = run({ token: 'expired' });
  assert.equal(a.status, 401);
  assert.match(challenge(a), /error="invalid_token"/);
  assert.deepEqual(a, run({ token: 'bad-signature' }), 'the two answers differ, which tells a forger how close they are');
});
test('an outage is not a refusal', () => {
  const a = run({ facts: 'unavailable', allowed: false, visible: false });
  assert.equal(a.status, 503);
  assert.ok(a.headers?.['Retry-After'], 'say when to try again');
});
test('hidden, under-scoped and forbidden are three answers', () => {
  assert.equal(run({ visible: false, allowed: false }).status, 404);
  assert.equal(run({ visible: false, scope: false }).status, 403, 'the scope check reads only the token, so it runs first and says nothing about the object');
  const s = run({ scope: false });
  assert.equal(s.status, 403);
  assert.match(challenge(s), /error="insufficient_scope"/);
  assert.equal(run({ allowed: false }).status, 403);
});
test('an old sign-in asks for step-up, only after the other checks pass', () => {
  const a = run({ freshEnough: false });
  assert.equal(a.status, 401);
  assert.match(challenge(a), /error="insufficient_user_authentication"/);
  assert.equal(run({ freshEnough: false, allowed: false }).status, 403, 'signing in again would not help somebody who may not do this');
  assert.equal(run({}).status, 200);
});
```

```ts solution
function answer(o: Outcome): Answer {
  const challenge = (status: number, value: string): Answer => ({ status, headers: { 'WWW-Authenticate': value } });
  if (o.token === 'none') return challenge(401, 'Bearer realm="api"');
  if (o.token !== 'ok') return challenge(401, 'Bearer error="invalid_token"');
  if (!o.scope) return challenge(403, 'Bearer error="insufficient_scope"');
  if (o.facts === 'unavailable') return { status: 503, headers: { 'Retry-After': '5' } };
  if (!o.visible) return { status: 404 };
  if (!o.allowed) return { status: 403 };
  if (!o.freshEnough) return challenge(401, 'Bearer error="insufficient_user_authentication"');
  return { status: 200 };
}
```

```ts wrong | Treats a lookup that failed as a denial
function answer(o: Outcome): Answer {
  const challenge = (status: number, value: string): Answer => ({ status, headers: { 'WWW-Authenticate': value } });
  if (o.token === 'none') return challenge(401, 'Bearer realm="api"');
  if (o.token !== 'ok') return challenge(401, 'Bearer error="invalid_token"');
  if (!o.scope) return challenge(403, 'Bearer error="insufficient_scope"');
  if (o.facts === 'unavailable') return { status: 403 };
  if (!o.visible) return { status: 404 };
  if (!o.allowed) return { status: 403 };
  if (!o.freshEnough) return challenge(401, 'Bearer error="insufficient_user_authentication"');
  return { status: 200 };
}
```

hint: Write one `if` for each line of the list, in the list's order.
why: The status decides what the client does next: sign in, refresh once, give up, or retry later. One wrong status turns an outage into a wave of "permission denied" tickets.

## code | allowlist | Log only what you named
see: logging

Write `safe(event)`. Keys in `SAFE_FIELDS` pass, when their value is a number, a boolean or a string. Every other key stays with the value `'[dropped]'`, and so does a safe key that holds an object. In a string that passes, replace line breaks with a space, and then replace anything that looks like a WorkSphere refresh token (`wsrt_` and 20 or more letters, digits, `_` or `-`) with `[refresh_token]`.

```ts setup
const SAFE_FIELDS = ['evt', 'requestId', 'host', 'route', 'status', 'reason', 'sub', 'jti', 'familyId'];
```

```ts starter
function safe(event: Record<string, unknown>): Record<string, unknown> {
  const out = { ...event };
  delete out.password; // the fields we thought of
  delete out.authorization;
  return out;
}
```

```ts tests
const rt = 'wsrt_EXAMPLEaaaaaaaaaaaaaaaaaaaaaaaa';
test('a field that nobody named does not pass', () => {
  assert.deepEqual(safe({ route: '/token', body: `refresh_token=${rt}`, newHeader: 'x' }),
    { route: '/token', body: '[dropped]', newHeader: '[dropped]' });
});
test('join keys and numbers survive', () => {
  const e = { evt: 'authn_token_rejected', jti: 'at_9f2c', familyId: 'F-7Q', sub: 'u_7', status: 401 };
  assert.deepEqual(safe(e), e);
});
test('an object under a safe name is not walked into', () => {
  assert.deepEqual(safe({ reason: { headers: { authorization: rt } } }), { reason: '[dropped]' });
});
test('a token hiding in an allowed string is scrubbed', () => {
  assert.deepEqual(safe({ reason: `unexpected ${rt} and ${rt}` }), { reason: 'unexpected [refresh_token] and [refresh_token]' });
});
test('a value cannot forge a second log line', () => {
  const out = safe({ reason: 'bad\r\nevt=authn_login_success sub=u_7' });
  assert.ok(!/[\r\n]/.test(String(out.reason)), 'a line break got through');
});
```

```ts solution
function safe(event: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(event)) {
    if (!SAFE_FIELDS.includes(key)) out[key] = '[dropped]';
    else if (typeof value === 'number' || typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'string') out[key] = value.replace(/[\r\n]+/g, ' ').replace(/wsrt_[\w-]{20,}/g, '[refresh_token]');
    else out[key] = '[dropped]';
  }
  return out;
}
```

```ts wrong | Trusts every string under a safe name
function safe(event: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(event)) {
    out[key] = SAFE_FIELDS.includes(key) && typeof value !== 'object' ? value : '[dropped]';
  }
  return out;
}
```

hint: Build a new object. Copy nothing that you did not decide about.
why: A denylist fails on the field that nobody has thought of yet. An allowlist fails by losing a debug detail, which somebody notices and nobody has to report to a customer.

## code | skew | Find the host with the wrong clock
see: evidence

Dana's sign-ins fail about one time in three. Write `skewedHosts(rejections, issued)`. For each rejection with the reason `expired`, find its token in the issuer's records by `jti`. Tokens are accepted until 30 seconds after `exp`. If the gateway's time for that request is still **before `exp` plus those 30 seconds**, a host with a correct clock would have accepted the token, so the host that rejected it is suspect. Return each suspect host once.

```ts setup
interface Rejection { host: string; jti: string; reason: string; gatewayTime: number }
type Issued = Record<string, { exp: number }>;
```

```ts starter
function skewedHosts(rejections: Rejection[], issued: Issued): string[] {
  return rejections.map((r) => r.host);
}
```

```ts tests
const issued: Issued = { a: { exp: 1300 }, b: { exp: 1300 }, c: { exp: 900 }, d: { exp: 1300 }, e: { exp: 1000 }, f: { exp: 970 } };
const r = (host: string, jti: string, reason: string, gatewayTime = 1000): Rejection => ({ host, jti, reason, gatewayTime });
test('the host that calls a fresh token expired', () => {
  assert.deepEqual(skewedHosts([r('api-3', 'a', 'expired'), r('api-3', 'b', 'expired')], issued), ['api-3']);
  assert.deepEqual(skewedHosts([r('api-4', 'e', 'expired')], issued), ['api-4'], 'at exp the tolerance has 30 seconds left, so a correct clock accepts');
});
test('a token that really had expired is the client\'s problem', () => {
  assert.deepEqual(skewedHosts([r('api-1', 'c', 'expired')], issued), []);
  assert.deepEqual(skewedHosts([r('api-1', 'f', 'expired')], issued), [], 'the tolerance had run out by the gateway\'s clock');
});
test('other reasons say nothing about the clock', () => {
  assert.deepEqual(skewedHosts([r('api-2', 'd', 'audience'), r('api-3', 'a', 'expired')], issued), ['api-3']);
});
test('a token the issuer never issued is not evidence', () => {
  assert.deepEqual(skewedHosts([r('api-2', 'zzz', 'expired')], issued), []);
});
```

```ts solution
function skewedHosts(rejections: Rejection[], issued: Issued): string[] {
  const suspects = rejections.filter((r) => {
    const token = issued[r.jti];
    return r.reason === 'expired' && token !== undefined && r.gatewayTime < token.exp + 30;
  });
  return [...new Set(suspects.map((r) => r.host))];
}
```

```ts wrong | Blames every host that rejected anything as expired
function skewedHosts(rejections: Rejection[], issued: Issued): string[] {
  return [...new Set(rejections.filter((r) => r.reason === 'expired' && issued[r.jti]).map((r) => r.host))];
}
```

hint: The gateway's clock and the issuer's clock agree. The API host's clock is the one in question, so do not use its log time.
why: The `jti` joins the rejection to the issuance, and neither record holds a credential. Raising the tolerance would have hidden the symptom and let every expired token live longer on every host.
