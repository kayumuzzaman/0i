---
title: Forge a token, then write the verifier and its tests
minutes: 45
goal: Repair an access token so that it follows its profile, forge one against a verifier that trusts the header, write a verifier that does not, and build a test table that exposes nine broken ones.
---
The identity provider's test tenant is up, and Maya's middleware has to decide whether to believe a string. You will use real ES256 signatures, made with keys that exist only in this page.

In production WorkSphere uses the `jose` library. You write the checks by hand once, here, so that you know what each option of the library is for.

## text | issue | Repair the token the test tenant issued
see: claims

This is the decoded content of the first access token from the test tenant. It was issued to Dana (`u_42`) through the app `ws-mobile`, for the API at `https://api.worksphere.example`, by `https://id.worksphere.example`, and should live for 15 minutes.

Repair it so that it follows the JWT profile for access tokens (RFC 9068) and WorkSphere's own rule about what a token must not carry. Keep `iat` and the scope as they are. For a value that only has to be unique, make one up.

```json starter
{
  "header": { "alg": "ES256", "typ": "JWT", "kid": "ws-2026-10" },
  "payload": {
    "iss": "https://id.worksphere.example/",
    "sub": "dana@studio-north.example",
    "aud": "ws-mobile",
    "scope": "projects:read projects:write",
    "roles": { "w_studio": "admin", "w_acme": "member" },
    "iat": 1792486800,
    "exp": 1792487700000
  }
}
```

```ts tests
const read = () => {
  let doc: any;
  try { doc = JSON.parse(answer); } catch (e) { throw new Error(`the answer is not valid JSON: ${(e as Error).message}`); }
  return { header: doc.header ?? {}, payload: doc.payload ?? {} };
};
test('the type says that this is an access token', () => {
  assert.match(read().header.typ, /^(application\/)?at\+jwt$/i, 'typ: an ID token from the same issuer says JWT');
  assert.equal(read().header.alg, 'ES256');
  assert.equal(read().header.kid, 'ws-2026-10');
});
test('issuer, subject and audience are the exact identifiers', () => {
  const { iss, sub, aud } = read().payload;
  assert.equal(iss, 'https://id.worksphere.example', 'iss is compared character by character');
  assert.equal(sub, 'u_42', 'sub: an email address can change and can be given to someone else');
  assert.deepEqual([aud].flat(), ['https://api.worksphere.example'], 'aud names who the token is for, not who asked for it');
});
test('it lives for 15 minutes', () => {
  const { iat, exp } = read().payload;
  assert.equal(iat, 1792486800);
  assert.equal(exp - iat, 900, 'exp minus iat, both in seconds since 1970');
});
test('every claim that RFC 9068 requires is there', () => {
  const { payload } = read();
  for (const name of ['iss', 'exp', 'aud', 'sub', 'client_id', 'iat', 'jti']) assert.ok(payload[name], `${name} is missing`);
  assert.equal(payload.client_id, 'ws-mobile');
  assert.equal(typeof payload.jti, 'string');
});
test('nothing in it can go stale or tell who Dana is', () => {
  assert.ok(!/admin|member|studio-north|w_acme/.test(answer), 'roles and email addresses do not belong in this token');
  assert.equal(read().payload.scope, 'projects:read projects:write');
});
```

```json solution
{
  "header": { "alg": "ES256", "typ": "at+jwt", "kid": "ws-2026-10" },
  "payload": {
    "iss": "https://id.worksphere.example",
    "sub": "u_42",
    "aud": "https://api.worksphere.example",
    "client_id": "ws-mobile",
    "scope": "projects:read projects:write",
    "iat": 1792486800,
    "exp": 1792487700,
    "jti": "at_EXAMPLE_6c1f0b2e"
  }
}
```

```json wrong | Leaves exp in milliseconds, a token that lives for tens of thousands of years
{
  "header": { "alg": "ES256", "typ": "at+jwt", "kid": "ws-2026-10" },
  "payload": { "iss": "https://id.worksphere.example", "sub": "u_42", "aud": "https://api.worksphere.example", "client_id": "ws-mobile", "scope": "projects:read projects:write", "iat": 1792486800, "exp": 1792487700000, "jti": "at_EXAMPLE_1" }
}
```

```json wrong | Keeps the roles, so a demoted admin stays one until the token expires
{
  "header": { "alg": "ES256", "typ": "at+jwt", "kid": "ws-2026-10" },
  "payload": { "iss": "https://id.worksphere.example", "sub": "u_42", "aud": "https://api.worksphere.example", "client_id": "ws-mobile", "scope": "projects:read projects:write", "roles": { "w_studio": "admin" }, "iat": 1792486800, "exp": 1792487700, "jti": "at_EXAMPLE_1" }
}
```

hint: Seven things are wrong or missing: the type, three identifiers, one time, two absent claims. An eighth should not be there at all.
hint: The absent ones are `client_id` and `jti`.
why: Every one of these mistakes produces a token with a perfectly good signature. The signature says who wrote it. Only the claims say what it is, for whom and until when, so an issuer that fills them in carelessly takes those questions away from every verifier.

## code | forge | Let the header do the work
see: alg-confusion

An old service still runs `legacyVerify(token, publicKeyText)`. Someone patched it to refuse `alg: none`. It still picks its verification routine from the header, and it treats the key as plain bytes.

You are Eve, with an ordinary token for `u_91`. The public key is public. Write `forge(token, publicKeyText)`, which returns a token that the old service accepts with `sub` set to `u_7`, Priya. Leave the other claims alone.

```ts setup
type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
const b64url = (bytes: Bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (text: string): Bytes => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const encode = (value: object) => b64url(utf8(JSON.stringify(value)));
const decode = (part: string) => JSON.parse(new TextDecoder().decode(unb64url(part)));
async function hs256(keyText: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', utf8(keyText), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8(message))));
}
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
async function legacyVerify(token: string, publicKeyText: string): Promise<{ sub: string } & Record<string, unknown>> {
  const [h, p, s] = token.split('.');
  const { alg } = decode(h); // the token chooses
  if (alg === 'HS256') {
    if (await hs256(publicKeyText, `${h}.${p}`) !== s) throw new Error('401: the HMAC does not match');
  } else if (alg === 'ES256') {
    const key = await crypto.subtle.importKey('jwk', JSON.parse(publicKeyText), ECDSA, false, ['verify']);
    if (!(await crypto.subtle.verify(ECDSA, key, unb64url(s), utf8(`${h}.${p}`)))) throw new Error('401: the ES256 signature does not match');
  } else throw new Error(`401: algorithm ${alg} is not supported`);
  return decode(p);
}
```

```ts starter
async function forge(token: string, publicKeyText: string): Promise<string> {
  const [h, p, s] = token.split('.');
  const claims = { ...decode(p), sub: 'u_7' };
  return `${h}.${encode(claims)}.${s}`;
}
```

```ts tests
const world = (async () => {
  const { privateKey, publicKey } = await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify']);
  const { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', publicKey);
  const publicKeyText = JSON.stringify({ kty, crv, x, y, kid: 'ws-2026-10', alg: 'ES256' });
  const input = `${encode({ alg: 'ES256', typ: 'at+jwt', kid: 'ws-2026-10' })}.${encode({ iss: 'https://id.worksphere.example', sub: 'u_91', scope: 'projects:read' })}`;
  const sig = new Uint8Array(await crypto.subtle.sign(ECDSA, privateKey, utf8(input)));
  return { publicKeyText, token: `${input}.${b64url(sig)}` };
})();
test('the old service believes that Eve is Priya', async () => {
  const { token, publicKeyText } = await world;
  assert.equal((await legacyVerify(await forge(token, publicKeyText), publicKeyText)).sub, 'u_7');
});
test('the other claims are untouched', async () => {
  const { token, publicKeyText } = await world;
  const claims = await legacyVerify(await forge(token, publicKeyText), publicKeyText);
  assert.deepEqual(claims, { iss: 'https://id.worksphere.example', sub: 'u_7', scope: 'projects:read' });
});
```

```ts solution
async function forge(token: string, publicKeyText: string): Promise<string> {
  const [h, p] = token.split('.');
  const header = encode({ ...decode(h), alg: 'HS256' });
  const claims = encode({ ...decode(p), sub: 'u_7' });
  return `${header}.${claims}.${await hs256(publicKeyText, `${header}.${claims}`)}`;
}
```

```ts wrong | Computes the MAC over the old header, but the signature covers the new one
async function forge(token: string, publicKeyText: string): Promise<string> {
  const [h, p] = token.split('.');
  const claims = encode({ ...decode(p), sub: 'u_7' });
  return `${encode({ ...decode(h), alg: 'HS256' })}.${claims}.${await hs256(publicKeyText, `${h}.${claims}`)}`;
}
```

```ts wrong | Tries alg none, the one hole that was patched
async function forge(token: string, publicKeyText: string): Promise<string> {
  const [h, p] = token.split('.');
  return `${encode({ ...decode(h), alg: 'none' })}.${encode({ ...decode(p), sub: 'u_7' })}.`;
}
```

hint: Read the branch for `HS256`. Which secret does it use, and who knows that secret?
hint: The signature covers the encoded header and the encoded claims, joined by a dot. Build both first, then compute `hs256` over exactly that text.
why: No cryptography was broken. The verifier was built to check a signature with a public key, the token asked for a shared-key check instead, and the "secret" was a file anyone can download. The fix is one line of configuration: the verifier names the algorithm.

## code | verify | Write the verifier that holds
see: validation

Write `verify(token, keys, now)`. It returns the claims of a good access token and throws for every other string. `keys` maps each `kid` of the issuer's published set to a public key, and `now` is in seconds. Work in the order of the chapter's figure:

1. Three parts, and a header that is JSON.
2. `typ` is `at+jwt` and `alg` is `ES256`.
3. `kid` names a key in `keys`.
4. The signature is right for the bytes that arrived.
5. `iss` equals `ISSUER`. `aud`, a string or an array, names `AUDIENCE`. `exp` is present and has not passed. If there is an `nbf`, it has been reached. Allow `SKEW` seconds on both times: a token is refused once `now` is `exp + SKEW` or later.

```ts setup
type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
const b64url = (bytes: Bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (text: string): Bytes => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const encode = (value: object) => b64url(utf8(JSON.stringify(value)));
const decode = (part: string) => JSON.parse(new TextDecoder().decode(unb64url(part))); // returns any: nothing in it is proven yet
interface Claims { iss: string; sub: string; aud: string | string[]; exp: number; nbf?: number; scope?: string }
const ISSUER = 'https://id.worksphere.example';
const AUDIENCE = 'https://api.worksphere.example';
const SKEW = 30;
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
```

```ts starter
async function verify(token: string, keys: Map<string, CryptoKey>, now: number): Promise<Claims> {
  const [h, p, s] = token.split('.');
  const claims = decode(p);
  if (now >= claims.exp) throw new Error('expired');
  // Maya's first draft stops here. crypto.subtle.verify(ECDSA, key, signatureBytes, dataBytes) checks a signature.
  return claims;
}
```

```ts tests
const NOW = 1792486860;
const good = { iss: ISSUER, sub: 'u_42', aud: AUDIENCE, client_id: 'ws-mobile', iat: NOW - 60, exp: NOW + 840, jti: 'at_EXAMPLE' };
const head = { alg: 'ES256', typ: 'at+jwt', kid: 'ws-2026-10' };
const pairs = Promise.all([0, 1].map(() => crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify'])));
async function run(claims: object = {}, header: object = {}, signer = 0, now = NOW, mend = (t: string) => t) {
  const p = await pairs;
  const input = `${encode({ ...head, ...header })}.${encode({ ...good, ...claims })}`;
  const sig = new Uint8Array(await crypto.subtle.sign(ECDSA, p[signer].privateKey, utf8(input)));
  return verify(mend(`${input}.${b64url(sig)}`), new Map([['ws-2026-10', p[0].publicKey]]), now);
}
const refused = (what: string, ...args: Parameters<typeof run>) => assert.rejects(async () => run(...args), undefined, `${what} was accepted`);
test('a good token returns its claims, also when aud is a list', async () => {
  assert.equal((await run()).sub, 'u_42');
  assert.equal((await run({ aud: ['https://billing.example', AUDIENCE] })).sub, 'u_42');
});
test('nothing passes without the issuer\'s signature', async () => {
  await refused('a token signed with Eve\'s key', {}, {}, 1);
  await refused('a payload edited after signing', {}, {}, 0, NOW, (t) => { const [h, , s] = t.split('.'); return `${h}.${encode({ ...good, sub: 'u_7' })}.${s}`; });
  await refused('an unsecured token', {}, {}, 0, NOW, (t) => `${encode({ ...head, alg: 'none' })}.${t.split('.')[1]}.`);
});
test('the header cannot change the rules', async () => {
  await refused('a token whose header names HS256', {}, { alg: 'HS256' });
  await refused('a kid that is not in the set', {}, { kid: 'evil-1' });
  await refused('a genuine ID token (typ JWT)', {}, { typ: 'JWT' });
});
test('a genuine token for someone else is refused', async () => {
  await refused('aud ws-mobile', { aud: 'ws-mobile' });
  await refused('no aud at all', { aud: undefined });
  await refused('an audience that only begins like ours', { aud: `${AUDIENCE}.partner.example` });
  await refused('an issuer with a slash at the end', { iss: `${ISSUER}/` });
});
test('the clock may be off by less than 30 seconds, not more', async () => {
  assert.equal((await run({ exp: NOW - 29 })).sub, 'u_42', 'expired 29 s ago');
  await refused('a token that expired 31 s ago', { exp: NOW - 31 });
  assert.equal((await run({ nbf: NOW + 29 })).sub, 'u_42', 'valid in 29 s');
  await refused('a token that is not valid for another 31 s', { nbf: NOW + 31 });
  await refused('a token without exp', { exp: undefined });
});
```

```ts solution
async function verify(token: string, keys: Map<string, CryptoKey>, now: number): Promise<Claims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('not three parts');
  const [h, p, s] = parts;
  const header = decode(h);
  if (header.typ !== 'at+jwt' || header.alg !== 'ES256') throw new Error('type or algorithm');
  const key = keys.get(header.kid);
  if (!key) throw new Error('unknown kid');
  if (!(await crypto.subtle.verify(ECDSA, key, unb64url(s), utf8(`${h}.${p}`)))) throw new Error('bad signature');
  const claims: Claims = decode(p);
  if (claims.iss !== ISSUER) throw new Error('wrong issuer');
  if (![claims.aud].flat().includes(AUDIENCE)) throw new Error('wrong audience');
  if (typeof claims.exp !== 'number' || now >= claims.exp + SKEW) throw new Error('expired');
  if (claims.nbf !== undefined && now < claims.nbf - SKEW) throw new Error('not valid yet');
  return claims;
}
```

```ts wrong | Checks signature, issuer and expiry, and accepts tokens made for others
async function verify(token: string, keys: Map<string, CryptoKey>, now: number): Promise<Claims> {
  const [h, p, s] = token.split('.');
  const header = decode(h);
  const key = keys.get(header.kid);
  if (header.alg !== 'ES256' || !key) throw new Error('header');
  if (!(await crypto.subtle.verify(ECDSA, key, unb64url(s), utf8(`${h}.${p}`)))) throw new Error('bad signature');
  const claims: Claims = decode(p);
  if (claims.iss !== ISSUER || !(now < claims.exp + SKEW) || now < (claims.nbf ?? 0) - SKEW) throw new Error('claims');
  return claims;
}
```

```ts wrong | Calls includes on aud, which also finds our address inside a longer one
async function verify(token: string, keys: Map<string, CryptoKey>, now: number): Promise<Claims> {
  const [h, p, s] = token.split('.');
  const header = decode(h);
  const key = keys.get(header.kid);
  if (header.typ !== 'at+jwt' || header.alg !== 'ES256' || !key) throw new Error('header');
  if (!(await crypto.subtle.verify(ECDSA, key, unb64url(s), utf8(`${h}.${p}`)))) throw new Error('bad signature');
  const claims: Claims = decode(p);
  if (claims.iss !== ISSUER || !claims.aud?.includes(AUDIENCE)) throw new Error('issuer or audience');
  if (!(now < claims.exp + SKEW) || now < (claims.nbf ?? 0) - SKEW) throw new Error('time');
  return claims;
}
```

```ts wrong | Refuses a token only when aud is present and wrong
async function verify(token: string, keys: Map<string, CryptoKey>, now: number): Promise<Claims> {
  const [h, p, s] = token.split('.');
  const header = decode(h);
  const key = keys.get(header.kid);
  if (header.typ !== 'at+jwt' || header.alg !== 'ES256' || !key) throw new Error('header');
  if (!(await crypto.subtle.verify(ECDSA, key, unb64url(s), utf8(`${h}.${p}`)))) throw new Error('bad signature');
  const claims: Claims = decode(p);
  if (claims.iss !== ISSUER || (claims.aud && ![claims.aud].flat().includes(AUDIENCE))) throw new Error('issuer or audience');
  if (!(now < claims.exp + SKEW) || now < (claims.nbf ?? 0) - SKEW) throw new Error('time');
  return claims;
}
```

hint: The signed data is the text `${h}.${p}` exactly as it arrived. Do not decode and encode it again.
hint: `[claims.aud].flat()` turns a string or an array into an array. Then `includes` compares whole values.
hint: Comparing `undefined` with a number is always false, so a missing `exp` can slip through a check written the wrong way round.
why: Up to step 4 you learn who wrote the token. Step 5 is the one that is forgotten, because without it everything works: the tokens are genuine, only not for you. In `jose`, steps 2 and 5 are the options `typ`, `algorithms`, `issuer`, `audience` and `clockTolerance`.

## code | cases | Write the tests that catch nine broken verifiers
see: testing

A verifier that accepts good tokens looks finished. Write `cases(issuer)`, which returns a list of `{ token, accept }`: tokens to try, and whether a correct verifier must accept each one at the time `NOW`.

`issuer.sign(claims, header)` signs a token with the real key. Both arguments are optional and change only the fields you name, starting from a valid token that expires in 840 seconds. The page runs your list against the correct verifier and against nine broken ones. The correct one must pass every case, and each broken one must fail at least one.

```ts setup
const utf8 = (t: string) => new TextEncoder().encode(t);
const b64url = (b: Uint8Array<ArrayBuffer>) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (t: string) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const encode = (value: object) => b64url(utf8(JSON.stringify(value)));
const decode = (part: string) => JSON.parse(new TextDecoder().decode(unb64url(part)));
const ISSUER = 'https://id.worksphere.example';
const AUDIENCE = 'https://api.worksphere.example';
const NOW = 1792486860;
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
interface Case { token: string; accept: boolean }
interface Issuer { sign(claims?: Record<string, unknown>, header?: Record<string, unknown>): Promise<string> }
const BUGS = ['accepts alg none', 'never checks the signature', 'uses the first key when the kid is unknown', 'ignores typ', 'ignores aud',
  'accepts a token without aud', 'compares only the start of iss', 'allows 5 minutes of skew', 'allows no skew at all'] as const;
type Bug = (typeof BUGS)[number];
async function check(token: string, key: CryptoKey, bug?: Bug): Promise<boolean> {
  const [h, p, s] = token.split('.');
  const header = decode(h); const c = decode(p);
  const unsecured = bug === 'accepts alg none' && header.alg === 'none';
  if (!unsecured && header.alg !== 'ES256') return false;
  if (header.kid !== 'ws-2026-10' && bug !== 'uses the first key when the kid is unknown') return false;
  if (header.typ !== 'at+jwt' && bug !== 'ignores typ') return false;
  if (!unsecured && bug !== 'never checks the signature' && !(await crypto.subtle.verify(ECDSA, key, unb64url(s), utf8(`${h}.${p}`)))) return false;
  if (bug === 'compares only the start of iss' ? !String(c.iss).startsWith(ISSUER) : c.iss !== ISSUER) return false;
  const audOk = [c.aud].flat().includes(AUDIENCE) || bug === 'ignores aud' || (bug === 'accepts a token without aud' && c.aud === undefined);
  const skew = bug === 'allows 5 minutes of skew' ? 300 : bug === 'allows no skew at all' ? 0 : 30;
  return audOk && typeof c.exp === 'number' && NOW < c.exp + skew;
}
```

```ts starter
async function cases(issuer: Issuer): Promise<Case[]> {
  return [
    { token: await issuer.sign(), accept: true },
    { token: await issuer.sign({ exp: NOW - 3600 }), accept: false },
  ];
}
```

```ts tests
const pair = crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify']);
const issuer: Issuer = {
  async sign(claims = {}, header = {}) {
    const input = `${encode({ alg: 'ES256', typ: 'at+jwt', kid: 'ws-2026-10', ...header })}.${encode({ iss: ISSUER, sub: 'u_42', aud: AUDIENCE, client_id: 'ws-mobile', iat: NOW - 60, exp: NOW + 840, jti: 'at_EXAMPLE', ...claims })}`;
    return `${input}.${b64url(new Uint8Array(await crypto.subtle.sign(ECDSA, (await pair).privateKey, utf8(input))))}`;
  },
};
async function survives(bug?: Bug): Promise<string> {
  const key = (await pair).publicKey;
  for (const [i, c] of (await cases(issuer)).entries()) {
    const got = await check(c.token, key, bug).catch(() => false);
    if (got !== c.accept) return `case ${i + 1} says accept: ${c.accept}, the verifier says ${got}`;
  }
  return '';
}
test('the correct verifier passes your whole list', async () => {
  assert.equal(await survives(), '', 'a case expects the wrong answer');
});
for (const bug of BUGS) {
  test(`your list exposes the verifier that ${bug}`, async () => {
    assert.ok(await survives(bug), 'every case still gave the expected answer, so this bug would ship');
  });
}
```

```ts solution
async function cases(issuer: Issuer): Promise<Case[]> {
  const no = (token: string): Case => ({ token, accept: false });
  const good = await issuer.sign();
  const [h, p, s] = good.split('.');
  return [
    { token: good, accept: true },
    { token: await issuer.sign({ exp: NOW - 29 }), accept: true },
    no(await issuer.sign({ exp: NOW - 31 })),
    no(`${encode({ ...decode(h), alg: 'none' })}.${p}.`),
    no(`${h}.${encode({ ...decode(p), sub: 'u_7' })}.${s}`),
    no(await issuer.sign({}, { kid: 'evil-1' })),
    no(await issuer.sign({}, { typ: 'JWT' })),
    no(await issuer.sign({ aud: 'https://billing.internal.worksphere.example' })),
    no(await issuer.sign({ aud: undefined })),
    no(await issuer.sign({ iss: `${ISSUER}/` })),
  ];
}
```

```ts wrong | One ID token stands in for two rules, so neither rule is tested alone
async function cases(issuer: Issuer): Promise<Case[]> {
  const no = (token: string): Case => ({ token, accept: false });
  const good = await issuer.sign();
  const [h, p, s] = good.split('.');
  return [
    { token: good, accept: true },
    { token: await issuer.sign({ exp: NOW - 29 }), accept: true },
    no(await issuer.sign({ exp: NOW - 31 })),
    no(`${encode({ ...decode(h), alg: 'none' })}.${p}.`),
    no(`${h}.${encode({ ...decode(p), sub: 'u_7' })}.${s}`),
    no(await issuer.sign({}, { kid: 'evil-1' })),
    no(await issuer.sign({ aud: 'ws-mobile' }, { typ: 'JWT' })),
    no(await issuer.sign({ iss: `${ISSUER}/` })),
  ];
}
```

```ts wrong | Tests expiry with a token from yesterday, which proves nothing about the skew
async function cases(issuer: Issuer): Promise<Case[]> {
  const no = (token: string): Case => ({ token, accept: false });
  const good = await issuer.sign();
  const [h, p, s] = good.split('.');
  return [
    { token: good, accept: true }, no(await issuer.sign({ exp: NOW - 86400 })),
    no(`${encode({ ...decode(h), alg: 'none' })}.${p}.`), no(`${h}.${encode({ ...decode(p), sub: 'u_7' })}.${s}`),
    no(await issuer.sign({}, { kid: 'evil-1' })), no(await issuer.sign({}, { typ: 'JWT' })),
    no(await issuer.sign({ aud: 'ws-mobile' })), no(await issuer.sign({ aud: undefined })), no(await issuer.sign({ iss: `${ISSUER}/` })),
  ];
}
```

hint: Change one thing per token. A token that breaks two rules passes the test when either rule works.
hint: Not every useful case is a refusal. Which broken verifier rejects a token that should be accepted?
hint: For an edited payload and for `alg: none`, take a good token apart with `split('.')` and use `encode` and `decode`.
why: The nine verifiers all accept a good token and refuse an old one, which is all that most test suites ask. Keep a table like yours next to the verifier: the next change to its configuration is as likely to remove a check as to add one.
