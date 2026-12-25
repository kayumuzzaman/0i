---
title: Rotate the key without a single rejected token
minutes: 50
goal: Work out the two waits, write a runbook and run it against simulated caches, keep an API verifying through an outage, and find the forged requests after a key was abused.
---
`ws-2026-10` signs every token, and in January `ws-2027-01` takes over. Maya's runbook has three commands and one change window. You will find out what it does to the people who are signed in, and write the one that they do not notice.

Then two things go wrong that no schedule covers: the identity provider goes down, and somebody else signs with your key.

## code | waits | Work out the two waits
see: protocol

Write `waits(layers, uses, tolerance)`. It returns two numbers in minutes:

- `switchAfter`: how long after publishing the new key you may start to sign with it. An old copy of the key set can pass through every cache in `layers`, one after the other.
- `retireAfter`: how long after the switch you may remove the old key. `uses` lists what the identity provider issues, and `acceptedFor` says for how many minutes after issue the most patient verifier still accepts it. Only JWTs are signed with this key.

Add the clock `tolerance`, which is given in seconds, to both.

```ts setup
interface Layer { name: string; maxAge: number }
interface Use { name: string; format: 'jwt' | 'opaque'; acceptedFor: number }
```

```ts starter
function waits(layers: Layer[], uses: Use[], tolerance: number): { switchAfter: number; retireAfter: number } {
  return { switchAfter: 0, retireAfter: 5 }; // "every API refetches the set when it sees an unknown kid"
}
```

```ts tests
const api: Layer = { name: 'API process', maxAge: 10 };
const cdn: Layer = { name: 'CDN', maxAge: 60 };
const access: Use = { name: 'access token', format: 'jwt', acceptedFor: 5 };
const id: Use = { name: 'ID token at the callback', format: 'jwt', acceptedFor: 10 };
const refresh: Use = { name: 'refresh token', format: 'opaque', acceptedFor: 43_200 };
test('WorkSphere today', () => {
  const w = waits([api, cdn], [access, id, refresh], 30);
  assert.equal(w.switchAfter, 70.5, 'minutes before the switch: a copy that is about to expire at the CDN can start a new life in the API');
  assert.equal(w.retireAfter, 10.5, 'minutes before the old key goes');
});
test('the longest acceptance counts, wherever it stands in the list', () => {
  assert.equal(waits([api], [id, access], 0).retireAfter, 10);
  assert.equal(waits([api], [access, id], 0).retireAfter, 10);
});
test('a proxy that keeps everything for a day', () => {
  assert.equal(waits([api, cdn, { name: 'proxy', maxAge: 1440 }], [access], 60).switchAfter, 1511);
});
test('a long-lived JWT would keep the old key in the set for a month', () => {
  assert.equal(waits([api, cdn], [access, { ...refresh, format: 'jwt' }], 30).retireAfter, 43_200.5, 'one more reason to keep refresh tokens opaque');
});
```

```ts solution
function waits(layers: Layer[], uses: Use[], tolerance: number): { switchAfter: number; retireAfter: number } {
  const stale = layers.reduce((sum, layer) => sum + layer.maxAge, 0);
  const longest = Math.max(...uses.filter((u) => u.format === 'jwt').map((u) => u.acceptedFor));
  return { switchAfter: stale + tolerance / 60, retireAfter: longest + tolerance / 60 };
}
```

```ts wrong | Waits for the longest cache instead of all of them in a row
function waits(layers: Layer[], uses: Use[], tolerance: number): { switchAfter: number; retireAfter: number } {
  const longest = Math.max(...uses.filter((u) => u.format === 'jwt').map((u) => u.acceptedFor));
  return { switchAfter: Math.max(...layers.map((l) => l.maxAge)) + tolerance / 60, retireAfter: longest + tolerance / 60 };
}
```

```ts wrong | Counts the opaque refresh tokens, which this key never signed
function waits(layers: Layer[], uses: Use[], tolerance: number): { switchAfter: number; retireAfter: number } {
  const stale = layers.reduce((sum, layer) => sum + layer.maxAge, 0);
  return { switchAfter: stale + tolerance / 60, retireAfter: Math.max(...uses.map((u) => u.acceptedFor)) + tolerance / 60 };
}
```

hint: Caches in a row add up. Verifiers side by side do not: there you need the largest.
hint: `Math.max(...numbers)` takes the largest of a list.
why: Ask a team how long its key set is cached, and you usually hear one number, the one from its own code. The CDN's hour is the bigger one here, and nobody who works on the API can see it.

## text | runbook | Write the runbook and run it
see: caches

Below is Maya's runbook. Each line is a time in minutes, an action (`publish`, `sign` or `remove`) and a key. Lines that start with `#` are comments.

The tests run your lines against API instances and CDN nodes that refreshed their copies at every possible moment. Copies live 60 minutes at the CDN and 10 more in the API. Plan with ID tokens that stay valid for 10 minutes after issue, plus 30 seconds of tolerance. The simulation has no refetch on an unknown `kid`, because a scheduled rotation should not need luck.

The rotation must finish within 3 hours, without one rejected token. At the end `ws-2027-01` signs, `ws-2026-10` is gone, and `ws-2027-04` is published as the standby.

```ts setup
interface Step { at: number; action: string; kid: string }
const OLD = 'ws-2026-10';
function parse(text: string): Step[] {
  return text.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean).map((line) => {
    const m = /^(\d+(?:\.\d+)?)\s+(publish|sign|remove)\s+(\S+)$/.exec(line);
    if (!m) throw new Error(`cannot read the line "${line}"; write for example: 90 sign ws-2027-01`);
    return { at: Number(m[1]), action: m[2], kid: m[3] };
  });
}
function run(steps: Step[]) {
  const until = (t: number) => steps.filter((s) => s.at <= t);
  const published = (t: number) => until(t).reduce((set, s) => { if (s.action === 'publish') set.add(s.kid); if (s.action === 'remove') set.delete(s.kid); return set; }, new Set([OLD]));
  const signer = (t: number) => until(t).filter((s) => s.action === 'sign').at(-1)?.kid ?? OLD;
  const end = Math.max(0, ...steps.map((s) => s.at));
  let rejected: { at: number; kid: string } | null = null;
  // Look at every half minute, and at every moment a copy may have been fetched (up to 70 minutes earlier).
  for (let t = 0; t <= end + 90 && !rejected; t += 0.5) {
    const inUse = new Set([signer(t), signer(t - 5), signer(t - 10.5)]);
    for (let age = 0; age < 70 && !rejected; age += 0.5) {
      const copy = published(t - age);
      for (const kid of inUse) if (!copy.has(kid)) rejected = { at: t, kid };
    }
  }
  return { rejected, end, signs: signer(end), set: published(end) };
}
```

```text starter
# Generate ws-2027-01, point the signer at it, replace the key in the set.
0 publish ws-2027-01
0 sign ws-2027-01
0 remove ws-2026-10
```

```ts tests
const steps = parse(answer);
const result = run(steps);
test('no valid token is rejected at any moment, on any instance', () => {
  const r = result.rejected;
  assert.ok(!r, r ? `at minute ${r.at}, a valid token signed with ${r.kid} was rejected by an API instance whose copy of the key set does not contain that key` : '');
});
test('at the end the new key signs and the old one is gone', () => {
  assert.equal(result.signs, 'ws-2027-01', 'the key that signs');
  assert.ok(!result.set.has('ws-2026-10'), 'ws-2026-10 is still in the published set');
});
test('the next key is already published', () => {
  assert.ok(result.set.has('ws-2027-04'), 'without a standby, an emergency switch has to wait for the caches');
});
test('it is done within 3 hours', () => {
  assert.ok(result.end <= 180, `the last step is at minute ${result.end}`);
});
```

```text solution
0    publish ws-2027-01
# 60 minutes at the CDN, 10 in the API, and a margin for clocks
75   sign ws-2027-01
75   publish ws-2027-04
# ID tokens are accepted for up to 10.5 minutes
90   remove ws-2026-10
```

```text wrong | Waits for the CDN and forgets the copy inside the API
0    publish ws-2027-01
61   sign ws-2027-01
61   publish ws-2027-04
76   remove ws-2026-10
```

```text wrong | Removes the old key together with the switch
0    publish ws-2027-01
75   sign ws-2027-01
75   remove ws-2026-10
75   publish ws-2027-04
```

```text wrong | Counts the access tokens and forgets the ID tokens
0    publish ws-2027-01
75   sign ws-2027-01
81   remove ws-2026-10
81   publish ws-2027-04
```

hint: Four steps in this order: publish, wait, sign, wait, remove. The first task gave you both waits.
hint: The standby can be published at any moment. The day of the switch is the usual choice.
why: Between the switch and the last line there is a time when both keys are published. That is also your way back: if anything looks wrong, sign with the old key again and nobody notices. Maya's version burned that bridge in its third command.

## code | keep | Keep verifying while the identity provider is down
see: keys-outage

An API that throws away its keys after 10 minutes turns a short outage of the key set into a full outage of its own. Write the class `KeyStore`:

- `refresh()` calls `this.fetchSet()` and stores what it returns. A timer calls it every 5 minutes, so it must never throw. When the fetch fails, or returns an empty list, keep the keys you have.
- `find(kid)` returns the stored key, or `null`. It never waits for the network, and a key does not expire by itself.
- `ready()` returns whether a set was ever fetched. An instance that is not ready gets no traffic.
- `distrust(kid)` is the emergency push. From that moment `find` returns `null` for this key, even when a later refresh still contains it because the CDN copy was not purged.

```ts setup
interface Key { kid: string; x: string }
```

```ts starter
class KeyStore {
  private keys: Key[] = [];

  constructor(private fetchSet: () => Promise<Key[]>) {}

  async refresh(): Promise<void> {
    this.keys = [];
    this.keys = await this.fetchSet();
  }

  find(kid: string): Key | null {
    return this.keys.find((k) => k.kid === kid) ?? null;
  }

  ready(): boolean {
    return true;
  }

  distrust(kid: string): void {}
}
```

```ts tests
const oct: Key = { kid: 'ws-2026-10', x: 'EXAMPLE-1' };
const jan: Key = { kid: 'ws-2027-01', x: 'EXAMPLE-2' };
function world(...keys: Key[]) {
  const w = { keys, down: false };
  return { w, store: new KeyStore(async () => { if (w.down) throw new Error('jwks 503'); return w.keys.map((k) => ({ ...k })); }) };
}
test('a normal refresh follows the published set', async () => {
  const { w, store } = world(oct);
  await store.refresh();
  w.keys = [jan];
  await store.refresh();
  assert.deepEqual([store.find('ws-2027-01'), store.find('ws-2026-10')], [jan, null], 'the new set replaces the old one');
});
test('the identity provider is down for an hour, and the API goes on', async () => {
  const { w, store } = world(oct);
  await store.refresh();
  w.down = true;
  for (let i = 0; i < 12; i += 1) await store.refresh();
  assert.deepEqual(store.find('ws-2026-10'), oct, 'a public key stays right while its publisher is down');
});
test('an empty set is a mistake at the other end, not an order', async () => {
  const { w, store } = world(oct);
  await store.refresh();
  w.keys = [];
  await store.refresh();
  assert.deepEqual(store.find('ws-2026-10'), oct);
});
test('an instance that starts during the outage does not take traffic', async () => {
  const { w, store } = world(oct);
  w.down = true;
  await store.refresh();
  assert.equal(store.ready(), false, 'it has never seen a key');
  assert.equal(store.find('ws-2026-10'), null);
  w.down = false;
  await store.refresh();
  assert.equal(store.ready(), true, 'after the first good fetch');
});
test('a distrusted key is gone at once and stays gone', async () => {
  const { store } = world(oct, jan);
  await store.refresh();
  store.distrust('ws-2026-10');
  assert.equal(store.find('ws-2026-10'), null, 'right after the push');
  await store.refresh(); // the CDN still serves the old copy
  assert.equal(store.find('ws-2026-10'), null, 'the refresh brought the bad key back');
  assert.deepEqual(store.find('ws-2027-01'), jan, 'the standby takes over');
});
test('the push also counts when it arrives before the keys', async () => {
  const { store } = world(oct, jan);
  store.distrust('ws-2026-10');
  await store.refresh();
  assert.equal(store.find('ws-2026-10'), null);
});
```

```ts solution
class KeyStore {
  private keys: Key[] = [];
  private distrusted = new Set<string>();

  constructor(private fetchSet: () => Promise<Key[]>) {}

  async refresh(): Promise<void> {
    try {
      const keys = await this.fetchSet();
      if (keys.length > 0) this.keys = keys;
    } catch (e) {
      console.log('key set not refreshed:', (e as Error).message); // an alert in real life
    }
  }

  find(kid: string): Key | null {
    if (this.distrusted.has(kid)) return null;
    return this.keys.find((k) => k.kid === kid) ?? null;
  }

  ready(): boolean {
    return this.keys.length > 0;
  }

  distrust(kid: string): void {
    this.distrusted.add(kid);
  }
}
```

```ts wrong | Deletes the bad key from the copy, and the next refresh brings it back
class KeyStore {
  private keys: Key[] = [];
  private seen = false;
  constructor(private fetchSet: () => Promise<Key[]>) {}
  async refresh(): Promise<void> {
    try { const keys = await this.fetchSet(); if (keys.length > 0) { this.keys = keys; this.seen = true; } } catch { /* keep the old keys */ }
  }
  find(kid: string): Key | null { return this.keys.find((k) => k.kid === kid) ?? null; }
  ready(): boolean { return this.seen; }
  distrust(kid: string): void { this.keys = this.keys.filter((k) => k.kid !== kid); }
}
```

```ts wrong | Accepts an empty set as the new truth
class KeyStore {
  private keys: Key[] = [];
  private seen = false;
  private bad = new Set<string>();
  constructor(private fetchSet: () => Promise<Key[]>) {}
  async refresh(): Promise<void> {
    try { this.keys = await this.fetchSet(); this.seen = true; } catch { /* keep the old keys */ }
  }
  find(kid: string): Key | null { return this.bad.has(kid) ? null : this.keys.find((k) => k.kid === kid) ?? null; }
  ready(): boolean { return this.seen; }
  distrust(kid: string): void { this.bad.add(kid); }
}
```

hint: Fetch into a local variable first. Only a good answer may touch `this.keys`.
hint: Remember the distrusted names in a set of their own, and look there in `find`.
why: Old keys and bad keys look like the same problem and need opposite answers. An old key cannot accept a forgery, so keeping it costs nothing. A bad key can, and no expiry time is short enough for it, so it needs somebody who says so.

## code | forged | Find what was signed behind your back
see: what-can-be-revoked

A CI job's leaked credentials could call the key service, and for some hours Eve signed tokens with `ws-2026-10`. The key is out of use now. Which requests were hers?

The API logged every accepted token without the token itself, and the identity provider logged every token it issued. Write `investigate(accepted, issued, kid)`:

- Look only at accepted requests whose token was signed with `kid`.
- Such a token is genuine when the issuance log has an entry with the same `jti` **and** the same `sub`. Eve can copy a real `jti` into a token for somebody else.
- Return `tokens`, the number of different forged tokens (a token is its `jti` together with its `sub`), and `touched`: for each `sub` in a forged token, the sorted list of routes, without duplicates.

```ts setup
interface Accepted { at: string; kid: string; jti: string; sub: string; route: string }
interface Issued { jti: string; sub: string }
```

```ts starter
function investigate(accepted: Accepted[], issued: Issued[], kid: string): { tokens: number; touched: Record<string, string[]> } {
  const suspicious = accepted.filter((a) => a.kid === kid); // every user of the last three months
  return { tokens: suspicious.length, touched: {} };
}
```

```ts tests
const issued: Issued[] = [{ jti: 'a1', sub: 'u_42' }, { jti: 'a2', sub: 'u_7' }, { jti: 'b1', sub: 'u_42' }];
const seen = (jti: string, sub: string, route: string, kid = 'ws-2026-10'): Accepted => ({ at: '03:10', kid, jti, sub, route });
test('genuine traffic is not reported', () => {
  assert.deepEqual(investigate([seen('a1', 'u_42', 'GET /v1/projects'), seen('a2', 'u_7', 'GET /v1/me')], issued, 'ws-2026-10'), { tokens: 0, touched: {} });
});
test('a token that nobody issued', () => {
  const log = [seen('a1', 'u_42', 'GET /v1/projects'), seen('x9', 'u_42', 'GET /v1/projects/p_19/export')];
  assert.deepEqual(investigate(log, issued, 'ws-2026-10'), { tokens: 1, touched: { u_42: ['GET /v1/projects/p_19/export'] } }, 'only the forged request, although Dana was at work at the same time');
});
test('Eve copies the jti of a real token', () => {
  const log = [seen('a1', 'u_42', 'GET /v1/projects'), seen('a1', 'u_7', 'GET /v1/projects/p_12')];
  assert.deepEqual(investigate(log, issued, 'ws-2026-10'), { tokens: 1, touched: { u_7: ['GET /v1/projects/p_12'] } }, 'a1 was issued to u_42 and not to u_7');
});
test('one forged token used many times is one token', () => {
  const log = [seen('x1', 'u_7', 'GET /b'), seen('x1', 'u_7', 'GET /a'), seen('x1', 'u_7', 'GET /b'), seen('x2', 'u_7', 'GET /a'), seen('x2', 'u_42', 'GET /c')];
  assert.deepEqual(investigate(log, issued, 'ws-2026-10'), { tokens: 3, touched: { u_7: ['GET /a', 'GET /b'], u_42: ['GET /c'] } });
});
test('tokens of the new key are not part of this case', () => {
  assert.deepEqual(investigate([seen('y1', 'u_7', 'GET /a', 'ws-2027-01')], issued, 'ws-2026-10'), { tokens: 0, touched: {} });
});
```

```ts solution
function investigate(accepted: Accepted[], issued: Issued[], kid: string): { tokens: number; touched: Record<string, string[]> } {
  const id = (t: Issued) => JSON.stringify([t.jti, t.sub]);
  const genuine = new Set(issued.map(id));
  const forged = accepted.filter((a) => a.kid === kid && !genuine.has(id(a)));
  const touched: Record<string, string[]> = {};
  for (const { sub, route } of forged) touched[sub] = [...new Set([...(touched[sub] ?? []), route])].sort();
  return { tokens: new Set(forged.map(id)).size, touched };
}
```

```ts wrong | Compares the jti alone, so a copied one looks genuine
function investigate(accepted: Accepted[], issued: Issued[], kid: string): { tokens: number; touched: Record<string, string[]> } {
  const genuine = new Set(issued.map((t) => t.jti));
  const forged = accepted.filter((a) => a.kid === kid && !genuine.has(a.jti));
  const touched: Record<string, string[]> = {};
  for (const { sub, route } of forged) touched[sub] = [...new Set([...(touched[sub] ?? []), route])].sort();
  return { tokens: new Set(forged.map((f) => `${f.jti} ${f.sub}`)).size, touched };
}
```

```ts wrong | Counts requests and calls them tokens
function investigate(accepted: Accepted[], issued: Issued[], kid: string): { tokens: number; touched: Record<string, string[]> } {
  const genuine = new Set(issued.map((t) => `${t.jti} ${t.sub}`));
  const forged = accepted.filter((a) => a.kid === kid && !genuine.has(`${a.jti} ${a.sub}`));
  const touched: Record<string, string[]> = {};
  for (const { sub, route } of forged) touched[sub] = [...new Set([...(touched[sub] ?? []), route])].sort();
  return { tokens: forged.length, touched };
}
```

hint: Put the issued pairs into a `Set`, so that each lookup is quick. `JSON.stringify([jti, sub])` makes one key out of two values.
hint: Filter down to the forged requests first. Both numbers follow from that list.
why: This works only because two logs were kept before anybody needed them: what was issued, and what was accepted. Neither holds a token, so neither is a new leak. Without them the honest answer to "what did Eve see?" would be "any of it".

## sort | modes | Decide what each part does in an outage
see: fail-modes

The identity provider has been down for ten minutes. Sort the cases. A useful question for each one: what does an attacker gain if you go on?

item: The API verifies a signature with keys it fetched 15 minutes ago || Go on as usual || A stale public key cannot accept a forgery.
item: A list of projects is requested with a valid token, and the revoked-subjects list is 10 minutes old || Go on as usual || Ordinary routes never read that list. They already accept a delay of one token lifetime.
item: Dana opens a page in the web app, where she has a session || Go on as usual || The session lives in WorkSphere's own database. Only features that need a new token fail.
item: An export is requested, and the revoked-subjects list is 10 minutes old || Refuse for now || Past 5 minutes 30 seconds the list can no longer protect this route, and a thief could be waiting for exactly that.
item: An admin changes the payment method, and introspection does not answer || Refuse for now || The change can be tried again later. A revocation bypass cannot be taken back.
item: A new API instance starts and cannot fetch the key set || Refuse for now || It stays out of rotation until it has keys.
item: Nobody can refresh, so the API accepts expired tokens for one more hour || Never do this || An attacker who can cause an outage could then keep a revoked token alive.
item: The key set is missing, so the API reads the claims without checking the signature || Never do this || Anyone can write claims. That is not a degraded mode, it is no authentication.

hint: "Refuse for now" fits when the missing answer was the reason the check exists.
why: Two proposals ended up under "never", and both sound helpful at 09:10 on a bad morning. That is the reason to decide it now and write it into an ADR: during the outage, somebody will suggest them again.
