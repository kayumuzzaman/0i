---
title: Make a copied token worthless
minutes: 55
goal: Sign a DPoP proof, write the server that tells a fresh proof from a copied one, price the replay protection, and keep a certificate binding intact behind a proxy.
---
Request headers from a debug build went to a log aggregator, and Eve can read it. Until now one of those headers was a complete credential. You will change that: the phone signs a small proof for every request, and the API stops believing in tokens that arrive alone.

The keys and signatures in this lab are real P-256 keys made in your browser. Times are in seconds.

## code | prove | Sign a proof on the phone
see: proof

Write two functions.

`thumbprint(jwk)` returns the RFC 7638 thumbprint of an elliptic-curve key: the Base64URL form of the SHA-256 hash of a JSON object with only `crv`, `kty`, `x` and `y`, in that order and without spaces.

`prove(pair, req, now)` returns a DPoP proof as a compact JWT.

- Header: `typ` is `dpop+jwt`, `alg` is `ES256`, and `jwk` is the **public** key.
- Claims: `jti` from `randomId()`, `htm` with the method, `htu` with the URL without its query and fragment, and `iat`.
- `ath`, the Base64URL SHA-256 hash of the access token, only when `req.token` is given. `nonce` only when `req.nonce` is given.

The helpers `segment(value)`, `sha256(text)` and `sign(pair, text)` all return Base64URL text.

```ts setup
interface Outgoing { method: string; url: string; token?: string; nonce?: string }
const P256 = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
const bytes = (text: string) => new TextEncoder().encode(text);
const b64url = (b: ArrayBuffer | Uint8Array<ArrayBuffer>) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const segment = (value: unknown) => b64url(bytes(JSON.stringify(value)));
const sha256 = async (text: string) => b64url(await crypto.subtle.digest('SHA-256', bytes(text)));
const sign = async (pair: CryptoKeyPair, text: string) => b64url(await crypto.subtle.sign(P256, pair.privateKey, bytes(text)));
const randomId = () => b64url(crypto.getRandomValues(new Uint8Array(16)));
const publicJwk = (pair: CryptoKeyPair) => crypto.subtle.exportKey('jwk', pair.publicKey);
```

```ts starter
async function thumbprint(jwk: JsonWebKey): Promise<string> {
  return sha256(JSON.stringify(jwk));
}

async function prove(pair: CryptoKeyPair, req: Outgoing, now: number): Promise<string> {
  const header = { typ: 'JWT', alg: 'ES256' };
  const claims = { iat: now };
  const input = `${segment(header)}.${segment(claims)}`;
  return `${input}.${await sign(pair, input)}`;
}
```

```ts tests
const phone = crypto.subtle.generateKey(P256, false, ['sign', 'verify']);
const read = (part: string) => JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
const T = 1_792_653_600;
test('the thumbprint of the example key in RFC 9449', async () => {
  const jwk = { kty: 'EC', x: 'l8tFrhx-34tV3hRICRDY9zCkDlpBhF42UQUfWVAWBFs', y: '9VE4jf_Ok_o64zbTTlcuNJajHmt6v9TDVrU0CdvGRDA', crv: 'P-256', kid: 'phone', ext: true };
  assert.equal(await thumbprint(jwk), '0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I', 'other members, and another order, must not change the result');
});
test('the header says what this is and carries only the public key', async () => {
  const header = read((await prove(await phone, { method: 'GET', url: 'https://api.worksphere.example/v1/projects' }, T)).split('.')[0]);
  assert.deepEqual([header.typ, header.alg], ['dpop+jwt', 'ES256']);
  assert.equal(await thumbprint(header.jwk ?? {}), await thumbprint(await publicJwk(await phone)), 'jwk in the header');
  assert.equal(header.jwk.d, undefined, 'd is the private key');
});
test('the claims name one request and one token', async () => {
  const claims = read((await prove(await phone, { method: 'GET', url: 'https://api.worksphere.example/v1/projects?page=2#top', token: 'EXAMPLE-token' }, T)).split('.')[1]);
  assert.deepEqual([claims.htm, claims.htu, claims.iat], ['GET', 'https://api.worksphere.example/v1/projects', T], 'htm, htu and iat; the query and the fragment do not belong in htu');
  assert.equal(claims.ath, await sha256('EXAMPLE-token'), 'ath');
  assert.ok(!('nonce' in claims), 'no server has asked for a nonce');
});
test('at the token endpoint there is no token yet, but there is a nonce', async () => {
  const claims = read((await prove(await phone, { method: 'POST', url: 'https://id.worksphere.example/token', nonce: 'n-71a0' }, T)).split('.')[1]);
  assert.equal(claims.nonce, 'n-71a0');
  assert.ok(!('ath' in claims), 'ath without an access token');
});
test('the signature verifies, and no two proofs are the same', async () => {
  const req = { method: 'GET', url: 'https://api.worksphere.example/v1/projects', token: 'EXAMPLE-token' };
  const [h, p, s] = (await prove(await phone, req, T)).split('.');
  const sig = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  assert.ok(await crypto.subtle.verify(P256, (await phone).publicKey, sig, bytes(`${h}.${p}`)), 'signature over header.claims');
  assert.notEqual(read(p).jti, read((await prove(await phone, req, T)).split('.')[1]).jti, 'jti of two proofs for the same request');
  assert.ok(String(read(p).jti).length >= 16, 'a jti needs at least 96 random bits');
});
```

```ts solution
async function thumbprint(jwk: JsonWebKey): Promise<string> {
  const { crv, kty, x, y } = jwk;
  return sha256(JSON.stringify({ crv, kty, x, y }));
}

async function prove(pair: CryptoKeyPair, req: Outgoing, now: number): Promise<string> {
  const htu = new URL(req.url);
  htu.search = '';
  htu.hash = '';
  const { crv, kty, x, y } = await publicJwk(pair);
  const header = { typ: 'dpop+jwt', alg: 'ES256', jwk: { crv, kty, x, y } };
  const claims = {
    jti: randomId(), htm: req.method, htu: htu.href, iat: now,
    ...(req.token && { ath: await sha256(req.token) }),
    ...(req.nonce && { nonce: req.nonce }),
  };
  const input = `${segment(header)}.${segment(claims)}`;
  return `${input}.${await sign(pair, input)}`;
}
```

```ts wrong | Signs the full URL, so every request with a query is refused
async function thumbprint(jwk: JsonWebKey): Promise<string> {
  return sha256(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }));
}
async function prove(pair: CryptoKeyPair, req: Outgoing, now: number): Promise<string> {
  const claims = { jti: randomId(), htm: req.method, htu: req.url, iat: now, ...(req.token && { ath: await sha256(req.token) }), ...(req.nonce && { nonce: req.nonce }) };
  const input = `${segment({ typ: 'dpop+jwt', alg: 'ES256', jwk: await publicJwk(pair) })}.${segment(claims)}`;
  return `${input}.${await sign(pair, input)}`;
}
```

```ts wrong | Hashes the key as the browser exports it
async function thumbprint(jwk: JsonWebKey): Promise<string> {
  return sha256(JSON.stringify(jwk, Object.keys(jwk).sort()));
}
async function prove(pair: CryptoKeyPair, req: Outgoing, now: number): Promise<string> {
  const htu = req.url.split(/[?#]/)[0];
  const claims = { jti: randomId(), htm: req.method, htu, iat: now, ...(req.token && { ath: await sha256(req.token) }), ...(req.nonce && { nonce: req.nonce }) };
  const input = `${segment({ typ: 'dpop+jwt', alg: 'ES256', jwk: await publicJwk(pair) })}.${segment(claims)}`;
  return `${input}.${await sign(pair, input)}`;
}
```

hint: `JSON.stringify({ crv, kty, x, y })` writes the members in the order you name them, without spaces.
hint: `new URL(req.url)` gives you `search` and `hash`. Set both to an empty string and read `href`.
why: The private key was made with `extractable: false`, and your code never needed to see it. That is the whole idea: everything that crosses the wire or lands in a log is public or used up, and the one thing that matters stays in the phone.

## code | verify | Tell a fresh proof from a copied one
see: verify

Write `Api.check(req, now)`. The access token itself is already validated, and `req.jkt` is the value of its `cnf.jkt`, if it has one. Return `'ok'` or the error code. Check in this order:

1. `invalid_token`: the token has no `jkt`, or `req.scheme` is not `DPoP`.
2. `invalid_dpop_proof`: there is not exactly one proof, `await open(proof)` returns `null` (malformed, not ES256, or a bad signature), `typ` is not `dpop+jwt`, or the `jwk` contains the private member `d`.
3. `invalid_token`: the thumbprint of the proof's key is not `req.jkt`.
4. `invalid_dpop_proof`: `htm`, `htu` or `ath` does not fit this request. `req.url` is the public URL. Ignore query and fragment on both sides, and compare the normalized forms that `new URL(…).href` gives.
5. `use_dpop_nonce`: when the proof carries a `nonce` or `req.highRisk` is true, the nonce must equal `this.nonce`. In every other case `iat` must be at most 60 seconds old and at most 5 seconds in the future.
6. `invalid_dpop_proof`: there is no `jti`, or this `jti` was accepted before.

```ts setup
interface Incoming { method: string; url: string; scheme: string; token: string; jkt?: string; proofs: string[]; highRisk?: boolean }
interface Proof { header: { typ?: string; alg?: string; jwk?: JsonWebKey }; claims: { jti?: string; htm?: string; htu?: string; iat?: number; ath?: string; nonce?: string } }
type Verdict = 'ok' | 'invalid_token' | 'invalid_dpop_proof' | 'use_dpop_nonce';
const P256 = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
const bytes = (text: string) => new TextEncoder().encode(text);
const b64url = (b: ArrayBuffer | Uint8Array<ArrayBuffer>) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
const sha256 = async (text: string) => b64url(await crypto.subtle.digest('SHA-256', bytes(text)));
const thumbprint = ({ crv, kty, x, y }: JsonWebKey) => sha256(JSON.stringify({ crv, kty, x, y }));
// Decodes a proof and verifies its signature with the key inside it. null when anything about that fails.
async function open(jwt: string): Promise<Proof | null> {
  try {
    const [h, p, s] = jwt.split('.');
    const header = JSON.parse(unb64(h));
    if (header.alg !== 'ES256') return null;
    const { crv, kty, x, y } = header.jwk;
    const key = await crypto.subtle.importKey('jwk', { crv, kty, x, y }, P256, false, ['verify']);
    const good = await crypto.subtle.verify(P256, key, Uint8Array.from(unb64(s), (c) => c.charCodeAt(0)), bytes(`${h}.${p}`));
    return good ? { header, claims: JSON.parse(unb64(p)) } : null;
  } catch { return null; }
}
```

```ts starter
class Api {
  nonce = 'n-c3e9'; // the nonce that this API hands out at the moment

  async check(req: Incoming, now: number): Promise<Verdict> {
    const proof = await open(req.proofs[0]);
    return proof ? 'ok' : 'invalid_dpop_proof'; // the signature is good, so who signed it?
  }
}
```

```ts tests
const T = 1_792_653_600;
const URL_ = 'https://api.worksphere.example/v1/projects';
const pair = () => crypto.subtle.generateKey(P256, true, ['sign', 'verify']);
const [phone, eve] = [pair(), pair()];
const pub = async (k: Promise<CryptoKeyPair>) => { const { crv, kty, x, y } = await crypto.subtle.exportKey('jwk', (await k).publicKey); return { crv, kty, x, y }; };
let n = 0;
async function proof(key = phone, claims: object = {}, header: object = {}) {
  const enc = (v: unknown) => b64url(bytes(JSON.stringify(v)));
  const input = `${enc({ typ: 'dpop+jwt', alg: 'ES256', jwk: await pub(key), ...header })}.${enc({ jti: `jti-number-${(n += 1)}`, htm: 'GET', htu: URL_, iat: T, ath: await sha256('token-A'), ...claims })}`;
  return `${input}.${b64url(await crypto.subtle.sign(P256, (await key).privateKey, bytes(input)))}`;
}
const request = async (change: Partial<Incoming> = {}): Promise<Incoming> => ({ method: 'GET', url: URL_, scheme: 'DPoP', token: 'token-A', jkt: await thumbprint(await pub(phone)), proofs: [await proof()], ...change });
const ask = async (change: Partial<Incoming> = {}, now = T + 1, api = new Api()) => api.check(await request(change), now);

test('Omar\'s app gets in, with a query and an unusual spelling of the URL', async () => {
  assert.equal(await ask(), 'ok');
  assert.equal(await ask({ url: `${URL_}?page=2`, proofs: [await proof(phone, { htu: 'HTTPS://API.worksphere.example:443/v1/projects' })] }), 'ok', 'the same address after normalizing');
});
test('Eve signs with her own key', async () => {
  assert.equal(await ask({ proofs: [await proof(eve)] }), 'invalid_token', 'anyone can make a key; the token belongs to another one');
});
test('Eve drops the proof and calls it a bearer token', async () => {
  assert.equal(await ask({ scheme: 'Bearer', proofs: [] }), 'invalid_token');
  assert.equal(await ask({ jkt: undefined }), 'invalid_token', 'a token that is bound to nothing');
});
test('the copied proof is good for nothing else', async () => {
  assert.equal(await ask({ method: 'DELETE' }), 'invalid_dpop_proof', 'another method');
  assert.equal(await ask({ url: `${URL_}/p_19/export` }), 'invalid_dpop_proof', 'another URL');
  assert.equal(await ask({ token: 'token-B' }), 'invalid_dpop_proof', 'another token bound to the same key');
});
test('the same request, byte for byte, ten seconds later', async () => {
  const api = new Api();
  const copied = await request();
  assert.equal(await api.check(copied, T + 1), 'ok');
  assert.equal(await api.check(copied, T + 11), 'invalid_dpop_proof', 'this jti was used');
  assert.equal(await api.check(await request(), T + 12), 'ok', 'a new proof from the phone still works');
});
test('a proof is dated, and proofs from the future are not stocked up', async () => {
  assert.equal(await ask({}, T + 300), 'use_dpop_nonce', 'five minutes old');
  assert.equal(await ask({ proofs: [await proof(phone, { iat: T + 600 })] }), 'use_dpop_nonce', 'dated ten minutes ahead');
});
test('a phone that is two minutes slow gets in with a nonce', async () => {
  const slow = { iat: T - 120 };
  assert.equal(await ask({ proofs: [await proof(phone, slow)] }), 'use_dpop_nonce');
  assert.equal(await ask({ proofs: [await proof(phone, { ...slow, nonce: 'n-c3e9' })] }), 'ok', 'the nonce shows that the proof is new, whatever the phone\'s clock says');
});
test('exports always need the current nonce', async () => {
  assert.equal(await ask({ highRisk: true }), 'use_dpop_nonce', 'no nonce');
  assert.equal(await ask({ proofs: [await proof(phone, { nonce: 'n-old' })] }), 'use_dpop_nonce', 'an old nonce, even on an ordinary route');
  assert.equal(await ask({ highRisk: true, proofs: [await proof(phone, { nonce: 'n-c3e9' })] }), 'ok');
});
test('things that are not a proof', async () => {
  assert.equal(await ask({ proofs: [] }), 'invalid_dpop_proof', 'no proof');
  assert.equal(await ask({ proofs: [await proof(), await proof()] }), 'invalid_dpop_proof', 'two proofs');
  assert.equal(await ask({ proofs: [await proof(phone, {}, { typ: 'JWT' })] }), 'invalid_dpop_proof', 'a JWT that the key signed for another purpose');
  assert.equal(await ask({ proofs: [await proof(phone, {}, { jwk: { ...(await pub(phone)), d: 'EXAMPLE-private' } })] }), 'invalid_dpop_proof', 'a client that publishes its private key');
  assert.equal(await ask({ proofs: [await proof(phone, { jti: undefined })] }), 'invalid_dpop_proof', 'without a jti nobody can tell a replay from a new proof');
});
```

```ts solution
const plain = (address: string) => { const u = new URL(address); u.search = ''; u.hash = ''; return u.href; };

class Api {
  nonce = 'n-c3e9';
  private seen = new Set<string>();

  async check(req: Incoming, now: number): Promise<Verdict> {
    if (!req.jkt || req.scheme !== 'DPoP') return 'invalid_token';
    const proof = req.proofs.length === 1 ? await open(req.proofs[0]) : null;
    if (!proof || proof.header.typ !== 'dpop+jwt' || !proof.header.jwk || 'd' in proof.header.jwk) return 'invalid_dpop_proof';
    if (await thumbprint(proof.header.jwk) !== req.jkt) return 'invalid_token';
    const { jti, htm, htu, iat, ath, nonce } = proof.claims;
    if (htm !== req.method || !htu || plain(htu) !== plain(req.url) || ath !== await sha256(req.token)) return 'invalid_dpop_proof';
    const fresh = nonce !== undefined || req.highRisk
      ? nonce === this.nonce
      : iat !== undefined && now - iat <= 60 && iat - now <= 5;
    if (!fresh) return 'use_dpop_nonce';
    if (!jti || this.seen.has(jti)) return 'invalid_dpop_proof';
    this.seen.add(jti);
    return 'ok';
  }
}
```

```ts wrong | Never compares the key with the token
const plain = (address: string) => { const u = new URL(address); u.search = ''; u.hash = ''; return u.href; };
class Api {
  nonce = 'n-c3e9';
  private seen = new Set<string>();
  async check(req: Incoming, now: number): Promise<Verdict> {
    if (!req.jkt || req.scheme !== 'DPoP') return 'invalid_token';
    const proof = req.proofs.length === 1 ? await open(req.proofs[0]) : null;
    if (!proof || proof.header.typ !== 'dpop+jwt' || 'd' in proof.header.jwk!) return 'invalid_dpop_proof';
    const c = proof.claims;
    if (c.htm !== req.method || plain(c.htu!) !== plain(req.url) || c.ath !== await sha256(req.token)) return 'invalid_dpop_proof';
    if (c.nonce !== undefined || req.highRisk ? c.nonce !== this.nonce : now - c.iat! > 60 || c.iat! - now > 5) return 'use_dpop_nonce';
    if (this.seen.has(c.jti!)) return 'invalid_dpop_proof';
    this.seen.add(c.jti!);
    return 'ok';
  }
}
```

```ts wrong | Judges the clock first, so a slow phone is asked for a nonce for ever
const plain = (address: string) => { const u = new URL(address); u.search = ''; u.hash = ''; return u.href; };
class Api {
  nonce = 'n-c3e9';
  private seen = new Set<string>();
  async check(req: Incoming, now: number): Promise<Verdict> {
    if (!req.jkt || req.scheme !== 'DPoP') return 'invalid_token';
    const proof = req.proofs.length === 1 ? await open(req.proofs[0]) : null;
    if (!proof || proof.header.typ !== 'dpop+jwt' || 'd' in proof.header.jwk!) return 'invalid_dpop_proof';
    if (await thumbprint(proof.header.jwk!) !== req.jkt) return 'invalid_token';
    const c = proof.claims;
    if (c.htm !== req.method || plain(c.htu!) !== plain(req.url) || c.ath !== await sha256(req.token)) return 'invalid_dpop_proof';
    if (now - c.iat! > 60 || c.iat! - now > 5) return 'use_dpop_nonce';
    if ((c.nonce !== undefined || req.highRisk) && c.nonce !== this.nonce) return 'use_dpop_nonce';
    if (this.seen.has(c.jti!)) return 'invalid_dpop_proof';
    this.seen.add(c.jti!);
    return 'ok';
  }
}
```

```ts wrong | Remembers a jti when there is one, and lets a proof without one be replayed
const plain = (address: string) => { const u = new URL(address); u.search = ''; u.hash = ''; return u.href; };

class Api {
  nonce = 'n-c3e9';
  private seen = new Set<string>();

  async check(req: Incoming, now: number): Promise<Verdict> {
    if (!req.jkt || req.scheme !== 'DPoP') return 'invalid_token';
    const proof = req.proofs.length === 1 ? await open(req.proofs[0]) : null;
    if (!proof || proof.header.typ !== 'dpop+jwt' || !proof.header.jwk || 'd' in proof.header.jwk) return 'invalid_dpop_proof';
    if (await thumbprint(proof.header.jwk) !== req.jkt) return 'invalid_token';
    const { jti, htm, htu, iat, ath, nonce } = proof.claims;
    if (htm !== req.method || !htu || plain(htu) !== plain(req.url) || ath !== await sha256(req.token)) return 'invalid_dpop_proof';
    const fresh = nonce !== undefined || req.highRisk
      ? nonce === this.nonce
      : iat !== undefined && now - iat <= 60 && iat - now <= 5;
    if (!fresh) return 'use_dpop_nonce';
    if (jti && this.seen.has(jti)) return 'invalid_dpop_proof';
    if (jti) this.seen.add(jti);
    return 'ok';
  }
}
```

```ts wrong | Leaves out ath, so one proof serves every token of the key
const plain = (address: string) => { const u = new URL(address); u.search = ''; u.hash = ''; return u.href; };
class Api {
  nonce = 'n-c3e9';
  private seen = new Set<string>();
  async check(req: Incoming, now: number): Promise<Verdict> {
    if (!req.jkt || req.scheme !== 'DPoP') return 'invalid_token';
    const proof = req.proofs.length === 1 ? await open(req.proofs[0]) : null;
    if (!proof || proof.header.typ !== 'dpop+jwt' || 'd' in proof.header.jwk!) return 'invalid_dpop_proof';
    if (await thumbprint(proof.header.jwk!) !== req.jkt) return 'invalid_token';
    const c = proof.claims;
    if (c.htm !== req.method || plain(c.htu!) !== plain(req.url)) return 'invalid_dpop_proof';
    if (c.nonce !== undefined || req.highRisk ? c.nonce !== this.nonce : now - c.iat! > 60 || c.iat! - now > 5) return 'use_dpop_nonce';
    if (this.seen.has(c.jti!)) return 'invalid_dpop_proof';
    this.seen.add(c.jti!);
    return 'ok';
  }
}
```

hint: Work through the list from top to bottom. Each rule is one line that returns early.
hint: Rule 5 is a choice between two tests, not two tests in a row: `needsNonce ? nonce === this.nonce : …`.
hint: Remember a `jti` only when everything else has passed, at the very end.
why: Rule 3 is the one that everything hangs on. All the others check a statement that the sender wrote and signed, and Eve can sign statements all day with a key of her own. Only the thumbprint in the token was written by somebody she cannot imitate.

## number | replay | Price the replay protection
see: windows

WorkSphere grows. The API now runs on 6 instances behind a load balancer that spreads requests evenly, and each instance remembers proofs in its own memory. Peak traffic is 3,000 requests a second. Eve copied a token and a proof that one instance has already seen, and she replays the pair inside the 60-second window.

field: Chance that her first replay is accepted || 83.3 || 0.5% || percent
field: Chance that at least one of three replays is accepted || 99.5 || 0.3% || percent
field: Live entries in a store shared by all instances, with 60 seconds each || 180000 || 1% || entries
field: Live entries if only the high-risk routes used that store, at 40 requests a second || 2400 || 1% || entries

hint: One instance of the six has seen the proof. A replay fails only when it lands there.
hint: As long as none of her replays has been accepted, still only one instance knows the proof. All three fail with the chance (1/6)³.
why: With more instances, memory per instance protects less and less, so it is a filter and not a guarantee. A shared store would fix it and put a new dependency on every request. A server nonce on the few routes that matter buys most of the safety for a fraction of that, which is what WorkSphere chose.

## code | billing | Bind a token to a certificate, behind a proxy
see: mtls

Service-to-service tokens are bound to a client certificate: `cnf['x5t#S256']` is the Base64URL SHA-256 hash of the certificate's bytes. Some calls reach billing directly, and some come through a proxy that ends the TLS connection. The proxy passes the certificate of its own client along in the header `x-client-cert`, in Base64.

- `forward(headers, clientCert)` runs at the proxy. It returns the headers for billing: everything the client sent, except that nobody but the proxy may set `x-client-cert`. Header names can be written in any mix of upper and lower case. Without a client certificate there is no such header.
- `accept(conn, token)` runs at billing and returns `200` or `401`. `conn.peerCert` is the certificate that the other end of this TLS connection has proved to own, or `null`. Believe the header only when that other end is the proxy, whose certificate is `PROXY_CERT`.

```ts setup
type Headers_ = Record<string, string>;
interface Conn { peerCert: Uint8Array<ArrayBuffer> | null; headers: Headers_ }
interface Token { cnf?: { 'x5t#S256'?: string } }
const der = (text: string) => new TextEncoder().encode(text);
const PROXY_CERT = der('certificate of the proxy');
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const toBase64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const x5t = async (cert: Uint8Array<ArrayBuffer>) => toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', cert))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
```

```ts starter
function forward(headers: Headers_, clientCert: Uint8Array<ArrayBuffer> | null): Headers_ {
  return { 'x-client-cert': clientCert ? toBase64(clientCert) : '', ...headers };
}

async function accept(conn: Conn, token: Token): Promise<200 | 401> {
  const cert = conn.headers['x-client-cert'] ? fromBase64(conn.headers['x-client-cert']) : conn.peerCert;
  return cert && await x5t(cert) === token.cnf?.['x5t#S256'] ? 200 : 401;
}
```

```ts tests
const gateway = der('certificate of the gateway');
const search = der('certificate of the search service');
const bound = async (cert: Uint8Array<ArrayBuffer>): Promise<Token> => ({ cnf: { 'x5t#S256': await x5t(cert) } });
test('the gateway calls directly', async () => {
  assert.equal(await accept({ peerCert: gateway, headers: {} }, await bound(gateway)), 200);
});
test('search found the gateway\'s token in a debug log', async () => {
  assert.equal(await accept({ peerCert: search, headers: {} }, await bound(gateway)), 401, 'a genuine peer with somebody else\'s token');
});
test('through the proxy, the certificate arrives in the header', async () => {
  const conn = { peerCert: PROXY_CERT, headers: forward({ accept: 'application/json' }, gateway) };
  assert.equal(conn.headers.accept, 'application/json', 'other headers are passed on');
  assert.equal(await accept(conn, await bound(gateway)), 200);
  assert.equal(await accept(conn, await bound(search)), 401, 'the header is compared like any certificate');
});
test('search goes around the proxy and writes the header itself', async () => {
  const headers = { 'x-client-cert': toBase64(gateway) };
  assert.equal(await accept({ peerCert: search, headers }, await bound(gateway)), 401, 'the gateway\'s certificate is public, so anyone can send it');
  assert.equal(await accept({ peerCert: null, headers }, await bound(gateway)), 401, 'the same over a connection without a client certificate');
});
test('search goes through the proxy and brings a header of its own', async () => {
  for (const name of ['x-client-cert', 'X-Client-Cert', 'X-CLIENT-CERT']) {
    const headers = forward({ [name]: toBase64(gateway) }, search);
    assert.deepEqual(Object.entries(headers).filter(([k]) => k.toLowerCase() === 'x-client-cert').map(([, v]) => v), [toBase64(search)], `${name} from the client must be removed`);
    const none = forward({ [name]: toBase64(gateway) }, null);
    assert.ok(!Object.keys(none).some((k) => k.toLowerCase() === 'x-client-cert'), `${name}, sent by a client without a certificate`);
  }
});
test('no binding and no certificate mean no access', async () => {
  assert.equal(await accept({ peerCert: gateway, headers: {} }, {}), 401, 'a token without cnf');
  assert.equal(await accept({ peerCert: PROXY_CERT, headers: {} }, await bound(PROXY_CERT)), 401, 'the proxy forwarded no certificate, and its own does not count as the client\'s');
});
```

```ts solution
function forward(headers: Headers_, clientCert: Uint8Array<ArrayBuffer> | null): Headers_ {
  const kept = Object.entries(headers).filter(([name]) => name.toLowerCase() !== 'x-client-cert');
  return { ...Object.fromEntries(kept), ...(clientCert && { 'x-client-cert': toBase64(clientCert) }) };
}

async function accept(conn: Conn, token: Token): Promise<200 | 401> {
  const expected = token.cnf?.['x5t#S256'];
  if (!expected || !conn.peerCert) return 401;
  let cert: Uint8Array<ArrayBuffer> = conn.peerCert;
  if (sameBytes(cert, PROXY_CERT)) {
    const forwarded = conn.headers['x-client-cert'];
    if (!forwarded) return 401;
    cert = fromBase64(forwarded);
  }
  return await x5t(cert) === expected ? 200 : 401;
}
```

```ts wrong | Believes the header from anyone who sends it
function forward(headers: Headers_, clientCert: Uint8Array<ArrayBuffer> | null): Headers_ {
  const kept = Object.entries(headers).filter(([name]) => name.toLowerCase() !== 'x-client-cert');
  return { ...Object.fromEntries(kept), ...(clientCert && { 'x-client-cert': toBase64(clientCert) }) };
}
async function accept(conn: Conn, token: Token): Promise<200 | 401> {
  const header = conn.headers['x-client-cert'];
  const cert = header ? fromBase64(header) : conn.peerCert && !sameBytes(conn.peerCert, PROXY_CERT) ? conn.peerCert : null;
  return cert && token.cnf && await x5t(cert) === token.cnf['x5t#S256'] ? 200 : 401;
}
```

```ts wrong | Removes the header only when it is written in lower case
function forward(headers: Headers_, clientCert: Uint8Array<ArrayBuffer> | null): Headers_ {
  const { 'x-client-cert': _dropped, ...kept } = headers;
  return { ...kept, ...(clientCert && { 'x-client-cert': toBase64(clientCert) }) };
}
async function accept(conn: Conn, token: Token): Promise<200 | 401> {
  const expected = token.cnf?.['x5t#S256'];
  if (!expected || !conn.peerCert) return 401;
  if (!sameBytes(conn.peerCert, PROXY_CERT)) return await x5t(conn.peerCert) === expected ? 200 : 401;
  const header = conn.headers['x-client-cert'];
  return header && await x5t(fromBase64(header)) === expected ? 200 : 401;
}
```

hint: Decide first whose certificate you are looking for. A direct peer is judged by `peerCert`, and only the proxy may speak for somebody else.
hint: In the starter, the client's headers are spread after the proxy's own, so the client wins.
why: The comparison of hashes was right in every version. What broke was the question before it: where does this certificate come from? A certificate is public. It proves something only at the end of a TLS handshake, or in the word of a party that you have authenticated.
