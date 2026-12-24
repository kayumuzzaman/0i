---
title: Close the holes in the photo app's cryptography
minutes: 40
goal: Budget a key's nonces, repair a webhook check and a sealing function, and rotate a master key without losing a record.
---
The photo app uses the right algorithms: HMAC, AES-256-GCM and envelope encryption. The holes are where this chapter said they would be, in how they are used. You will find one limit by arithmetic and then fix three pieces of code.

## number | nonce-budget | How long may this key live
see: nonces

A new upload service encrypts 2,000 messages a second with AES-256-GCM, using a random 12-byte nonce and one key that is replaced every 30 days. The limit for random nonces is 2³² messages under one key.

field: Messages under one key in 30 days || 5184000000 || 1% || messages
field: Days until the limit is reached || 24.9 || 2% || days

hint: Messages in the key's lifetime are rate × 86,400 × days.
hint: 2³² is 4,294,967,296. Divide it by the messages in one day.
why: The key passes its limit about five days before it is replaced. A shorter lifetime fixes it for today's traffic and breaks again when traffic doubles, which is why a data key for each record is the better answer.

## code | webhook | Fix the webhook check
see: macs

The payment provider signs each webhook with `sign`, given below. The header reads `t=<seconds>,v1=<hex>`, and the code covers the time, a dot and the body. Your colleague's `verify` accepts every genuine request. It also accepts forged ones.

Fix it. `verify(body, header, key, now)` resolves to `true` only when the whole code matches and the time is at most 300 seconds away from `now`, earlier or later. A header with a missing part resolves to `false`.

```ts setup
async function hmacHex(key: string, message: string): Promise<string> {
  const bytes = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', bytes.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, bytes.encode(message)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
}
async function sign(body: string, key: string, at: number): Promise<string> {
  return `t=${at},v1=${await hmacHex(key, `${at}.${body}`)}`;
}
```

```ts starter
async function verify(body: string, header: string, key: string, now: number): Promise<boolean> {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const expected = await hmacHex(key, `${parts.t}.${body}`);
  return expected.startsWith(parts.v1 ?? '');
}
```

```ts tests
const body = '{"order":"A-17","paid":49900}';
const at = 1_800_000_000;
const good = () => sign(body, 'whsec', at);

test('a genuine, fresh request is accepted', async () => {
  assert.equal(await verify(body, await good(), 'whsec', at + 2), true);
});
test('a changed body or a wrong key is refused', async () => {
  assert.equal(await verify(body.replace('49900', '1'), await good(), 'whsec', at), false);
  assert.equal(await verify(body, await good(), 'guess', at), false);
});
test('an empty code is refused', async () => {
  assert.equal(await verify(body, `t=${at},v1=`, 'whsec', at), false, 'every string starts with the empty string');
  assert.equal(await verify(body, `t=${at}`, 'whsec', at), false, 'header with no v1');
});
test('the first characters of the right code are not enough', async () => {
  const header = await good();
  const short = header.slice(0, header.indexOf('v1=') + 5);
  assert.equal(await verify(body, short, 'whsec', at), false);
});
test('a captured request cannot be replayed an hour later', async () => {
  assert.equal(await verify(body, await good(), 'whsec', at + 3600), false);
  assert.equal(await verify(body, await good(), 'whsec', at + 299), true, 'within five minutes is still fine');
});
test('a time far in the future is refused too', async () => {
  assert.equal(await verify(body, await good(), 'whsec', at - 3600), false);
});
test('a code that is right except for its last character is refused', async () => {
  const header = await good();
  const off = header.slice(0, -1) + (header.endsWith('0') ? '1' : '0');
  assert.equal(await verify(body, off, 'whsec', at), false, 'compare every character of the code');
});
test('the right code with something added to it is refused', async () => {
  assert.equal(await verify(body, `${await good()}00`, 'whsec', at), false, 'the whole code must match');
});
```

```ts solution
async function verify(body: string, header: string, key: string, now: number): Promise<boolean> {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const at = Number(parts.t);
  if (!Number.isFinite(at) || Math.abs(now - at) > 300) return false;
  const expected = await hmacHex(key, `${parts.t}.${body}`);
  const given: string = parts.v1 ?? '';
  if (given.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i += 1) difference |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return difference === 0;
}
```

```ts wrong | Compares the whole code but never looks at the clock
async function verify(body: string, header: string, key: string, now: number): Promise<boolean> {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  return parts.v1 === (await hmacHex(key, `${parts.t}.${body}`));
}
```

```ts wrong | Checks the age but still accepts the start of a code
async function verify(body: string, header: string, key: string, now: number): Promise<boolean> {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  if (Math.abs(now - Number(parts.t)) > 300) return false;
  return (await hmacHex(key, `${parts.t}.${body}`)).startsWith(parts.v1 ?? '');
}
```

```ts wrong | Refuses old times but lets future ones through
async function verify(body: string, header: string, key: string, now: number): Promise<boolean> {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  if (now - Number(parts.t) > 300) return false;
  return parts.v1 === (await hmacHex(key, `${parts.t}.${body}`));
}
```

```ts wrong | Compares only the first half of the code
async function verify(body: string, header: string, key: string, now: number): Promise<boolean> {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  if (!parts.t || !parts.v1) return false;
  if (Math.abs(now - Number(parts.t)) > 300) return false;
  const expected = await hmacHex(key, `${parts.t}.${body}`);
  return expected.slice(0, 32) === parts.v1.slice(0, 32);
}
```

hint: `startsWith` asks the wrong question. What does it return for an empty string?
hint: Read `t` as a number and check `Math.abs(now - at)` before anything else.
hint: Compare all the characters every time: collect the differences with `|=` and look at the result once, at the end.
why: With one hex character the old check let in one guess in sixteen, and with none it let in everyone. A comparison that stops at the first wrong character also leaks, through timing, how much of a guess was right.

## code | bind-row | Seal a value to its row
see: symmetric

The app stores each user's token for a photo printing service, sealed with AES-256-GCM. An attacker who can write to the database, but cannot decrypt, copies Ben's sealed token into Ana's row, and the app prints Ana's order on Ben's account.

The functions below have two faults from this chapter. Fix both. `seal(plaintext, key, context)` returns the nonce followed by the output of AES-GCM. `context` names the place, such as `users/871/token`; `open` must fail if it is not the one used to seal.

```ts starter
async function seal(plaintext: string, key: CryptoKey, context: string): Promise<Uint8Array> {
  const nonce = new Uint8Array(12);
  const data = new TextEncoder().encode(plaintext);
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, data));
  return new Uint8Array([...nonce, ...out]);
}

async function open(sealed: Uint8Array, key: CryptoKey, context: string): Promise<string> {
  const params = { name: 'AES-GCM', iv: sealed.slice(0, 12) };
  return new TextDecoder().decode(await crypto.subtle.decrypt(params, key, sealed.slice(12)));
}
```

```ts tests
const newKey = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

test('a sealed value opens again in its own row', async () => {
  const key = await newKey();
  assert.equal(await open(await seal('tok_ben', key, 'users/12/token'), key, 'users/12/token'), 'tok_ben');
});
test('the same value sealed twice looks different, so the nonce is new each time', async () => {
  const key = await newKey();
  const a = await seal('tok_ben', key, 'users/12/token');
  const b = await seal('tok_ben', key, 'users/12/token');
  assert.notEqual(a.slice(0, 12).join(), b.slice(0, 12).join(), 'the nonce repeated under one key');
});
test('a value copied to another row does not open', async () => {
  const key = await newKey();
  const bens = await seal('tok_ben', key, 'users/12/token');
  await assert.rejects(() => open(bens, key, 'users/871/token'), undefined, 'the token of Ben opened in the row of Ana');
});
test('a changed byte is rejected', async () => {
  const key = await newKey();
  const sealed = await seal('tok_ben', key, 'users/12/token');
  sealed[sealed.length - 1] ^= 1;
  await assert.rejects(() => open(sealed, key, 'users/12/token'));
});
```

```ts solution
async function seal(plaintext: string, key: CryptoKey, context: string): Promise<Uint8Array> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const bytes = new TextEncoder();
  const params = { name: 'AES-GCM', iv: nonce, additionalData: bytes.encode(context) };
  const out = new Uint8Array(await crypto.subtle.encrypt(params, key, bytes.encode(plaintext)));
  return new Uint8Array([...nonce, ...out]);
}

async function open(sealed: Uint8Array, key: CryptoKey, context: string): Promise<string> {
  const params = { name: 'AES-GCM', iv: sealed.slice(0, 12), additionalData: new TextEncoder().encode(context) };
  return new TextDecoder().decode(await crypto.subtle.decrypt(params, key, sealed.slice(12)));
}
```

```ts wrong | Makes the nonce random but binds nothing to the row
async function seal(plaintext: string, key: CryptoKey, context: string): Promise<Uint8Array> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, new TextEncoder().encode(plaintext)));
  return new Uint8Array([...nonce, ...out]);
}
async function open(sealed: Uint8Array, key: CryptoKey, context: string): Promise<string> {
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.slice(0, 12) }, key, sealed.slice(12)));
}
```

```ts wrong | Binds the row but leaves the nonce at twelve zeros
async function seal(plaintext: string, key: CryptoKey, context: string): Promise<Uint8Array> {
  const nonce = new Uint8Array(12);
  const params = { name: 'AES-GCM', iv: nonce, additionalData: new TextEncoder().encode(context) };
  const out = new Uint8Array(await crypto.subtle.encrypt(params, key, new TextEncoder().encode(plaintext)));
  return new Uint8Array([...nonce, ...out]);
}
async function open(sealed: Uint8Array, key: CryptoKey, context: string): Promise<string> {
  const params = { name: 'AES-GCM', iv: sealed.slice(0, 12), additionalData: new TextEncoder().encode(context) };
  return new TextDecoder().decode(await crypto.subtle.decrypt(params, key, sealed.slice(12)));
}
```

hint: `crypto.getRandomValues(new Uint8Array(12))` gives a fresh nonce.
hint: AES-GCM in the Web Crypto API takes an `additionalData` field: bytes that are checked and not stored. Pass it both when encrypting and when decrypting.
why: A fixed nonce under one key reveals how two plaintexts relate and lets an attacker forge messages. The associated data costs no storage and turns a copied value into a failed decryption instead of a working credential.

## code | rotate-master | Rotate a master key and survive a failure
see: kms

Each photo record has its own data key, stored wrapped under a master key. You are retiring the master key `2025` for `2026`. The key service limits request rates, so any call may throw part of the way through.

Write `rotate(kms, records, oldId, newId)`. Every record under `oldId` must end up wrapped under `newId`, without touching its `sealed` data. Then, and only then, destroy `oldId`. If a call throws, let the error out: running `rotate` again later must finish the job.

```ts setup
type Stored = { keyId: string; wrappedKey: string; sealed: string };
class Kms {
  keys = new Set(['2025', '2026', 'other']);
  calls = 0;
  failAt = 0;
  private use(keyId: string) {
    this.calls += 1;
    if (this.calls === this.failAt) throw new Error('rate limited');
    if (!this.keys.has(keyId)) throw new Error(`no such key: ${keyId}`);
  }
  wrap(keyId: string, dataKey: string): string { this.use(keyId); return `${keyId}(${dataKey})`; }
  unwrap(keyId: string, wrapped: string): string {
    this.use(keyId);
    if (!wrapped.startsWith(`${keyId}(`)) throw new Error('wrapped under a different key');
    return wrapped.slice(keyId.length + 1, -1);
  }
  destroy(keyId: string): void { this.keys.delete(keyId); }
}
```

```ts starter
function rotate(kms: Kms, records: Stored[], oldId: string, newId: string): void {
  kms.destroy(oldId);
  for (const record of records) record.keyId = newId;
}
```

```ts tests
const make = () => ['2025', '2025', 'other', '2025'].map((keyId, i) => ({ keyId, wrappedKey: `${keyId}(dk${i})`, sealed: `photo-${i}` }));
const readable = (kms: Kms, records: Stored[]) => records.every((r, i) => kms.unwrap(r.keyId, r.wrappedKey) === `dk${i}`);

test('every record moves to the new key and still opens', () => {
  const kms = new Kms();
  const records = make();
  rotate(kms, records, '2025', '2026');
  assert.deepEqual(records.map((r) => r.keyId), ['2026', '2026', 'other', '2026']);
  assert.ok(readable(kms, records), 'a data key was lost or wrapped wrongly');
});
test('the old key is destroyed and the data was not rewritten', () => {
  const kms = new Kms();
  const records = make();
  rotate(kms, records, '2025', '2026');
  assert.ok(!kms.keys.has('2025'), 'the old key still exists');
  assert.deepEqual(records.map((r) => r.sealed), ['photo-0', 'photo-1', 'photo-2', 'photo-3']);
});
test('a failure on any call loses nothing, and a second run finishes', () => {
  for (let failAt = 1; failAt <= 6; failAt += 1) {
    const kms = new Kms();
    const records = make();
    kms.failAt = failAt;
    assert.throws(() => rotate(kms, records, '2025', '2026'), undefined, `call ${failAt} failed and rotate hid the error`);
    assert.ok(kms.keys.has('2025'), `call ${failAt} failed, yet the old key was destroyed`);
    kms.failAt = 0;
    assert.ok(readable(kms, records), `after call ${failAt} failed, a record no longer opens`);
    rotate(kms, records, '2025', '2026');
    assert.ok(readable(kms, records) && records.every((r) => r.keyId !== '2025'), `the second run after call ${failAt} did not finish`);
  }
});
```

```ts solution
function rotate(kms: Kms, records: Stored[], oldId: string, newId: string): void {
  for (const record of records) {
    if (record.keyId !== oldId) continue;
    const dataKey = kms.unwrap(oldId, record.wrappedKey);
    const wrapped = kms.wrap(newId, dataKey);
    record.wrappedKey = wrapped;
    record.keyId = newId;
  }
  kms.destroy(oldId);
}
```

```ts wrong | Destroys the old key even when the loop failed
function rotate(kms: Kms, records: Stored[], oldId: string, newId: string): void {
  try {
    for (const record of records) {
      if (record.keyId !== oldId) continue;
      record.wrappedKey = kms.wrap(newId, kms.unwrap(oldId, record.wrappedKey));
      record.keyId = newId;
    }
  } finally {
    kms.destroy(oldId);
  }
}
```

```ts wrong | Labels the record with the new key before the key service has answered
function rotate(kms: Kms, records: Stored[], oldId: string, newId: string): void {
  for (const record of records) {
    if (record.keyId !== oldId) continue;
    const dataKey = kms.unwrap(oldId, record.wrappedKey);
    record.keyId = newId;
    record.wrappedKey = kms.wrap(newId, dataKey);
  }
  kms.destroy(oldId);
}
```

hint: For each record still under `oldId`: unwrap with the old key, wrap with the new one, then update the record.
hint: Change `keyId` and `wrappedKey` only after both calls have succeeded, so a record is never half moved.
hint: Put `destroy` after the loop, not in a `finally`. An error then skips it on its own.
why: Rotation moved a few bytes per photo and no photos. Destroying a key is crypto-shredding: it is exactly what you want for a deleted customer and exactly what you cannot undo, so it comes last.
