---
title: Guard Dana's Orbit grant
minutes: 40
goal: Enable only what Orbit granted, encrypt stored tokens so that a row cannot be moved, refresh without losing the grant, and revoke before you delete.
---
WorkSphere is about to hold keys to Dana's calendar at a company it does not control. You will write the four pieces of server code that decide how much those keys can do, who can read them, and when they stop existing.

Orbit, its tokens and the key service are all pretend ones inside your browser. The encryption is real AES-256-GCM.

## code | scopes | Ask for little and believe the answer
see: scopes

Write two functions.

`scopeToRequest(features)` returns the `scope` parameter for an authorization request: the scopes that the given features need, according to `FEATURE_SCOPES`, without repeats, in alphabetical order, separated by one space.

`enabledFeatures(features, requested, returned)` returns the features (in the order given) that may be switched on after the token response. `requested` is the scope string you sent. `returned` is the `scope` member of the response, which Orbit omits only when it granted exactly what you asked for.

```ts setup
type Feature = 'show-meetings' | 'add-deadlines' | 'kickoff-invite';
const FEATURE_SCOPES: Record<Feature, string[]> = {
  'show-meetings': ['calendar.events.read'],
  'add-deadlines': ['calendar.events.write'],
  'kickoff-invite': ['calendar.events.write'],
};
```

```ts starter
function scopeToRequest(features: Feature[]): string {
  // "Ask once, so nobody sees a second consent screen."
  return 'calendar.events.read calendar.events.write calendar.sharing.manage contacts.read';
}

function enabledFeatures(features: Feature[], requested: string, returned?: string): Feature[] {
  return features;
}
```

```ts tests
test('the first connection asks only for what it shows', () => {
  assert.equal(scopeToRequest(['show-meetings']), 'calendar.events.read');
});
test('two features that need one scope ask for it once', () => {
  assert.equal(scopeToRequest(['kickoff-invite', 'show-meetings', 'add-deadlines']), 'calendar.events.read calendar.events.write');
});
test('a narrower answer switches off what it does not cover', () => {
  assert.deepEqual(enabledFeatures(['show-meetings', 'add-deadlines'], 'calendar.events.read calendar.events.write', 'calendar.events.read'), ['show-meetings']);
});
test('no scope member means you got what you asked for', () => {
  assert.deepEqual(enabledFeatures(['show-meetings'], 'calendar.events.read'), ['show-meetings']);
});
test('a scope that only looks similar does not count', () => {
  assert.deepEqual(enabledFeatures(['show-meetings'], 'calendar.events.read', 'calendar.events.readonly'), [], 'split the scope string on spaces and compare whole names');
});
```

```ts solution
function scopeToRequest(features: Feature[]): string {
  return [...new Set(features.flatMap((f) => FEATURE_SCOPES[f]))].sort().join(' ');
}

function enabledFeatures(features: Feature[], requested: string, returned?: string): Feature[] {
  const granted = new Set((returned ?? requested).split(' '));
  return features.filter((f) => FEATURE_SCOPES[f].every((s) => granted.has(s)));
}
```

```ts wrong | Stores what it asked for and ignores what Orbit returned
function scopeToRequest(features: Feature[]): string {
  return [...new Set(features.flatMap((f) => FEATURE_SCOPES[f]))].sort().join(' ');
}
function enabledFeatures(features: Feature[], requested: string, returned?: string): Feature[] {
  return features.filter((f) => FEATURE_SCOPES[f].every((s) => requested.split(' ').includes(s)));
}
```

```ts wrong | Searches the scope string as text
function scopeToRequest(features: Feature[]): string {
  return [...new Set(features.flatMap((f) => FEATURE_SCOPES[f]))].sort().join(' ');
}
function enabledFeatures(features: Feature[], requested: string, returned?: string): Feature[] {
  const granted = returned ?? requested;
  return features.filter((f) => FEATURE_SCOPES[f].every((s) => granted.includes(s)));
}
```

hint: `flatMap` turns the list of features into one list of scopes, and a `Set` removes the repeats.
hint: `returned ?? requested` is the granted scope. Split it on `' '` before you look anything up.
why: A token is as powerful as its scopes for whoever holds it. Your code's restraint does not bind a thief, but the scope you never asked for does.

## code | seal | Encrypt a token so that it cannot be moved
see: custody

Write `seal(token, dek, grant)` and `open(blob, dek, grant)` with AES-256-GCM and the data key `dek`.

- `seal` returns one byte array: a fresh random 12-byte nonce, followed by what `crypto.subtle.encrypt` returns (ciphertext and tag).
- The additional data must bind the blob to the grant's `id`, `userId`, `workspaceId` and `provider`, so that `open` fails for any other grant.
- `open` returns the token, or rejects.

```ts setup
interface GrantKey { id: string; userId: string; workspaceId: string; provider: string }
const newDek = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
```

```ts starter
async function seal(token: string, dek: CryptoKey, grant: GrantKey): Promise<Uint8Array<ArrayBuffer>> {
  return new TextEncoder().encode(token); // "the database is encrypted at rest anyway"
}

async function open(blob: Uint8Array<ArrayBuffer>, dek: CryptoKey, grant: GrantKey): Promise<string> {
  return new TextDecoder().decode(blob);
}
```

```ts tests
const dana: GrantKey = { id: 'g_1', userId: 'u_42', workspaceId: 'w_studio', provider: 'orbit' };
const TOKEN = 'EXAMPLE-orbit-rt-NOT-REAL';
test('what goes in comes out', async () => {
  const dek = await newDek();
  assert.equal(await open(await seal(TOKEN, dek, dana), dek, dana), TOKEN);
});
test('a stolen row does not contain the token', async () => {
  const blob = await seal(TOKEN, await newDek(), dana);
  assert.ok(!String.fromCharCode(...blob).includes('orbit-rt'), 'the token is readable in the stored bytes');
});
test('the same token never encrypts the same way twice', async () => {
  const dek = await newDek();
  const [a, b] = [await seal(TOKEN, dek, dana), await seal(TOKEN, dek, dana)];
  assert.notEqual(a.slice(0, 12).join(), b.slice(0, 12).join(), 'a nonce was used twice with one key');
});
test('a ciphertext copied into another row does not decrypt', async () => {
  const dek = await newDek();
  const blob = await seal(TOKEN, dek, dana);
  for (const [field, other] of [['id', 'g_2'], ['userId', 'u_7'], ['workspaceId', 'w_acme'], ['provider', 'crm']] as const) {
    await assert.rejects(() => open(blob, dek, { ...dana, [field]: other }), undefined, `it opened after ${field} changed`);
  }
});
test('characters cannot slide from one field into the next', async () => {
  const dek = await newDek();
  const blob = await seal(TOKEN, dek, { ...dana, userId: 'u_4', workspaceId: '2w' });
  await assert.rejects(() => open(blob, dek, { ...dana, userId: 'u_42', workspaceId: 'w' }), undefined, 'two different rows gave the same additional data');
});
test('a changed byte is noticed', async () => {
  const dek = await newDek();
  const blob = await seal(TOKEN, dek, dana);
  blob[blob.length - 1] ^= 1;
  await assert.rejects(() => open(blob, dek, dana));
});
```

```ts solution
const aad = (g: GrantKey) => new TextEncoder().encode(JSON.stringify([g.id, g.userId, g.workspaceId, g.provider]));

async function seal(token: string, dek: CryptoKey, grant: GrantKey): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(grant) }, dek, new TextEncoder().encode(token));
  const blob = new Uint8Array(12 + body.byteLength);
  blob.set(iv);
  blob.set(new Uint8Array(body), 12);
  return blob;
}

async function open(blob: Uint8Array<ArrayBuffer>, dek: CryptoKey, grant: GrantKey): Promise<string> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.slice(0, 12), additionalData: aad(grant) }, dek, blob.slice(12));
  return new TextDecoder().decode(plain);
}
```

```ts wrong | Encrypts but binds the ciphertext to nothing
async function seal(token: string, dek: CryptoKey, grant: GrantKey): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, dek, new TextEncoder().encode(token));
  return new Uint8Array([...iv, ...new Uint8Array(body)]);
}
async function open(blob: Uint8Array<ArrayBuffer>, dek: CryptoKey, grant: GrantKey): Promise<string> {
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.slice(0, 12) }, dek, blob.slice(12)));
}
```

```ts wrong | Glues the fields together with nothing between them
const aad = (g: GrantKey) => new TextEncoder().encode(g.id + g.userId + g.workspaceId + g.provider);
async function seal(token: string, dek: CryptoKey, grant: GrantKey): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(grant) }, dek, new TextEncoder().encode(token));
  return new Uint8Array([...iv, ...new Uint8Array(body)]);
}
async function open(blob: Uint8Array<ArrayBuffer>, dek: CryptoKey, grant: GrantKey): Promise<string> {
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.slice(0, 12), additionalData: aad(grant) }, dek, blob.slice(12)));
}
```

hint: `crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, dek, bytes)`. Decryption must be given the same `iv` and the same `additionalData`.
hint: `JSON.stringify([id, userId, workspaceId, provider])` keeps the boundaries between the fields.
why: Encryption alone stops someone who reads a backup. The additional data also stops someone who can write to the table from pasting Dana's ciphertext into their own row and letting WorkSphere decrypt it for them.

## code | refresh | Refresh once, and know a dead grant from a bad day
see: refresh

Write `orbitToken(id, now)`. It returns a usable access token, or `null` when there is none to be had.

- A grant that does not exist or is not `active` gives `null`.
- If the stored access token has more than 60 seconds left, return it without calling Orbit.
- Otherwise call `orbit.refresh`. Do the reading, the call and the writing inside `db.withLock`, because Orbit rotates refresh tokens and revokes the whole grant if one is used twice.
- `invalid_grant`: set the status to `needs_reconnect` and return `null`.
- `unavailable`: throw, and leave the grant as it is.
- On success, store the new tokens before returning.

```ts setup
interface Grant { id: string; status: 'active' | 'needs_reconnect' | 'revoking'; access: string; refresh: string; expiresAt: number }
type Refreshed = { kind: 'ok'; access: string; refresh: string; expiresIn: number } | { kind: 'invalid_grant' } | { kind: 'unavailable' };

class Db {
  rows = new Map<string, Grant>();
  private queue = new Map<string, Promise<unknown>>();
  async get(id: string): Promise<Grant | undefined> { const r = this.rows.get(id); return r && { ...r }; }
  async save(grant: Grant): Promise<void> { this.rows.set(grant.id, { ...grant }); }
  // Runs fn alone: the next caller for this id waits until it is done.
  withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const run = (this.queue.get(id) ?? Promise.resolve()).then(fn);
    this.queue.set(id, run.catch(() => undefined));
    return run;
  }
}
class Orbit {
  calls = 0; n = 1; current = 'rt-1'; revoked = false; down = false;
  async refresh(token: string): Promise<Refreshed> {
    this.calls += 1;
    for (let i = 0; i < 5; i += 1) await null; // the network takes a while
    if (this.down) return { kind: 'unavailable' };
    if (this.revoked || token !== this.current) { this.revoked = true; return { kind: 'invalid_grant' }; }
    this.n += 1; this.current = `rt-${this.n}`;
    return { kind: 'ok', access: `at-${this.n}`, refresh: this.current, expiresIn: 3600 };
  }
}
let db = new Db();
let orbit = new Orbit();
function reset(expiresAt: number, status: Grant['status'] = 'active') {
  db = new Db(); orbit = new Orbit();
  db.rows.set('g_1', { id: 'g_1', status, access: 'at-1', refresh: 'rt-1', expiresAt });
}
```

```ts starter
async function orbitToken(id: string, now: number): Promise<string | null> {
  const grant = await db.get(id);
  if (!grant) return null;
  const result = await orbit.refresh(grant.refresh);
  if (result.kind !== 'ok') {
    await db.save({ ...grant, status: 'needs_reconnect' });
    return null;
  }
  return result.access;
}
```

```ts tests
const NOW = 1_000_000;
test('a token with time left is used as it is', async () => {
  reset(NOW + 600);
  assert.equal(await orbitToken('g_1', NOW), 'at-1');
  assert.equal(orbit.calls, 0, 'calls to Orbit');
});
test('a token about to expire is replaced, and the new refresh token is kept', async () => {
  reset(NOW + 30);
  assert.equal(await orbitToken('g_1', NOW), 'at-2');
  assert.equal(db.rows.get('g_1')?.refresh, 'rt-2', 'the stored refresh token is already used up');
  assert.equal(await orbitToken('g_1', NOW + 10), 'at-2');
  assert.equal(orbit.calls, 1);
});
test('two jobs at once cause one refresh', async () => {
  reset(NOW - 5);
  assert.deepEqual(await Promise.all([orbitToken('g_1', NOW), orbitToken('g_1', NOW)]), ['at-2', 'at-2']);
  assert.equal(orbit.calls, 1, 'the second job must read the row again after it has the lock');
  assert.ok(!orbit.revoked, 'Orbit saw a refresh token twice and revoked the grant');
});
test('invalid_grant means Dana has to reconnect', async () => {
  reset(NOW - 5);
  orbit.revoked = true;
  assert.equal(await orbitToken('g_1', NOW), null);
  assert.equal(db.rows.get('g_1')?.status, 'needs_reconnect');
});
test('an outage at Orbit does not disconnect anyone', async () => {
  reset(NOW - 5);
  orbit.down = true;
  await assert.rejects(() => orbitToken('g_1', NOW), undefined, 'throw, so that the caller can show cached meetings');
  assert.equal(db.rows.get('g_1')?.status, 'active');
  assert.equal(db.rows.get('g_1')?.refresh, 'rt-1');
});
test('a grant that is being revoked is not used', async () => {
  reset(NOW + 600, 'revoking');
  assert.equal(await orbitToken('g_1', NOW), null);
});
```

```ts solution
function orbitToken(id: string, now: number): Promise<string | null> {
  return db.withLock(id, async () => {
    const grant = await db.get(id);
    if (!grant || grant.status !== 'active') return null;
    if (grant.expiresAt - now > 60) return grant.access;
    const result = await orbit.refresh(grant.refresh);
    if (result.kind === 'unavailable') throw new Error('Orbit is unavailable');
    if (result.kind === 'invalid_grant') {
      await db.save({ ...grant, status: 'needs_reconnect' });
      return null;
    }
    await db.save({ ...grant, access: result.access, refresh: result.refresh, expiresAt: now + result.expiresIn });
    return result.access;
  });
}
```

```ts wrong | Reads the row before taking the lock
async function orbitToken(id: string, now: number): Promise<string | null> {
  const grant = await db.get(id);
  return db.withLock(id, async () => {
    if (!grant || grant.status !== 'active') return null;
    if (grant.expiresAt - now > 60) return grant.access;
    const result = await orbit.refresh(grant.refresh);
    if (result.kind === 'unavailable') throw new Error('Orbit is unavailable');
    if (result.kind === 'invalid_grant') { await db.save({ ...grant, status: 'needs_reconnect' }); return null; }
    await db.save({ ...grant, access: result.access, refresh: result.refresh, expiresAt: now + result.expiresIn });
    return result.access;
  });
}
```

```ts wrong | Treats every failure as a revoked grant
function orbitToken(id: string, now: number): Promise<string | null> {
  return db.withLock(id, async () => {
    const grant = await db.get(id);
    if (!grant || grant.status !== 'active') return null;
    if (grant.expiresAt - now > 60) return grant.access;
    const result = await orbit.refresh(grant.refresh);
    if (result.kind !== 'ok') { await db.save({ ...grant, status: 'needs_reconnect' }); return null; }
    await db.save({ ...grant, access: result.access, refresh: result.refresh, expiresAt: now + result.expiresIn });
    return result.access;
  });
}
```

hint: Everything, including `db.get`, goes inside the function you give to `db.withLock`. The second caller then finds the fresh token and has nothing to do.
hint: Handle `unavailable` before you write anything.
why: A provider that is down for ten minutes must not turn into thousands of reconnect requests, and a lost race must not look like a thief replaying a refresh token.

## code | end-grants | Revoke first, delete second
see: revoke

Priya removes Dana from Acme. Write `removeMember(userId, workspaceId)`: it ends the Orbit grants that this person holds **for that workspace** and no others.

For each one: call `grants.markRevoking(id)`, which sets the status in one statement and returns the row as it is at that moment (a sync job may have rotated the token since you listed it), call `orbit.revoke` with its refresh token, and delete the row only if that call returns `true`. When Orbit cannot be reached the call returns `false`; the row must then stay, marked `revoking`, for a retry job.

```ts setup
interface Grant { id: string; userId: string; workspaceId: string; status: 'active' | 'revoking'; refresh: string }
let rows = new Map<string, Grant>();
let log: string[] = [];
let orbitUp = true;
const grants = {
  list: (): Grant[] => [...rows.values()].map((g) => ({ ...g })),
  markRevoking: (id: string): Grant => {
    log.push(`mark ${id}`);
    const row = rows.get(id)!;
    row.status = 'revoking';
    return { ...row };
  },
  delete: (id: string) => { log.push(`delete ${id}`); rows.delete(id); },
};
const orbit = {
  async revoke(refreshToken: string): Promise<boolean> { log.push(`revoke ${refreshToken}`); return orbitUp; },
};
function reset() {
  log = []; orbitUp = true;
  const g = (id: string, userId: string, workspaceId: string): [string, Grant] => [id, { id, userId, workspaceId, status: 'active', refresh: `rt-${id}` }];
  rows = new Map([g('g_1', 'u_42', 'w_studio'), g('g_2', 'u_42', 'w_acme'), g('g_3', 'u_7', 'w_acme')]);
}
```

```ts starter
async function removeMember(userId: string, workspaceId: string): Promise<void> {
  for (const g of grants.list()) {
    if (g.userId === userId) grants.delete(g.id); // "Orbit will notice eventually"
  }
}
```

```ts tests
test('only the grant of that person in that workspace ends', async () => {
  reset();
  await removeMember('u_42', 'w_acme');
  assert.deepEqual([...rows.keys()], ['g_1', 'g_3']);
});
test('the row is marked, then revoked at Orbit, then deleted', async () => {
  reset();
  await removeMember('u_42', 'w_acme');
  assert.deepEqual(log, ['mark g_2', 'revoke rt-g_2', 'delete g_2']);
});
test('the token that is revoked is the one in the row now, not the one you listed', async () => {
  reset();
  const mark = grants.markRevoking;
  grants.markRevoking = (id) => { rows.get(id)!.refresh = 'rt-rotated'; return mark(id); }; // a sync job refreshed in between
  try { await removeMember('u_42', 'w_acme'); } finally { grants.markRevoking = mark; }
  assert.deepEqual(log, ['mark g_2', 'revoke rt-rotated', 'delete g_2'], 'the old refresh token was already used up, so the live one would survive at Orbit');
});
test('while Orbit is unreachable the only key that can revoke the grant is kept', async () => {
  reset();
  orbitUp = false;
  await removeMember('u_42', 'w_acme');
  assert.equal(rows.get('g_2')?.status, 'revoking');
  assert.equal(rows.get('g_2')?.refresh, 'rt-g_2');
});
```

```ts solution
async function removeMember(userId: string, workspaceId: string): Promise<void> {
  for (const g of grants.list()) {
    if (g.userId !== userId || g.workspaceId !== workspaceId) continue;
    const marked = grants.markRevoking(g.id);
    if (await orbit.revoke(marked.refresh)) grants.delete(g.id);
  }
}
```

```ts wrong | Deletes the row whether or not Orbit answered
async function removeMember(userId: string, workspaceId: string): Promise<void> {
  for (const g of grants.list()) {
    if (g.userId !== userId || g.workspaceId !== workspaceId) continue;
    await orbit.revoke(grants.markRevoking(g.id).refresh);
    grants.delete(g.id);
  }
}
```

```ts wrong | Revokes the refresh token it read before marking, which a sync job may have replaced
async function removeMember(userId: string, workspaceId: string): Promise<void> {
  for (const g of grants.list()) {
    if (g.userId !== userId || g.workspaceId !== workspaceId) continue;
    grants.markRevoking(g.id);
    if (await orbit.revoke(g.refresh)) grants.delete(g.id);
  }
}
```

```ts wrong | Ends every grant the person has, in every workspace
async function removeMember(userId: string, workspaceId: string): Promise<void> {
  for (const g of grants.list()) {
    if (g.userId !== userId) continue;
    const marked = grants.markRevoking(g.id);
    if (await orbit.revoke(marked.refresh)) grants.delete(g.id);
  }
}
```

hint: Skip every row where either the user or the workspace differs.
hint: Revoke the token of the row that `markRevoking` returned, and delete only inside `if (await orbit.revoke(…))`.
why: If you delete first and the call to Orbit fails, a live refresh token still exists at Orbit and nobody at WorkSphere can revoke it any more.
