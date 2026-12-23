---
title: Publish keys that only verify, and find the right one
minutes: 40
goal: Work out who can mint tokens in a design, publish a key set that leaks nothing, choose the key without trusting the token, and cache the set so that an attacker cannot make you fetch it at will.
---
Search and notifications are about to become services of their own, and each must check the tokens that the API checks today. You will answer Nina's question about the shared key first, and then build the three parts that replace it: the published set, the lookup by `kid`, and the cache.

## code | mint | Answer the auditor
see: shared-keys

A deployment is a list of keys. `heldBy` names every process that can read the key, build pipelines included. `acceptedBy` names every service that accepts a token made with it. A key pair appears as two entries, one `private` and one `public`.

Write two functions. Both return a sorted list without duplicates.

- `whoCanMint(keys, service)`: every process that can create a token which `service` accepts.
- `reach(keys, leaked)`: every service that would accept a forged token after an attacker reads the configuration of the process `leaked`.

```ts setup
interface Key { kind: 'shared' | 'private' | 'public'; heldBy: string[]; acceptedBy: string[] }
```

```ts starter
function whoCanMint(keys: Key[], service: string): string[] {
  return keys.filter((k) => k.acceptedBy.includes(service)).flatMap((k) => k.heldBy);
}

function reach(keys: Key[], leaked: string): string[] {
  return [];
}
```

```ts tests
const all = ['api', 'notifications', 'search'];
const oneSecret: Key[] = [{ kind: 'shared', heldBy: ['issuer', 'ci-pipeline', ...all], acceptedBy: all }];
const secretEach: Key[] = all.map((s) => ({ kind: 'shared', heldBy: ['issuer', s], acceptedBy: [s] }));
const keyPair: Key[] = [
  { kind: 'private', heldBy: ['issuer'], acceptedBy: all },
  { kind: 'public', heldBy: ['issuer', 'ci-pipeline', ...all], acceptedBy: all },
];
test('one shared key: everyone who reads it can mint, the pipeline too', () => {
  assert.deepEqual(whoCanMint(oneSecret, 'api'), ['api', 'ci-pipeline', 'issuer', 'notifications', 'search']);
  assert.deepEqual(reach(oneSecret, 'notifications'), all, 'after notifications leaks its environment');
});
test('one key per service: a leak stays in the service that leaked', () => {
  assert.deepEqual(whoCanMint(secretEach, 'api'), ['api', 'issuer']);
  assert.deepEqual(reach(secretEach, 'notifications'), ['notifications']);
  assert.deepEqual(reach(secretEach, 'issuer'), all, 'the issuer still holds every key');
});
test('a key pair: only the issuer can mint', () => {
  assert.deepEqual(whoCanMint(keyPair, 'api'), ['issuer'], 'a public key verifies and cannot sign');
  assert.deepEqual(reach(keyPair, 'notifications'), []);
  assert.deepEqual(reach(keyPair, 'issuer'), all, 'all of the risk now sits here');
});
test('a forgotten legacy key still counts', () => {
  const mixed: Key[] = [...keyPair, { kind: 'shared', heldBy: ['issuer', 'search'], acceptedBy: ['api', 'search'] }];
  assert.deepEqual(whoCanMint(mixed, 'api'), ['issuer', 'search']);
  assert.deepEqual(reach(mixed, 'search'), ['api', 'search']);
});
```

```ts solution
const unique = (names: string[]) => [...new Set(names)].sort();
const canMint = (key: Key) => key.kind !== 'public';

function whoCanMint(keys: Key[], service: string): string[] {
  return unique(keys.filter((k) => canMint(k) && k.acceptedBy.includes(service)).flatMap((k) => k.heldBy));
}

function reach(keys: Key[], leaked: string): string[] {
  return unique(keys.filter((k) => canMint(k) && k.heldBy.includes(leaked)).flatMap((k) => k.acceptedBy));
}
```

```ts wrong | Assumes a leaked service can only harm itself
const unique = (names: string[]) => [...new Set(names)].sort();
function whoCanMint(keys: Key[], service: string): string[] {
  return unique(keys.filter((k) => k.kind !== 'public' && k.acceptedBy.includes(service)).flatMap((k) => k.heldBy));
}
function reach(keys: Key[], leaked: string): string[] {
  return keys.some((k) => k.kind !== 'public' && k.heldBy.includes(leaked)) ? [leaked] : [];
}
```

```ts wrong | Counts holders of the public key as minters
const unique = (names: string[]) => [...new Set(names)].sort();
function whoCanMint(keys: Key[], service: string): string[] {
  return unique(keys.filter((k) => k.acceptedBy.includes(service)).flatMap((k) => k.heldBy));
}
function reach(keys: Key[], leaked: string): string[] {
  return unique(keys.filter((k) => k.heldBy.includes(leaked)).flatMap((k) => k.acceptedBy));
}
```

hint: Which of the three kinds can create a token? Filter on that first.
hint: `[...new Set(names)].sort()` removes duplicates and sorts.
why: "Who can create a credential that billing accepts?" is a real audit question. A key pair gives a one-word answer, and the last test shows why the old shared key must be removed from the API as well as from the diagram.

## code | publish | Publish the set without the secrets
see: jwk

`keys` comes from the issuer's own store, as JWKs with their private parts. Write `publish(keys)`, which returns the JWK Set for `/.well-known/jwks.json`.

Every asymmetric key appears with only its public members: `kty`, `kid`, `alg`, `use` set to `sig`, plus `crv`, `x`, `y` for `EC`, `crv`, `x` for `OKP`, and `n`, `e` for `RSA`. A symmetric key (`kty: "oct"`) never appears.

```ts setup
type Jwk = { kty: 'EC' | 'OKP' | 'RSA' | 'oct'; kid: string; alg: string } & Record<string, unknown>;
const ES256 = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
```

```ts starter
function publish(keys: Jwk[]): { keys: object[] } {
  return { keys: keys.map(({ d, ...rest }) => ({ ...rest, use: 'sig' })) };
}
```

```ts tests
const pair = crypto.subtle.generateKey(ES256, true, ['sign', 'verify']);
const stored = async (): Promise<Jwk> => ({ ...(await crypto.subtle.exportKey('jwk', (await pair).privateKey)), kty: 'EC', kid: 'ws-2026-10', alg: 'ES256' });
const rsa: Jwk = { kty: 'RSA', kid: 'legacy-rsa', alg: 'RS256', n: 'EXAMPLE-n', e: 'AQAB', d: 'EXAMPLE-d', p: 'EXAMPLE-p', q: 'EXAMPLE-q', dp: 'EXAMPLE-dp', dq: 'EXAMPLE-dq', qi: 'EXAMPLE-qi' };
const okp: Jwk = { kty: 'OKP', kid: 'ed-1', alg: 'Ed25519', crv: 'Ed25519', x: 'EXAMPLE-x', d: 'EXAMPLE-d' };
const hmac: Jwk = { kty: 'oct', kid: 'csrf-1', alg: 'HS256', k: 'EXAMPLE-shared-secret' };
test('a verifier can check a signature with the published key', async () => {
  const [jwk] = publish([await stored()]).keys;
  const data = new TextEncoder().encode('header.claims');
  const sig = await crypto.subtle.sign(ES256, (await pair).privateKey, data);
  const key = await crypto.subtle.importKey('jwk', jwk as JsonWebKey, ES256, false, ['verify']);
  assert.equal(await crypto.subtle.verify(ES256, key, sig, data), true);
});
test('an elliptic-curve key shows its public members and nothing else', async () => {
  const { x, y } = await stored();
  assert.deepEqual(publish([await stored()]).keys, [{ kty: 'EC', kid: 'ws-2026-10', alg: 'ES256', use: 'sig', crv: 'P-256', x, y }]);
});
test('an RSA key keeps n and e, and loses all six private numbers', () => {
  assert.deepEqual(publish([rsa]).keys, [{ kty: 'RSA', kid: 'legacy-rsa', alg: 'RS256', use: 'sig', n: 'EXAMPLE-n', e: 'AQAB' }]);
});
test('an Ed25519 key is published as crv and x', () => {
  assert.deepEqual(publish([okp]).keys, [{ kty: 'OKP', kid: 'ed-1', alg: 'Ed25519', use: 'sig', crv: 'Ed25519', x: 'EXAMPLE-x' }]);
});
test('the HMAC key for CSRF tokens is not in the set', () => {
  assert.deepEqual(publish([hmac]), { keys: [] }, 'an oct key is secret from end to end; keep the keys member, as RFC 7517 requires');
});
```

```ts solution
const PUBLIC = { EC: ['crv', 'x', 'y'], OKP: ['crv', 'x'], RSA: ['n', 'e'] };

function publish(keys: Jwk[]): { keys: object[] } {
  const out: object[] = [];
  for (const key of keys) {
    if (key.kty === 'oct') continue;
    const members = PUBLIC[key.kty].map((name) => [name, key[name]]);
    out.push({ kty: key.kty, kid: key.kid, alg: key.alg, use: 'sig', ...Object.fromEntries(members) });
  }
  return { keys: out };
}
```

```ts wrong | Lists what to remove and forgets that p and q give the RSA key away
function publish(keys: Jwk[]): { keys: object[] } {
  return { keys: keys.filter((k) => k.kty !== 'oct').map(({ d, ext, key_ops, ...rest }) => ({ ...rest, use: 'sig' })) };
}
```

```ts wrong | Publishes the shared key because it is a key like any other
const PUBLIC = { EC: ['crv', 'x', 'y'], OKP: ['crv', 'x'], RSA: ['n', 'e'], oct: ['k'] };
function publish(keys: Jwk[]): { keys: object[] } {
  return { keys: keys.map((key) => ({ kty: key.kty, kid: key.kid, alg: key.alg, use: 'sig', ...Object.fromEntries(PUBLIC[key.kty].map((n) => [n, key[n]])) })) };
}
```

hint: Copy the members you want. A list of members to delete is only right until someone adds a new kind of key.
hint: A key exported by Web Crypto also carries `key_ops: ["sign"]`. A verifier that copies it cannot import the key for `verify`.
why: Whoever holds `p` and `q` can compute `d`, so deleting `d` alone publishes the RSA private key to the whole internet. An allow list fails safe: a member nobody thought of stays home.

## code | pick | Choose the key, whatever the token suggests
see: jwks

The starter does what several real libraries once did. Repair `pickKey(header, trusted, allowed)`. `trusted` is the set from `id.worksphere.example` and `allowed` is the list of algorithms in your configuration. Return the key to verify with, or `null` when the token must be refused:

- `header.alg` must be in `allowed`.
- Exactly one trusted key must have the token's `kid`. Every WorkSphere token carries one.
- If that key has an `alg`, it must equal `header.alg`. If it has a `use`, it must be `sig`.
- Nothing else in the header has any influence.

```ts setup
interface Jwk { kty: string; kid?: string; alg?: string; use?: string; x?: string }
interface Header { alg: string; kid?: string; jku?: string; jwk?: Jwk }
```

```ts starter
function pickKey(header: Header, trusted: Jwk[], allowed: string[]): Jwk | null {
  if (header.jwk) return header.jwk;
  return trusted.find((k) => k.kid === header.kid) ?? trusted[0] ?? null;
}
```

```ts tests
const now: Jwk = { kty: 'EC', kid: 'ws-2026-10', alg: 'ES256', use: 'sig', x: 'EXAMPLE-1' };
const next: Jwk = { kty: 'EC', kid: 'ws-2027-01', alg: 'ES256', use: 'sig', x: 'EXAMPLE-2' };
const enc: Jwk = { kty: 'EC', kid: 'enc-1', use: 'enc', x: 'EXAMPLE-3' };
const plain: Jwk = { kty: 'EC', kid: 'plain-1', x: 'EXAMPLE-4' };
const evil: Jwk = { kty: 'EC', kid: 'ws-2026-10', alg: 'ES256', use: 'sig', x: 'EVIL' };
const set = [now, next, enc, plain];
test('an honest token gets the key it names', () => {
  assert.deepEqual(pickKey({ alg: 'ES256', kid: 'ws-2027-01' }, set, ['ES256']), next);
});
test('a key inside the token is never used', () => {
  assert.deepEqual(pickKey({ alg: 'ES256', kid: 'ws-2026-10', jwk: evil }, set, ['ES256']), now, 'the trusted key with this kid');
  assert.equal(pickKey({ alg: 'ES256', kid: 'evil-1', jwk: { ...evil, kid: 'evil-1' }, jku: 'https://keys.mallory.example/jwks.json' }, set, ['ES256']), null, 'no trusted key has this kid');
});
test('an unknown or missing kid is refused, not matched with some other key', () => {
  assert.equal(pickKey({ alg: 'ES256', kid: 'WS-2026-10' }, set, ['ES256']), null, 'a kid is case-sensitive');
  assert.equal(pickKey({ alg: 'ES256' }, set, ['ES256']), null);
  assert.equal(pickKey({ alg: 'ES256' }, [{ kty: 'EC', alg: 'ES256' }], ['ES256']), null, 'no kid in the token and none on the key is not a match');
});
test('the token cannot choose another algorithm', () => {
  assert.equal(pickKey({ alg: 'HS256', kid: 'plain-1' }, set, ['ES256']), null, 'HS256 is not in the configured list');
  assert.equal(pickKey({ alg: 'PS256', kid: 'ws-2026-10' }, set, ['ES256', 'PS256']), null, 'allowed in general, but not for this key');
});
test('an encryption key does not verify signatures', () => {
  assert.equal(pickKey({ alg: 'ES256', kid: 'enc-1' }, set, ['ES256']), null);
  assert.deepEqual(pickKey({ alg: 'ES256', kid: 'plain-1' }, set, ['ES256']), plain, 'alg and use are optional members of a JWK');
});
test('two keys with one kid are a mistake, not a choice', () => {
  assert.equal(pickKey({ alg: 'ES256', kid: 'ws-2026-10' }, [now, { ...next, kid: 'ws-2026-10' }], ['ES256']), null);
});
```

```ts solution
function pickKey(header: Header, trusted: Jwk[], allowed: string[]): Jwk | null {
  if (!allowed.includes(header.alg) || !header.kid) return null;
  const named = trusted.filter((k) => k.kid === header.kid);
  if (named.length !== 1) return null;
  const [key] = named;
  if (key.alg !== undefined && key.alg !== header.alg) return null;
  if (key.use !== undefined && key.use !== 'sig') return null;
  return key;
}
```

```ts wrong | Uses the key in the token when the kid is unknown
function pickKey(header: Header, trusted: Jwk[], allowed: string[]): Jwk | null {
  if (!allowed.includes(header.alg) || !header.kid) return null;
  const key = trusted.find((k) => k.kid === header.kid) ?? header.jwk ?? null;
  if (!key || (key.alg && key.alg !== header.alg) || (key.use && key.use !== 'sig')) return null;
  return trusted.filter((k) => k.kid === header.kid).length > 1 ? null : key;
}
```

```ts wrong | Leaves the algorithm to the token and the key
function pickKey(header: Header, trusted: Jwk[], allowed: string[]): Jwk | null {
  const named = trusted.filter((k) => header.kid !== undefined && k.kid === header.kid);
  if (named.length !== 1) return null;
  const [key] = named;
  return (key.alg && key.alg !== header.alg) || (key.use && key.use !== 'sig') ? null : key;
}
```

hint: Start from the trusted set and filter it. `header.jwk` and `header.jku` should not appear in your code at all.
hint: `undefined === undefined` is true, so handle a missing `kid` before you compare.
why: A signature check answers "was this signed with that key?". If the token chooses the key, the answer is always yes and means nothing. All the trust sits in where the set came from.

## code | cache | Survive a rotation and a flood
see: caching

Write the class `KeyCache`. `find(kid, now)` returns the key with that `kid`, or `null`. `fetchSet()` downloads the current set and takes a moment, so it returns a promise. Times are in milliseconds.

- Download when nothing is cached, or when the set was downloaded `maxAge` ago or longer. The new set replaces the old one.
- For an unknown `kid`, download once more, but only if the last download was `cooldown` ago or longer.
- Requests that need a download at the same moment share one.

```ts setup
interface Jwk { kid: string }
const SECOND = 1000;
const MINUTE = 60 * SECOND;
```

```ts starter
class KeyCache {
  constructor(private fetchSet: () => Promise<Jwk[]>, private maxAge = 10 * MINUTE, private cooldown = 30 * SECOND) {}

  async find(kid: string, now: number): Promise<Jwk | null> {
    const set = await this.fetchSet(); // the identity provider is now part of every API call
    return set.find((k) => k.kid === kid) ?? null;
  }
}
```

```ts tests
function idp(...kids: string[]) {
  const state = { kids, fetches: 0 };
  const cache = new KeyCache(async () => { state.fetches += 1; const now = state.kids.map((kid) => ({ kid })); await null; return now; });
  return { state, cache };
}
test('ten minutes of ordinary traffic cost one download', async () => {
  const { state, cache } = idp('ws-2026-10');
  for (let t = 0; t < 10 * MINUTE; t += SECOND) assert.equal((await cache.find('ws-2026-10', t))?.kid, 'ws-2026-10');
  assert.equal(state.fetches, 1, 'downloads in the first ten minutes');
  await cache.find('ws-2026-10', 10 * MINUTE);
  assert.equal(state.fetches, 2, 'downloads once the set is ten minutes old');
});
test('a key that appears four minutes later is found at the price of one download', async () => {
  const { state, cache } = idp('ws-2026-10');
  await cache.find('ws-2026-10', 0);
  state.kids = ['ws-2026-10', 'ws-2027-01'];
  assert.equal((await cache.find('ws-2027-01', 4 * MINUTE))?.kid, 'ws-2027-01');
  assert.equal(state.fetches, 2);
});
test('Eve sends an invented kid every second for five minutes', async () => {
  const { state, cache } = idp('ws-2026-10');
  await cache.find('ws-2026-10', 0);
  for (let i = 1; i <= 300; i += 1) assert.equal(await cache.find(`evil-${i}`, i * SECOND), null);
  assert.ok(state.fetches <= 11, `${state.fetches} downloads; one every 30 seconds is the limit`);
});
test('a removed key stops working once the set is too old', async () => {
  const { state, cache } = idp('ws-2026-10', 'ws-2027-01');
  await cache.find('ws-2026-10', 0);
  state.kids = ['ws-2027-01'];
  assert.equal(await cache.find('ws-2026-10', 11 * MINUTE), null, 'the old key was withdrawn; the new set must replace the old one');
});
test('100 requests right after a deploy share one download', async () => {
  const { state, cache } = idp('ws-2026-10');
  const found = await Promise.all(Array.from({ length: 100 }, () => cache.find('ws-2026-10', 0)));
  assert.ok(found.every((k) => k?.kid === 'ws-2026-10'), 'every request gets its key');
  assert.equal(state.fetches, 1, 'downloads for 100 simultaneous requests');
});
```

```ts solution
class KeyCache {
  private set: Jwk[] = [];
  private fetchedAt = -Infinity;
  private running: Promise<void> | null = null;

  constructor(private fetchSet: () => Promise<Jwk[]>, private maxAge = 10 * MINUTE, private cooldown = 30 * SECOND) {}

  private refresh(now: number): Promise<void> {
    this.running ??= this.fetchSet()
      .then((set) => { this.set = set; this.fetchedAt = now; })
      .finally(() => { this.running = null; });
    return this.running;
  }

  async find(kid: string, now: number): Promise<Jwk | null> {
    if (now - this.fetchedAt >= this.maxAge) await this.refresh(now);
    let key = this.set.find((k) => k.kid === kid);
    if (!key && now - this.fetchedAt >= this.cooldown) {
      await this.refresh(now);
      key = this.set.find((k) => k.kid === kid);
    }
    return key ?? null;
  }
}
```

```ts wrong | Downloads for every unknown kid, so Eve decides how often you call the issuer
class KeyCache {
  private set: Jwk[] = [];
  private at = -Infinity;
  private running: Promise<void> | null = null;
  constructor(private fetchSet: () => Promise<Jwk[]>, private maxAge = 10 * MINUTE, private cooldown = 30 * SECOND) {}
  async find(kid: string, now: number): Promise<Jwk | null> {
    if (now - this.at >= this.maxAge || !this.set.some((k) => k.kid === kid)) {
      this.running ??= this.fetchSet().then((s) => { this.set = s; this.at = now; }).finally(() => { this.running = null; });
      await this.running;
    }
    return this.set.find((k) => k.kid === kid) ?? null;
  }
}
```

```ts wrong | Refetches only for unknown kids, so a withdrawn key is trusted forever
class KeyCache {
  private set: Jwk[] = [];
  private at = -Infinity;
  private running: Promise<void> | null = null;
  constructor(private fetchSet: () => Promise<Jwk[]>, private maxAge = 10 * MINUTE, private cooldown = 30 * SECOND) {}
  async find(kid: string, now: number): Promise<Jwk | null> {
    if (!this.set.some((k) => k.kid === kid) && now - this.at >= this.cooldown) {
      this.running ??= this.fetchSet().then((s) => { this.set = s; this.at = now; }).finally(() => { this.running = null; });
      await this.running;
    }
    return this.set.find((k) => k.kid === kid) ?? null;
  }
}
```

hint: Remember three things: the set, when it was downloaded, and the download that is running now, if any.
hint: Start `fetchedAt` at `-Infinity`. An empty cache is then just a very old one.
hint: `this.running ??= this.fetchSet()…` starts a download only when none is running. Clear it when the download ends.
why: The two limits answer two different people. The maximum age protects you from a key the issuer has withdrawn, and the cooldown protects the issuer from Eve. The price is the one the chapter's last question describes: a new key used too soon after publication is refused for up to 30 seconds.
