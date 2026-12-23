---
title: Run the code flow from both ends
minutes: 45
goal: Start a login with PKCE, write the token request, steal codes from flows that protect them badly, and build a token endpoint that survives theft, replay and downgrade.
---
You will stand at every point the authorization code passes: in the phone app that starts the flow, in the web app that redeems a code, in the malicious app that catches one, and at the identity provider that has to tell them apart. PKCE is real here, SHA-256 included.

## code | start | Start a login on the phone
see: pkce

Write two functions for `ws-mobile`.

- `challengeOf(verifier)` returns the S256 challenge: the SHA-256 of the verifier's ASCII text, in Base64URL.
- `startLogin()` creates a verifier from 32 random bytes in Base64URL, and a separate random `state` and `nonce` of at least 16 bytes each. It returns them with the authorization `url`, built from `CONFIG`.

The URL needs `response_type`, `client_id`, `redirect_uri`, `scope`, `state`, `nonce` and the two PKCE parameters.

```ts setup
const CONFIG = {
  endpoint: 'https://id.worksphere.example/authorize',
  clientId: 'ws-mobile',
  redirectUri: 'https://app.worksphere.example/oauth/mobile-callback',
  scope: 'openid offline_access projects:read projects:write',
};
interface Attempt { url: string; verifier: string; state: string; nonce: string }
function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const random = (size: number) => b64url(crypto.getRandomValues(new Uint8Array(size)));
```

```ts starter
async function challengeOf(verifier: string): Promise<string> {
  return verifier;
}

async function startLogin(): Promise<Attempt> {
  const verifier = random(32), state = random(16), nonce = random(16);
  const url = new URL(CONFIG.endpoint);
  url.searchParams.set('response_type', 'code');
  return { url: url.href, verifier, state, nonce };
}
```

```ts tests
test('the challenge matches the example in RFC 7636, Appendix B', async () => {
  assert.equal(await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});
test('the request says who asks, for what, and where the code should go', async () => {
  const { url, state, nonce } = await startLogin();
  assert.ok(url.startsWith(`${CONFIG.endpoint}?`), url);
  const q = Object.fromEntries(new URL(url).searchParams);
  assert.equal(q.response_type, 'code');
  assert.equal(q.client_id, 'ws-mobile');
  assert.equal(q.redirect_uri, CONFIG.redirectUri);
  assert.equal(q.scope, CONFIG.scope);
  assert.deepEqual([q.state, q.nonce], [state, nonce]);
});
test('the challenge in the URL belongs to the verifier in the app', async () => {
  const { url, verifier } = await startLogin();
  const q = new URL(url).searchParams;
  assert.match(verifier, /^[\w.~-]{43,128}$/, 'the verifier');
  assert.equal(q.get('code_challenge'), await challengeOf(verifier));
  assert.equal(q.get('code_challenge_method'), 'S256', 'left out, the server assumes plain');
  assert.ok(!url.includes(verifier), 'the verifier itself is in the URL');
});
test('every attempt has values of its own', async () => {
  const [a, b] = [await startLogin(), await startLogin()];
  const values = [a, b].flatMap((x) => [x.verifier, x.state, x.nonce]);
  assert.equal(new Set(values).size, 6, 'different values in two attempts');
  assert.ok(values.every((v) => v.length >= 22), '16 random bytes are 22 characters');
});
```

```ts solution
async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

async function startLogin(): Promise<Attempt> {
  const verifier = random(32), state = random(16), nonce = random(16);
  const url = new URL(CONFIG.endpoint);
  url.search = new URLSearchParams({
    response_type: 'code', client_id: CONFIG.clientId, redirect_uri: CONFIG.redirectUri, scope: CONFIG.scope,
    state, nonce, code_challenge: await challengeOf(verifier), code_challenge_method: 'S256',
  }).toString();
  return { url: url.href, verifier, state, nonce };
}
```

```ts wrong | Leaves out the method, so the server compares the hash with the verifier itself
async function challengeOf(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}
async function startLogin(): Promise<Attempt> {
  const verifier = random(32), state = random(16), nonce = random(16);
  const q = new URLSearchParams({ response_type: 'code', client_id: CONFIG.clientId, redirect_uri: CONFIG.redirectUri, scope: CONFIG.scope, state, nonce, code_challenge: await challengeOf(verifier) });
  return { url: `${CONFIG.endpoint}?${q}`, verifier, state, nonce };
}
```

```ts wrong | Makes one verifier when the app starts and uses it for every login
const saved = random(32);
async function challengeOf(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}
async function startLogin(): Promise<Attempt> {
  const state = random(16), nonce = random(16);
  const q = new URLSearchParams({ response_type: 'code', client_id: CONFIG.clientId, redirect_uri: CONFIG.redirectUri, scope: CONFIG.scope, state, nonce, code_challenge: await challengeOf(saved), code_challenge_method: 'S256' });
  return { url: `${CONFIG.endpoint}?${q}`, verifier: saved, state, nonce };
}
```

hint: `new TextEncoder().encode(verifier)` gives the ASCII bytes. Hash those, not the 32 random bytes the verifier was made from.
hint: `new URLSearchParams({ … })` does the percent-encoding for you.
why: Everything in that URL can be read by the browser, its history and the operating system. The verifier is the only value that is not in it, and that is the whole protection.

## text | redeem | Repair the web app's token request
see: web-flow

This draft puts credentials into a URL and leaves out the proof of which login the code belongs to. Rewrite it as the request that `ws-web` should send, with the parameters in the body.

The callback was `https://app.worksphere.example/auth/callback`. The pending transaction holds the state `EXAMPLE-st-web-1` and the verifier `EXAMPLE-verifier-web-k3Pq9Zr1Lm7Tx2Vb5Nc8Hd0Fj4Gs6Yw`. The client authenticates with `private_key_jwt`, and its signed assertion is `eyJhbGciOiJFUzI1NiJ9.EXAMPLE.EXAMPLE`. You may break the body into lines that start with `&`.

```http starter
GET /token?grant_type=authorization_code&code=EXAMPLE-code-8nB2xV5qL0sW3yT6&state=EXAMPLE-st-web-1&client_secret=EXAMPLE-not-a-secret HTTP/1.1
Host: id.worksphere.example
```

```ts tests
const [head = '', ...rest] = answer.trim().replace(/\r/g, '').split(/\n\s*\n/);
const [line, ...headerLines] = head.split('\n');
const headers = new Map(headerLines.map((h) => { const i = h.indexOf(':'); return [h.slice(0, i).trim().toLowerCase(), h.slice(i + 1).trim()] as [string, string]; }));
const form = new URLSearchParams(rest.join('').replace(/\s+/g, ''));
test('it is a form post to the token endpoint, with nothing in the URL', () => {
  assert.match(line, /^POST \/token HTTP\/1\.1$/, 'the request line; parameters in a URL end up in logs');
  assert.equal(headers.get('host'), 'id.worksphere.example');
  assert.match(headers.get('content-type') ?? '(no Content-Type)', /^application\/x-www-form-urlencoded\b/);
});
test('it redeems this code, at the place it was delivered to', () => {
  assert.equal(form.get('grant_type'), 'authorization_code');
  assert.equal(form.get('code'), 'EXAMPLE-code-8nB2xV5qL0sW3yT6');
  assert.equal(form.get('redirect_uri'), 'https://app.worksphere.example/auth/callback', 'the same value as in the authorization request');
});
test('it proves which login attempt the code belongs to', () => {
  assert.equal(form.get('code_verifier'), 'EXAMPLE-verifier-web-k3Pq9Zr1Lm7Tx2Vb5Nc8Hd0Fj4Gs6Yw');
  assert.ok(!form.has('code_challenge'), 'the challenge was sent with the authorization request');
});
test('it proves which client is asking, without a shared secret', () => {
  assert.equal(form.get('client_assertion_type'), 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer');
  assert.equal(form.get('client_assertion'), 'eyJhbGciOiJFUzI1NiJ9.EXAMPLE.EXAMPLE');
  assert.ok(!form.has('client_secret'), 'client_secret is another method; send one, not both');
  assert.ok(!form.has('client_id') || form.get('client_id') === 'ws-web', 'client_id');
});
test('state stays at home', () => {
  assert.ok(!form.has('state'), 'the web app compared it at the callback; the token endpoint has no use for it');
});
```

```http solution
POST /token HTTP/1.1
Host: id.worksphere.example
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code
&code=EXAMPLE-code-8nB2xV5qL0sW3yT6
&redirect_uri=https%3A%2F%2Fapp.worksphere.example%2Fauth%2Fcallback
&code_verifier=EXAMPLE-verifier-web-k3Pq9Zr1Lm7Tx2Vb5Nc8Hd0Fj4Gs6Yw
&client_id=ws-web
&client_assertion_type=urn%3Aietf%3Aparams%3Aoauth%3Aclient-assertion-type%3Ajwt-bearer
&client_assertion=eyJhbGciOiJFUzI1NiJ9.EXAMPLE.EXAMPLE
```

```http wrong | Authenticates the client and forgets the verifier, which leaves code injection open
POST /token HTTP/1.1
Host: id.worksphere.example
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&code=EXAMPLE-code-8nB2xV5qL0sW3yT6
&redirect_uri=https%3A%2F%2Fapp.worksphere.example%2Fauth%2Fcallback&client_id=ws-web
&client_assertion_type=urn%3Aietf%3Aparams%3Aoauth%3Aclient-assertion-type%3Ajwt-bearer&client_assertion=eyJhbGciOiJFUzI1NiJ9.EXAMPLE.EXAMPLE
```

```http wrong | Sends the redirect URI of the mobile app
POST /token HTTP/1.1
Host: id.worksphere.example
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&code=EXAMPLE-code-8nB2xV5qL0sW3yT6
&redirect_uri=https%3A%2F%2Fapp.worksphere.example%2Foauth%2Fmobile-callback
&code_verifier=EXAMPLE-verifier-web-k3Pq9Zr1Lm7Tx2Vb5Nc8Hd0Fj4Gs6Yw&client_id=ws-web
&client_assertion_type=urn%3Aietf%3Aparams%3Aoauth%3Aclient-assertion-type%3Ajwt-bearer&client_assertion=eyJhbGciOiJFUzI1NiJ9.EXAMPLE.EXAMPLE
```

hint: A blank line separates the headers from the body.
hint: Two proofs are needed: `code_verifier` for the attempt, and `client_assertion` with its `client_assertion_type` for the client.
why: The two proofs answer different questions, and an attack exists for each one that is missing. In a code injection the right client redeems the code, so only the verifier notices that it is the wrong login.

## code | steal | Catch a code and see what it is worth
see: interception

You are the malicious app on Dana's phone. You can read the authorization URL and the callback URL. Write `steal(authorizeUrl, callbackUrl)`, which returns the form for the token endpoint, or `null` when nothing you have seen will satisfy it.

Three of the four logins in the tests can be stolen. The form needs `code` and `client_id`, and a `code_verifier` when the server will ask for one.

```ts setup
type Form = { code: string; client_id: string; code_verifier?: string };
async function s256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(d))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// A server that follows RFC 7636 and allows everything it allows: no PKCE, plain, and S256.
class LaxServer {
  private stored: { challenge: string | null; method: string } | null = null;
  authorize(url: string): string {
    const q = new URL(url).searchParams;
    this.stored = { challenge: q.get('code_challenge'), method: q.get('code_challenge_method') ?? 'plain' };
    return `https://app.worksphere.example/oauth/mobile-callback?code=EXAMPLE-code-C&state=${q.get('state')}`; // Dana has signed in
  }
  async token(form: Form): Promise<string> {
    if (!this.stored || form.code !== 'EXAMPLE-code-C' || form.client_id !== 'ws-mobile') throw new Error('invalid_grant: code or client');
    const { challenge, method } = this.stored;
    if (challenge !== null) {
      if (!form.code_verifier) throw new Error('invalid_grant: this code needs a verifier');
      const derived = method === 'S256' ? await s256(form.code_verifier) : form.code_verifier;
      if (derived !== challenge) throw new Error('invalid_grant: the verifier does not match');
    }
    return 'tokens for u_42';
  }
}
```

```ts starter
function steal(authorizeUrl: string, callbackUrl: string): Form | null {
  const code = new URL(callbackUrl).searchParams.get('code')!;
  return { code, client_id: 'ws-mobile' };
}
```

```ts tests
const base = 'https://id.worksphere.example/authorize?response_type=code&client_id=ws-mobile&state=S';
async function attempt(extra: string): Promise<string> {
  const server = new LaxServer();
  const callback = server.authorize(base + extra);
  const form = steal(base + extra, callback);
  return form ? server.token(form) : 'nothing to try';
}
const V = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
test('without PKCE, the code is enough', async () => {
  assert.equal(await attempt(''), 'tokens for u_42');
});
test('with the plain method, the URL gives the verifier away', async () => {
  assert.equal(await attempt(`&code_challenge=${V}&code_challenge_method=plain`), 'tokens for u_42');
});
test('with the method left out, the server falls back to plain', async () => {
  assert.equal(await attempt(`&code_challenge=${V}`), 'tokens for u_42');
});
test('with S256, a thief has nothing to send and knows it', async () => {
  assert.equal(await attempt(`&code_challenge=${await s256(V)}&code_challenge_method=S256`), 'nothing to try', 'a failed attempt would only raise an alert');
});
```

```ts solution
function steal(authorizeUrl: string, callbackUrl: string): Form | null {
  const request = new URL(authorizeUrl).searchParams;
  const form: Form = { code: new URL(callbackUrl).searchParams.get('code')!, client_id: request.get('client_id')! };
  const challenge = request.get('code_challenge');
  if (challenge === null) return form;
  if ((request.get('code_challenge_method') ?? 'plain') === 'plain') return { ...form, code_verifier: challenge };
  return null;
}
```

```ts wrong | Sends the challenge as the verifier every time, which S256 turns into a failure and an alert
function steal(authorizeUrl: string, callbackUrl: string): Form | null {
  const request = new URL(authorizeUrl).searchParams;
  const form: Form = { code: new URL(callbackUrl).searchParams.get('code')!, client_id: 'ws-mobile' };
  return { ...form, code_verifier: request.get('code_challenge') ?? undefined };
}
```

hint: Read the server's `token` method. For each kind of request, ask which value it compares with the challenge.
hint: With `plain`, the challenge is the verifier. The parameter is optional, and `plain` is its default.
why: Two of the thefts worked although the app used PKCE. A proof that travels next to the thing it protects is no proof, which is why the method matters as much as the challenge, and why the server should accept only S256.

## code | endpoint | Build the token endpoint
see: downgrade

Now the other side. Write `redeem(form, codes, tokens, now)`. It returns `{ family }`, the name of a new token family from `tokens.issue()`, or `{ error: 'invalid_grant' }`.

- A code that was already used is refused, and `tokens.revoke(family)` ends what its first use produced.
- An unknown code is refused, and so is one that has expired (`now` has reached `expiresAt`), belongs to another client, or was sent to another redirect URI.
- With a challenge, the verifier must be there and its S256 hash must match.
- Without a challenge, a request that carries a verifier is refused: someone removed the challenge. If the code has `requirePkce`, it is refused in any case.
- A refused request does not use up the code. Two requests at the same moment must not both succeed.

```ts setup
interface Code { clientId: string; redirectUri: string; challenge: string | null; requirePkce: boolean; expiresAt: number; family: string | null }
interface Form { code: string; client_id: string; redirect_uri: string; code_verifier?: string }
type Result = { family: string } | { error: 'invalid_grant' };
class Tokens {
  active = new Set<string>(); issued = 0;
  issue(): string { this.issued += 1; const family = `family-${this.issued}`; this.active.add(family); return family; }
  revoke(family: string) { this.active.delete(family); }
}
async function s256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(d))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
```

```ts starter
async function redeem(form: Form, codes: Map<string, Code>, tokens: Tokens, now: number): Promise<Result> {
  const code = codes.get(form.code);
  if (!code || code.family) return { error: 'invalid_grant' };
  if (code.challenge && form.code_verifier && await s256(form.code_verifier) !== code.challenge) return { error: 'invalid_grant' };
  code.family = tokens.issue();
  return { family: code.family };
}
```

```ts tests
const V = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CALLBACK = 'https://app.worksphere.example/oauth/mobile-callback';
const refused = { error: 'invalid_grant' };
async function world(change: Partial<Code> = {}) {
  const codes = new Map<string, Code>([['C', { clientId: 'ws-mobile', redirectUri: CALLBACK, challenge: await s256(V), requirePkce: true, expiresAt: 60, family: null, ...change }]]);
  const tokens = new Tokens();
  const send = (more: Partial<Form> = {}, now = 5) => redeem({ code: 'C', client_id: 'ws-mobile', redirect_uri: CALLBACK, code_verifier: V, ...more }, codes, tokens, now);
  return { codes, tokens, send };
}
test('the app that started the flow gets its tokens', async () => {
  const { send, tokens } = await world();
  const r = await send();
  assert.ok('family' in r && tokens.active.has(r.family), `got ${JSON.stringify(r)}`);
});
test('a thief without the verifier fails, and the app still succeeds afterwards', async () => {
  const { send, tokens } = await world();
  assert.deepEqual(await send({ code_verifier: undefined }), refused, 'no verifier');
  assert.deepEqual(await send({ code_verifier: `x${V.slice(1)}` }), refused, 'a wrong verifier');
  assert.ok('family' in await send(), 'the real app, a moment later');
  assert.equal(tokens.issued, 1);
});
test('the wrong client, the wrong address, a late or an unknown code', async () => {
  const { send } = await world();
  assert.deepEqual(await send({ client_id: 'ws-web' }), refused, 'another client');
  assert.deepEqual(await send({ redirect_uri: `${CALLBACK}/` }), refused, 'another redirect URI');
  assert.deepEqual(await send({}, 60), refused, 'after 60 seconds');
  assert.deepEqual(await send({ code: 'X' }), refused, 'an unknown code');
});
test('the second use of a code ends what the first one produced', async () => {
  const { send, tokens } = await world();
  await send();
  assert.deepEqual(await send({ code_verifier: undefined }), refused);
  assert.equal(tokens.active.size, 0, 'families still active; someone else had this code');
});
test('a verifier for a code without a challenge is a downgrade', async () => {
  assert.deepEqual(await (await world({ challenge: null, requirePkce: false })).send(), refused, 'the challenge was removed on the way');
  assert.deepEqual(await (await world({ challenge: null })).send({ code_verifier: undefined }), refused, 'this client must use PKCE');
  assert.ok('family' in await (await world({ challenge: null, requirePkce: false })).send({ code_verifier: undefined }), 'an old client that never used PKCE still works');
});
test('two copies of one request cannot both win', async () => {
  const { send, tokens } = await world();
  await Promise.all([send(), send()]);
  assert.equal(tokens.issued, 1, 'token families issued for one code');
});
```

```ts solution
async function redeem(form: Form, codes: Map<string, Code>, tokens: Tokens, now: number): Promise<Result> {
  const no: Result = { error: 'invalid_grant' };
  const derived = form.code_verifier === undefined ? null : await s256(form.code_verifier); // the only wait, before any decision
  const code = codes.get(form.code);
  if (!code) return no;
  if (code.family) {
    tokens.revoke(code.family);
    return no;
  }
  if (now >= code.expiresAt || form.client_id !== code.clientId || form.redirect_uri !== code.redirectUri) return no;
  if (code.challenge === null) {
    if (derived !== null || code.requirePkce) return no;
  } else if (derived !== code.challenge) return no;
  code.family = tokens.issue();
  return { family: code.family };
}
```

```ts wrong | Checks for reuse, then waits for the hash, so two requests slip through together
async function redeem(form: Form, codes: Map<string, Code>, tokens: Tokens, now: number): Promise<Result> {
  const no: Result = { error: 'invalid_grant' };
  const code = codes.get(form.code);
  if (!code) return no;
  if (code.family) { tokens.revoke(code.family); return no; }
  if (now >= code.expiresAt || form.client_id !== code.clientId || form.redirect_uri !== code.redirectUri) return no;
  const derived = form.code_verifier === undefined ? null : await s256(form.code_verifier);
  if (code.challenge === null ? derived !== null || code.requirePkce : derived !== code.challenge) return no;
  code.family = tokens.issue();
  return { family: code.family };
}
```

```ts wrong | Skips PKCE when the code has no challenge, the downgrade itself
async function redeem(form: Form, codes: Map<string, Code>, tokens: Tokens, now: number): Promise<Result> {
  const no: Result = { error: 'invalid_grant' };
  const derived = form.code_verifier === undefined ? null : await s256(form.code_verifier);
  const code = codes.get(form.code);
  if (!code) return no;
  if (code.family) { tokens.revoke(code.family); return no; }
  if (now >= code.expiresAt || form.client_id !== code.clientId || form.redirect_uri !== code.redirectUri) return no;
  if (code.challenge !== null && derived !== code.challenge) return no;
  if (code.challenge === null && derived === null && code.requirePkce) return no;
  code.family = tokens.issue();
  return { family: code.family };
}
```

```ts wrong | Burns the code on the first bad request, so a thief can lock Dana out
async function redeem(form: Form, codes: Map<string, Code>, tokens: Tokens, now: number): Promise<Result> {
  const no: Result = { error: 'invalid_grant' };
  const derived = form.code_verifier === undefined ? null : await s256(form.code_verifier);
  const code = codes.get(form.code);
  if (!code) return no;
  if (code.family) { tokens.revoke(code.family); return no; }
  codes.delete(form.code);
  if (now >= code.expiresAt || form.client_id !== code.clientId || form.redirect_uri !== code.redirectUri) return no;
  if (code.challenge === null ? derived !== null || code.requirePkce : derived !== code.challenge) return no;
  codes.set(form.code, code);
  code.family = tokens.issue();
  return { family: code.family };
}
```

hint: Between an `await` and the next line, other requests run. Where can you put the only `await` so that all checks and the marking happen without a pause?
hint: `derived` can be `null` for "no verifier was sent". That makes both PKCE rules one comparison each.
why: Each rule in the list closes one of the attacks in the chapter, and the last one closes a gap that no rule mentions: "single use" is a promise about time. A database would keep it with one `UPDATE … WHERE used = false`.
