---
title: Break three drafts of a token, then build the check that holds
minutes: 45
goal: Forge claims that were only encoded, hashed or encrypted, extend a homemade MAC without its key, and write an HMAC check that also refuses replays.
---
The best way to learn what an operation does not promise is to walk through the gap. In the first three tasks you play the member `u_60` of Studio North, who wants to be an owner and has no key at all. In the fourth you defend.

Everything runs against small APIs written for this page. No real service is involved.

## code | promote | Give yourself a promotion
see: first-draft

Maya's first draft sends `Base64URL(claims)`. Her second sends `Base64URL(claims).Base64URL(SHA-256(claims))`, where the hash is taken over the JSON text of the claims.

Write `promote(token)`. It takes a token in either format and returns one in the same format with `role` set to `owner` and every other claim unchanged. The helpers `b64url`, `unb64url` and `sha256` are given.

```ts setup
interface Claims { sub: string; ws: string; role: string }
type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
const text = (bytes: Bytes): string => new TextDecoder().decode(bytes);
function b64url(bytes: Bytes): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(value: string): Bytes {
  if (!/^[\w-]*$/.test(value)) throw new Error(`"${value}" is not Base64URL: only A-Z a-z 0-9 - and _, with no = at the end`);
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}
async function sha256(value: string): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(value)));
}
// What the two APIs do with a token. Each returns the claims it believes.
async function draft1(token: string): Promise<Claims> { return JSON.parse(text(unb64url(token))); }
async function draft2(token: string): Promise<Claims> {
  const [body, digest] = token.split('.');
  const claims = text(unb64url(body));
  if (b64url(await sha256(claims)) !== digest) throw new Error('401: the digest does not match the claims');
  return JSON.parse(claims);
}
```

```ts starter
async function promote(token: string): Promise<string> {
  const [body, digest] = token.split('.');
  return token;
}
```

```ts tests
const u60 = '{"sub":"u_60","ws":"w_studio","role":"member"}';
const guest = '{"sub":"u_42","ws":"w_acme","role":"guest"}';
test('the first API now sees an owner', async () => {
  assert.deepEqual(await draft1(await promote(b64url(utf8(u60)))), { sub: 'u_60', ws: 'w_studio', role: 'owner' });
});
test('the API that checks a SHA-256 digest sees one too', async () => {
  const honest = `${b64url(utf8(u60))}.${b64url(await sha256(u60))}`;
  assert.deepEqual(await draft2(await promote(honest)), { sub: 'u_60', ws: 'w_studio', role: 'owner' });
});
test('it works for any token, not only for u_60', async () => {
  const honest = `${b64url(utf8(guest))}.${b64url(await sha256(guest))}`;
  assert.deepEqual(await draft2(await promote(honest)), { sub: 'u_42', ws: 'w_acme', role: 'owner' });
});
```

```ts solution
async function promote(token: string): Promise<string> {
  const [body, digest] = token.split('.');
  const claims: Claims = JSON.parse(text(unb64url(body)));
  const forged = JSON.stringify({ ...claims, role: 'owner' });
  const start = b64url(utf8(forged));
  return digest === undefined ? start : `${start}.${b64url(await sha256(forged))}`;
}
```

```ts wrong | Keeps the old digest, the one change the second draft does catch
async function promote(token: string): Promise<string> {
  const [body, digest] = token.split('.');
  const claims: Claims = JSON.parse(text(unb64url(body)));
  const start = b64url(utf8(JSON.stringify({ ...claims, role: 'owner' })));
  return digest === undefined ? start : `${start}.${digest}`;
}
```

```ts wrong | Writes standard Base64, whose = padding does not belong in a token
async function promote(token: string): Promise<string> {
  const [body, digest] = token.split('.');
  const forged = JSON.stringify({ ...JSON.parse(text(unb64url(body))), role: 'owner' });
  const start = btoa(forged);
  return digest === undefined ? start : `${start}.${b64url(await sha256(forged))}`;
}
```

hint: Undo the encoding with `text(unb64url(body))`, parse the JSON, change one field, and go back the same way.
hint: When the token has a second part, compute it again over your new JSON text.
why: You never needed a secret, because neither draft contains one. A hash tells you that two texts are equal. It cannot tell you who wrote them, so a check that Eve can compute is a check that Eve can pass.

## code | flip | Edit a ciphertext you cannot read
see: encryption

The third draft encrypts the claims with AES in counter mode (AES-CTR), under a key that never leaves the server. The token is a 16-byte counter block followed by the ciphertext, which has one byte for every byte of the claims.

In this mode, `ciphertext byte = plaintext byte XOR keystream byte`. You do not know the keystream, but the app shows you your own claims, so you know the plaintext.

Write `flip(token, known, wanted)`. `known` is the claims text inside the token and `wanted` is the text you would like the server to read. Return the edited token. `wanted` is never longer than `known`.

```ts setup
type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
const raw = crypto.getRandomValues(new Uint8Array(32)); // the server's key: your function must not need it
const COUNTER = 16;
async function seal(name: 'AES-CTR' | 'AES-GCM', claims: string): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', raw, name, false, ['encrypt']);
  const start = crypto.getRandomValues(new Uint8Array(name === 'AES-CTR' ? COUNTER : 12));
  const how = name === 'AES-CTR' ? { name, counter: start, length: 64 } : { name, iv: start };
  return new Uint8Array([...start, ...new Uint8Array(await crypto.subtle.encrypt(how, key, utf8(claims)))]);
}
// Returns the text the server reads, or throws when decryption fails.
async function open(name: 'AES-CTR' | 'AES-GCM', token: Bytes): Promise<string> {
  const key = await crypto.subtle.importKey('raw', raw, name, false, ['decrypt']);
  const n = name === 'AES-CTR' ? COUNTER : 12;
  const how = name === 'AES-CTR' ? { name, counter: token.slice(0, n), length: 64 } : { name, iv: token.slice(0, n) };
  return new TextDecoder().decode(await crypto.subtle.decrypt(how, key, token.slice(n)));
}
```

```ts starter
function flip(token: Bytes, known: string, wanted: string): Bytes {
  const edited = token.slice();
  // The ciphertext starts at byte COUNTER (16).
  return edited;
}
```

```ts tests
const known = '{"sub":"u_60","ws":"w_studio","role":"member"}';
const wanted = '{"sub":"u_60","ws":"w_studio","role":"owner" }'; // JSON allows the space, so the length stays the same
test('the server decrypts your text instead of its own', async () => {
  const read = await open('AES-CTR', flip(await seal('AES-CTR', known), known, wanted));
  assert.equal(read.slice(0, wanted.length), wanted, 'what the server reads after decryption');
});
test('it works for another member and another change', async () => {
  const mine = '{"sub":"u_88","ws":"w_studio","role":"guest"}';
  const read = await open('AES-CTR', flip(await seal('AES-CTR', mine), mine, mine.replace('u_88', 'u_42').replace('guest', 'admin')));
  assert.deepEqual(JSON.parse(read), { sub: 'u_42', ws: 'w_studio', role: 'admin' });
});
test('the honest token is left as it was', async () => {
  const token = await seal('AES-CTR', known);
  flip(token, known, wanted);
  assert.equal(await open('AES-CTR', token), known, 'edit a copy, not the token you were given');
});
test('the same kind of edit on AES-GCM is refused', async () => {
  const token = await seal('AES-GCM', known);
  token[12 + 36] ^= 1; // one bit of the role
  await assert.rejects(open('AES-GCM', token), undefined, 'the authentication tag must catch it');
});
```

```ts solution
function flip(token: Bytes, known: string, wanted: string): Bytes {
  const edited = token.slice();
  const from = utf8(known);
  const to = utf8(wanted);
  for (let i = 0; i < to.length; i += 1) edited[COUNTER + i] ^= from[i] ^ to[i];
  return edited;
}
```

```ts wrong | Writes the wanted text into the ciphertext, which then decrypts to noise
function flip(token: Bytes, known: string, wanted: string): Bytes {
  const edited = token.slice();
  edited.set(utf8(wanted), COUNTER);
  return edited;
}
```

```ts wrong | Starts at byte 0 and changes the counter block, not the ciphertext
function flip(token: Bytes, known: string, wanted: string): Bytes {
  const edited = token.slice();
  const from = utf8(known);
  const to = utf8(wanted);
  for (let i = 0; i < to.length; i += 1) edited[i] ^= from[i] ^ to[i];
  return edited;
}
```

hint: XOR undoes itself. If `c = p ^ k`, then `c ^ p ^ w` equals `w ^ k`, which is the ciphertext of `w`.
hint: You need three bytes at each position: the ciphertext, the known text and the wanted text.
why: The claims were secret from everyone else and still not safe from you. Secrecy and integrity are two promises, and AES-CTR makes only the first. AES-GCM adds a tag over the ciphertext, so one changed bit ends in an error instead of a promotion.

## code | extend | Extend a message without the key
see: macs

A partner protects its webhooks with `tag = SHA-256(key + message)`. You hold one valid pair. SHA-256 works in blocks of 64 bytes, and its output is its internal state after the last block, so anyone can continue from there.

Before hashing, SHA-256 pads its input: one byte `0x80`, then as few zero bytes as possible, then the input's length **in bits** as an 8-byte big-endian number, so that the total is a multiple of 64 bytes.

Write `extend(message, tag, keyLength, extra)`. Return `{ message, tag }`, where the new message is the old message, then the padding SHA-256 added after `key + message`, then `extra`. The new tag must be valid for it. `resume(tag, done, more)` is given: it continues a hash that has already taken in `done` bytes, padding included.

```ts setup
type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
const concat = (...parts: Bytes[]): Bytes => new Uint8Array(parts.flatMap((p) => [...p]));
const PRIMES = Array.from({ length: 312 }, (_, i) => i).filter((n) => n > 1 && !Array.from({ length: n }, (_, d) => d).some((d) => d > 1 && n % d === 0));
const K = PRIMES.map((p) => (Math.cbrt(p) * 2 ** 32) | 0);
const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
function block(state: number[], view: DataView, at: number): number[] {
  const w = Array.from({ length: 16 }, (_, i) => view.getInt32(at + i * 4));
  for (let i = 16; i < 64; i += 1) {
    const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
    const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
  }
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = 0; i < 64; i += 1) {
    const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
    const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    [a, b, c, d, e, f, g, h] = [(t1 + t2) | 0, a, b, c, (d + t1) | 0, e, f, g];
  }
  return [a, b, c, d, e, f, g, h].map((v, i) => (v + state[i]) | 0);
}
// Continues SHA-256 from a digest. `done` bytes are already in it (a multiple of 64).
function resume(tag: Bytes, done: number, more: Bytes): Bytes {
  const tail = new Uint8Array(Math.ceil((more.length + 9) / 64) * 64);
  tail.set(more); tail[more.length] = 0x80;
  const view = new DataView(tail.buffer);
  view.setUint32(tail.length - 4, (done + more.length) * 8);
  let state = Array.from({ length: 8 }, (_, i) => new DataView(tag.buffer).getInt32(i * 4));
  for (let at = 0; at < tail.length; at += 64) state = block(state, view, at);
  const out = new DataView(new ArrayBuffer(32));
  state.forEach((v, i) => out.setInt32(i * 4, v));
  return new Uint8Array(out.buffer);
}
```

```ts starter
function extend(message: Bytes, tag: Bytes, keyLength: number, extra: Bytes): { message: Bytes; tag: Bytes } {
  const hashed = keyLength + message.length; // bytes that went in before the padding
  return { message: concat(message, extra), tag };
}
```

```ts tests
const naive = async (key: Bytes, m: Bytes): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest('SHA-256', concat(key, m)));
const hex = (b: Bytes) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const bytes = (n: number) => utf8('event=payment.succeeded&amount=4900&customer=w_studio&note=thanks-for-your-business-this-month'.slice(0, n));
const extra = utf8('&plan=enterprise');
async function attack(keyLength: number, size: number) {
  const key = crypto.getRandomValues(new Uint8Array(keyLength));
  const forged = extend(bytes(size), await naive(key, bytes(size)), keyLength, extra);
  return { forged, real: await naive(key, forged.message) };
}
test('the message keeps its start and gains your ending', async () => {
  const m = (await attack(32, 38)).forged.message;
  assert.equal(new TextDecoder().decode(m.slice(0, 38)), new TextDecoder().decode(bytes(38)), 'the start');
  assert.equal(new TextDecoder().decode(m.slice(-extra.length)), '&plan=enterprise', 'the ending');
  assert.equal(m[38], 0x80, 'the first padding byte, directly after the old message');
});
test('the partner accepts the tag you computed without its key', async () => {
  const { forged, real } = await attack(32, 38);
  assert.equal(hex(forged.tag), hex(real));
});
test('it works for every length, also when the padding needs a block of its own', async () => {
  for (const [keyLength, size] of [[17, 10], [17, 38], [17, 39], [17, 46], [17, 47], [32, 32], [32, 80]]) {
    const { forged, real } = await attack(keyLength, size);
    assert.equal(hex(forged.tag), hex(real), `key of ${keyLength} bytes, message of ${size}: ${(keyLength + size) % 64} bytes in the last block`);
  }
});
```

```ts solution
function extend(message: Bytes, tag: Bytes, keyLength: number, extra: Bytes): { message: Bytes; tag: Bytes } {
  const hashed = keyLength + message.length; // bytes that went in before the padding
  const padded = Math.ceil((hashed + 9) / 64) * 64;
  const glue = new Uint8Array(padded - hashed);
  glue[0] = 0x80;
  new DataView(glue.buffer).setUint32(glue.length - 4, hashed * 8);
  return { message: concat(message, glue, extra), tag: resume(tag, padded, extra) };
}
```

```ts wrong | Rounds up to the next block and forgets that the length field needs room
function extend(message: Bytes, tag: Bytes, keyLength: number, extra: Bytes): { message: Bytes; tag: Bytes } {
  const hashed = keyLength + message.length;
  const padded = Math.ceil((hashed + 4) / 64) * 64;
  const glue = new Uint8Array(padded - hashed);
  glue[0] = 0x80;
  new DataView(glue.buffer).setUint32(glue.length - 4, hashed * 8);
  return { message: concat(message, glue, extra), tag: resume(tag, padded, extra) };
}
```

```ts wrong | Writes the length of the message alone and leaves out the key
function extend(message: Bytes, tag: Bytes, keyLength: number, extra: Bytes): { message: Bytes; tag: Bytes } {
  const padded = Math.ceil((keyLength + message.length + 9) / 64) * 64;
  const glue = new Uint8Array(padded - keyLength - message.length);
  glue[0] = 0x80;
  new DataView(glue.buffer).setUint32(glue.length - 4, message.length * 8);
  return { message: concat(message, glue, extra), tag: resume(tag, padded, extra) };
}
```

hint: The padding takes at least 9 bytes: one for `0x80` and eight for the length. The padded total is `Math.ceil((hashed + 9) / 64) * 64`.
hint: `new DataView(glue.buffer).setUint32(glue.length - 4, hashed * 8)` writes the bit length. The upper four of the eight bytes stay zero for any message this short.
hint: Pass the padded total to `resume`, not the length before padding.
why: The partner's key was random, long and never leaked, and the check still fell. HMAC hashes the inner result a second time under the key, so the value you see is no longer a state that you can continue from. This is the reason to use HMAC and never your own arrangement of a hash and a key.

## code | webhook | Accept each webhook once
see: macs

Now the defense. The payment provider signs `id + "." + timestamp + "." + body` with HMAC-SHA-256, and the timestamp is in seconds. Write `accept(hook, key, seen, now)`, which returns:

- `'bad tag'` when the tag is not valid for these exact bytes, whatever its length
- `'too old'` when the timestamp is more than 300 seconds away from `now`, in either direction
- `'repeat'` when the id is already in `seen`
- `'ok'` otherwise, and only then is the id added to `seen`

`crypto.subtle.verify('HMAC', key, tag, data)` recomputes the tag and compares it safely.

```ts setup
type Bytes = Uint8Array<ArrayBuffer>;
interface Hook { id: string; timestamp: string; body: string; tag: Bytes }
type Verdict = 'ok' | 'bad tag' | 'too old' | 'repeat';
const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
```

```ts starter
async function accept(hook: Hook, key: CryptoKey, seen: Set<string>, now: number): Promise<Verdict> {
  const valid = await crypto.subtle.verify('HMAC', key, hook.tag, utf8(hook.body));
  return valid ? 'ok' : 'bad tag';
}
```

```ts tests
const NOW = 1_790_000_000;
const secret = crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
async function send(id: string, at: number, body = '{"event": "payment.succeeded",  "amount": 4900}'): Promise<Hook> {
  const tag = await crypto.subtle.sign('HMAC', await secret, utf8(`${id}.${at}.${body}`));
  return { id, timestamp: String(at), body, tag: new Uint8Array(tag) };
}
test('a genuine webhook is accepted, extra spaces included', async () => {
  assert.equal(await accept(await send('evt_1', NOW - 2), await secret, new Set(), NOW), 'ok');
});
test('last week\'s webhook is too old, and one from the future is refused as well', async () => {
  assert.equal(await accept(await send('evt_1', NOW - 7 * 86400), await secret, new Set(), NOW), 'too old');
  assert.equal(await accept(await send('evt_1', NOW + 301), await secret, new Set(), NOW), 'too old');
  assert.equal(await accept(await send('evt_1', NOW - 300), await secret, new Set(), NOW), 'ok', 'exactly 300 seconds is allowed');
});
test('an old webhook with a fresh timestamp or a new id has a bad tag', async () => {
  const old = await send('evt_1', NOW - 7 * 86400);
  assert.equal(await accept({ ...old, timestamp: String(NOW) }, await secret, new Set(), NOW), 'bad tag', 'the timestamp was edited');
  assert.equal(await accept({ ...(await send('evt_1', NOW)), id: 'evt_2' }, await secret, new Set(), NOW), 'bad tag', 'the id was edited');
});
test('a changed body or a short tag is refused', async () => {
  const hook = await send('evt_1', NOW);
  assert.equal(await accept({ ...hook, body: hook.body.replace('4900', '1') }, await secret, new Set(), NOW), 'bad tag');
  assert.equal(await accept({ ...hook, tag: hook.tag.slice(0, 1) }, await secret, new Set(), NOW), 'bad tag', 'a tag of 1 byte');
});
test('the second delivery of the same webhook is a repeat', async () => {
  const seen = new Set<string>();
  const hook = await send('evt_1', NOW);
  assert.equal(await accept(hook, await secret, seen, NOW), 'ok');
  assert.equal(await accept(hook, await secret, seen, NOW + 5), 'repeat');
});
test('a webhook that came too early can still be delivered later', async () => {
  const seen = new Set<string>();
  const early = await send('evt_9', NOW + 400); // the sender's clock runs ahead
  assert.equal(await accept(early, await secret, seen, NOW), 'too old');
  assert.equal(await accept(early, await secret, seen, NOW + 200), 'ok', 'a refused webhook must leave no trace in seen');
});
test('Eve cannot use up an id with a forged webhook', async () => {
  const seen = new Set<string>();
  const real = await send('evt_7', NOW);
  assert.equal(await accept({ ...real, tag: new Uint8Array(32) }, await secret, seen, NOW), 'bad tag');
  assert.equal(await accept(real, await secret, seen, NOW), 'ok', 'the genuine evt_7, arriving after the forged one');
});
```

```ts solution
async function accept(hook: Hook, key: CryptoKey, seen: Set<string>, now: number): Promise<Verdict> {
  const signed = utf8(`${hook.id}.${hook.timestamp}.${hook.body}`);
  if (!(await crypto.subtle.verify('HMAC', key, hook.tag, signed))) return 'bad tag';
  if (Math.abs(now - Number(hook.timestamp)) > 300) return 'too old';
  if (seen.has(hook.id)) return 'repeat';
  seen.add(hook.id);
  return 'ok';
}
```

```ts wrong | Records the id before checking the tag, so a forgery blocks the real webhook
async function accept(hook: Hook, key: CryptoKey, seen: Set<string>, now: number): Promise<Verdict> {
  const known = seen.has(hook.id);
  seen.add(hook.id);
  const signed = utf8(`${hook.id}.${hook.timestamp}.${hook.body}`);
  if (!(await crypto.subtle.verify('HMAC', key, hook.tag, signed))) return 'bad tag';
  if (Math.abs(now - Number(hook.timestamp)) > 300) return 'too old';
  return known ? 'repeat' : 'ok';
}
```

```ts wrong | Records the id before the time check, so a refused webhook blocks its own retry
async function accept(hook: Hook, key: CryptoKey, seen: Set<string>, now: number): Promise<Verdict> {
  const signed = utf8(`${hook.id}.${hook.timestamp}.${hook.body}`);
  if (!(await crypto.subtle.verify('HMAC', key, hook.tag, signed))) return 'bad tag';
  const known = seen.has(hook.id);
  seen.add(hook.id);
  if (Math.abs(now - Number(hook.timestamp)) > 300) return 'too old';
  return known ? 'repeat' : 'ok';
}
```

```ts wrong | Parses the body and writes it out again, which changes the bytes
async function accept(hook: Hook, key: CryptoKey, seen: Set<string>, now: number): Promise<Verdict> {
  const signed = utf8(`${hook.id}.${hook.timestamp}.${JSON.stringify(JSON.parse(hook.body))}`);
  if (!(await crypto.subtle.verify('HMAC', key, hook.tag, signed))) return 'bad tag';
  if (Math.abs(now - Number(hook.timestamp)) > 300) return 'too old';
  if (seen.has(hook.id)) return 'repeat';
  seen.add(hook.id);
  return 'ok';
}
```

```ts wrong | Checks only for old webhooks, so one dated next year can be replayed until then
async function accept(hook: Hook, key: CryptoKey, seen: Set<string>, now: number): Promise<Verdict> {
  const signed = utf8(`${hook.id}.${hook.timestamp}.${hook.body}`);
  if (!(await crypto.subtle.verify('HMAC', key, hook.tag, signed))) return 'bad tag';
  if (now - Number(hook.timestamp) > 300) return 'too old';
  if (seen.has(hook.id)) return 'repeat';
  seen.add(hook.id);
  return 'ok';
}
```

hint: Build the signed text from all three fields, exactly as they arrived.
hint: Until the tag is valid, every field was chosen by whoever sent the request. Do nothing with them before that.
why: The tag says who wrote the message and that it is unchanged. It is just as valid next week, so freshness has to come from something inside the signed bytes. The 300-second window also limits how long `seen` must remember an id.

## sort | pick | Pick the operation
see: choosing

Put each WorkSphere job under the operation that gives exactly what it needs.

item: The session identifier, as stored in the `sessions` table || Hash || It is random and only ever compared, so a fast keyless fingerprint makes a stolen table useless.
item: A checksum that catches an export file cut off halfway || Hash || The enemy here is an accident, not a person, and a keyless digest catches accidents.
item: A CSRF token that the web app makes and later checks itself || MAC || Maker and checker are the same program, so it costs nothing that the checker could also forge.
item: Webhooks between the payment provider and WorkSphere || MAC || Two parties share one key, and each knows which messages it did not send itself.
item: Access tokens checked by the API, and later by search and notifications || Signature || Many services must check, and none of them may be able to mint.
item: The Orbit Calendar refresh token, kept in the database || Authenticated encryption || WorkSphere must get the value back to use it, nobody else may read it, and a changed row must be noticed.

why: The question that separates the four is who must be able to do what. Must anyone get the value back? Then encrypt. Must many check and only one create? Then sign. Only when one party does both does the simpler tool fit.
