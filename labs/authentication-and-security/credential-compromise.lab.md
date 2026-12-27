---
title: Run the incident, then close the side door
minutes: 45
goal: Find the live credential in a log without touching it, contain it in the right order while an attacker keeps trying, state the honest timings, and write a recovery check that a stolen password cannot pass.
---
It is Wednesday, 09:12 UTC. A refresh token for Priya sits in the log aggregator, and you are on the incident. Everything here runs against toy services in this page.

## code | triage | Find the live token without spending it
see: triage

Write `liveTokens(log, idp)`. It returns the hashes of the logged refresh tokens that are still live, in the order in which they appear.

A token in the log follows `refresh_token=` and ends at `&`, a space or the end of the line. Look each one up by its hash with `idp.status`, which answers `'live'`, `'rotated'`, `'revoked'` or `'unknown'`. Never call `idp.refresh`: it consumes a live token, and a rotated one revokes the family before you have decided anything.

```ts setup
type Status = 'live' | 'rotated' | 'revoked' | 'unknown';
const hash = (token: string) => `sha256:${[...token].reverse().join('')}`; // stands in for SHA-256
class Idp {
  refreshCalls = 0;
  lookups: string[] = [];
  constructor(private byHash: Map<string, Status>) {}
  status(tokenHash: string): Status { this.lookups.push(tokenHash); return this.byHash.get(tokenHash) ?? 'unknown'; }
  refresh(_token: string) { this.refreshCalls += 1; }
}
```

```ts starter
function liveTokens(log: string[], idp: Idp): string[] {
  return [];
}
```

```ts tests
const line = (t: string) => `grant_type=refresh_token&client_id=ws-mobile-legacy&refresh_token=${t}`;
function world() {
  const log = ['POST https://id.worksphere.example/token', line('EXAMPLE-rt-1'), line('EXAMPLE-rt-2'),
    'net.error #4471 timeout', `refresh_token=EXAMPLE-rt-3&client_id=ws-mobile-legacy`, line('EXAMPLE-rt-4') + ' (retry)'];
  const idp = new Idp(new Map<string, Status>([[hash('EXAMPLE-rt-1'), 'rotated'], [hash('EXAMPLE-rt-2'), 'rotated'],
    [hash('EXAMPLE-rt-3'), 'revoked'], [hash('EXAMPLE-rt-4'), 'live']]));
  return { log, idp };
}
test('it finds the one token that still works', () => {
  const { log, idp } = world();
  assert.deepEqual(liveTokens(log, idp), [hash('EXAMPLE-rt-4')]);
});
test('nothing is presented to the token endpoint', () => {
  const { log, idp } = world();
  liveTokens(log, idp);
  assert.equal(idp.refreshCalls, 0, 'calls to refresh');
});
test('only hashes leave your script', () => {
  const { log, idp } = world();
  liveTokens(log, idp);
  assert.equal(idp.lookups.length, 4, 'one lookup for each logged token');
  assert.ok(idp.lookups.every((v) => v.startsWith('sha256:')), 'a raw token was sent to the admin API');
});
```

```ts solution
function liveTokens(log: string[], idp: Idp): string[] {
  const found: string[] = [];
  for (const entry of log) {
    const match = /(?:^|[&\s])refresh_token=([^&\s]+)/.exec(entry);
    if (!match) continue;
    const h = hash(match[1]);
    if (idp.status(h) === 'live') found.push(h);
  }
  return found;
}
```

```ts wrong | Tries each token to see whether it works
function liveTokens(log: string[], idp: Idp): string[] {
  const found: string[] = [];
  for (const entry of log) {
    const match = /(?:^|[&\s])refresh_token=([^&\s]+)/.exec(entry);
    if (!match) continue;
    idp.refresh(match[1]);
    if (idp.status(hash(match[1])) === 'live') found.push(hash(match[1]));
  }
  return found;
}
```

hint: A regular expression with one group is enough: `refresh_token=([^&\s]+)`. `grant_type=refresh_token&` has no `=` after those words, so it does not match.
why: In the incident, 36 of 37 tokens were already dead and one was live. You learned that from records, so the token never reached a ticket, a chat or the token endpoint.

## code | contain | Contain it while the attacker keeps trying
see: contain

Write `contain(world, sub)`. The attacker holds the leaked refresh token and **tries it again after every step you take**. A successful refresh gives them a new refresh token and a new access token.

When you finish, the attacker must get nothing more on high-risk routes, after the list has had 60 seconds to reach the API. Other people must not notice, and Priya must be able to sign in again. Use the chapter's order, and change nothing that was not exposed.

```ts setup
interface Access { sub: string; iat: number }
class World {
  now = 34_440; // 09:34, in seconds
  signingKey = 'ws-2026-10';
  diagnostics = true;
  private families = [{ sub: 'u_7', rt: 'leaked-rt', live: true }, { sub: 'u_7', rt: 'priya-laptop', live: true },
    { sub: 'u_42', rt: 'dana-phone', live: true }];
  private sessions = [{ sub: 'u_7', live: true }, { sub: 'u_42', live: true }];
  private cutoff = new Map<string, number>();
  private n = 0;
  attacker: { rt: string; access: Access[] } = { rt: 'leaked-rt', access: [] };

  constructor() { this.attack(); }
  private attack() {
    const next = this.refresh(this.attacker.rt);
    if (next) { this.attacker.rt = next.rt; this.attacker.access.push(next.access); }
  }
  private step(change: () => void) { change(); this.now += 5; this.attack(); }

  // What you can do:
  revokeFamilies(sub: string) { this.step(() => this.families.forEach((f) => { if (f.sub === sub) f.live = false; })); }
  revokeSessions(sub: string) { this.step(() => this.sessions.forEach((s) => { if (s.sub === sub) s.live = false; })); }
  /** High-risk routes reject this subject's tokens issued at or before `before`. */
  pushRevokedSubject(sub: string, before: number) { this.step(() => this.cutoff.set(sub, before)); }
  stopDiagnostics() { this.step(() => { this.diagnostics = false; }); }
  rotateSigningKey() { this.step(() => { this.signingKey = 'emergency-key'; }); }

  // What the tests use:
  refresh(rt: string) {
    const f = this.families.find((x) => x.rt === rt && x.live);
    if (!f) return null;
    f.rt = `rt-${(this.n += 1)}`;
    return { rt: f.rt, access: { sub: f.sub, iat: this.now } };
  }
  highRisk(t: Access): 200 | 401 { return t.iat <= (this.cutoff.get(t.sub) ?? -1) ? 401 : 200; }
  signIn(sub: string): Access { this.now += 1; return { sub, iat: this.now }; }
  liveSessions(sub: string) { return this.sessions.filter((s) => s.sub === sub && s.live).length; }
}
```

```ts starter
function contain(world: World, sub: string): void {
  world.rotateSigningKey(); // "to be safe"
}
```

```ts tests
function run() { const w = new World(); contain(w, 'u_7'); w.now += 60; return w; }
test('the attacker can no longer refresh', () => {
  const w = run();
  assert.equal(w.refresh(w.attacker.rt), null);
});
test('no access token of the attacker works on a high-risk route', () => {
  const w = run();
  const working = w.attacker.access.filter((t) => w.highRisk(t) === 200);
  assert.equal(working.length, 0, 'tokens minted during your response still work. What can mint must be stopped before you set the cutoff');
});
test('everything else of Priya is gone too', () => {
  const w = run();
  assert.equal(w.refresh('priya-laptop'), null, 'her other refresh-token family');
  assert.equal(w.liveSessions('u_7'), 0, 'her web sessions');
});
test('the source of the leak is closed', () => {
  assert.equal(run().diagnostics, false, 'the next refresh from the tablet would be logged again');
});
test('Priya can sign in again, and Dana never noticed', () => {
  const w = run();
  assert.equal(w.highRisk(w.signIn('u_7')), 200, 'a cutoff is a time, not a ban');
  assert.equal(w.liveSessions('u_42'), 1);
  assert.ok(w.refresh('dana-phone'), 'Dana can still refresh');
});
test('nothing is changed that was not exposed', () => {
  assert.equal(run().signingKey, 'ws-2026-10', 'a leaked refresh token says nothing about the signing key');
});
```

```ts solution
function contain(world: World, sub: string): void {
  world.revokeFamilies(sub);
  world.revokeSessions(sub);
  world.pushRevokedSubject(sub, world.now);
  world.stopDiagnostics();
}
```

```ts wrong | Sets the cutoff first, while the attacker can still mint newer tokens
function contain(world: World, sub: string): void {
  world.pushRevokedSubject(sub, world.now);
  world.revokeFamilies(sub);
  world.revokeSessions(sub);
  world.stopDiagnostics();
}
```

```ts wrong | Bans the person instead of the credentials
function contain(world: World, sub: string): void {
  world.revokeFamilies(sub);
  world.revokeSessions(sub);
  world.pushRevokedSubject(sub, Infinity);
  world.stopDiagnostics();
}
```

```ts wrong | Stops at the refresh tokens and leaves the minted access tokens alone
function contain(world: World, sub: string): void {
  world.revokeFamilies(sub);
  world.revokeSessions(sub);
  world.stopDiagnostics();
}
```

hint: Order: what can mint new credentials, then what is already minted, then the source.
hint: Take the cutoff time when nothing can mint any more. `world.now` moves with every step.
why: With the cutoff first, the attacker's next refresh produces a token that is newer than the cutoff, and high-risk routes accept it for five more minutes. The order is not tidiness.

## number | honest | Write the sentence for Acme
see: honest

Families are revoked at exactly 09:34:00. The revoked-subjects push goes out at 09:35:00, and each API instance reloads its copy at most 60 seconds later. Access tokens live 5 minutes and the API allows 30 seconds of clock tolerance. Count seconds **from 09:34:00**, for the worst case.

field: Until high-risk endpoints reject every older token || 120 || 0 || seconds
field: Until ordinary endpoints reject every older token || 330 || 0 || seconds

hint: High-risk endpoints wait for the push and then for the cache.
hint: The worst case for an ordinary endpoint is a token minted just before 09:34:00.
why: "We revoked all access immediately" would be false for two minutes on one kind of route and five and a half on the other. The customer can plan around a true number.

## code | recover | Do not let recovery be the weak door
see: recovery-redesign

Write `complete(c, proofs, now, deps)` for a local account. It returns `'done'`, `'wait'` or `'refused'`.

- A case that is not `open` is refused.
- Until `c.holdUntil` the answer is `'wait'`, and **no code may be spent** by trying early.
- `deps.verify(proof)` returns the kind of a valid proof, or `null`. It spends a recovery code that it accepts.
- Success needs two independent proofs: a saved code and an issued code, or one of those codes and the password (`'password'`).
- On success call `deps.revokeAll()`, then `deps.notifyAll()`, and set `c.status` to `'completed'`.

```ts setup
type Kind = 'saved_code' | 'issued_code' | 'password';
interface Case { status: 'open' | 'canceled' | 'completed'; holdUntil: number }
interface Deps { verify(proof: string): Kind | null; revokeAll(): void; notifyAll(): void }
```

```ts starter
function complete(c: Case, proofs: string[], now: number, deps: Deps): 'done' | 'wait' | 'refused' {
  const kinds = proofs.map((p) => deps.verify(p)).filter(Boolean);
  if (kinds.length < 2) return 'refused';
  c.status = 'completed';
  return 'done';
}
```

```ts tests
function world(status: Case['status'] = 'open') {
  const good = new Map<string, Kind>([['pw', 'password'], ['saved-1', 'saved_code'], ['saved-2', 'saved_code'], ['mail-1', 'issued_code']]);
  const log: string[] = [];
  const deps: Deps = {
    verify(p) { const k = good.get(p) ?? null; if (k && k !== 'password') { good.delete(p); log.push(`spent ${p}`); } return k; },
    revokeAll: () => { log.push('revoked'); }, notifyAll: () => { log.push('notified'); },
  };
  return { c: { status, holdUntil: 1000 } as Case, deps, log };
}
const tried = (proofs: string[]) => { const w = world(); return complete(w.c, proofs, 2000, w.deps); };
test('the password alone is not enough, and neither is one code', () => {
  assert.equal(tried(['pw']), 'refused');
  assert.equal(tried(['saved-1']), 'refused');
});
test('the same kind of proof twice is one proof', () => {
  assert.equal(tried(['pw', 'pw']), 'refused', 'Eve typed the reused password twice');
  assert.equal(tried(['saved-1', 'saved-2']), 'refused', 'two codes from the same printed sheet');
});
test('two independent proofs succeed', () => {
  assert.equal(tried(['saved-1', 'pw']), 'done');
  assert.equal(tried(['mail-1', 'pw']), 'done');
  assert.equal(tried(['saved-1', 'mail-1']), 'done');
});
test('trying during the hold costs nothing', () => {
  const w = world();
  assert.equal(complete(w.c, ['saved-1', 'pw'], 999, w.deps), 'wait');
  assert.deepEqual(w.log, [], 'something was spent or changed during the hold');
  assert.equal(complete(w.c, ['saved-1', 'pw'], 1000, w.deps), 'done', 'the same code works when the hold ends');
});
test('success ends every session and tells the owner', () => {
  const w = world();
  complete(w.c, ['saved-1', 'pw'], 2000, w.deps);
  assert.deepEqual(w.log, ['spent saved-1', 'revoked', 'notified']);
  assert.equal(complete(w.c, ['saved-2', 'pw'], 2001, w.deps), 'refused', 'a completed case cannot be used again');
});
test('a case that the owner canceled stays dead', () => {
  const w = world('canceled');
  assert.equal(complete(w.c, ['saved-1', 'pw'], 2000, w.deps), 'refused');
});
```

```ts solution
function complete(c: Case, proofs: string[], now: number, deps: Deps): 'done' | 'wait' | 'refused' {
  if (c.status !== 'open') return 'refused';
  if (now < c.holdUntil) return 'wait';
  const kinds = new Set(proofs.map((p) => deps.verify(p)));
  const codes = (['saved_code', 'issued_code'] as const).filter((k) => kinds.has(k)).length;
  if (!(codes === 2 || (codes === 1 && kinds.has('password')))) return 'refused';
  deps.revokeAll();
  deps.notifyAll();
  c.status = 'completed';
  return 'done';
}
```

```ts wrong | Counts proofs instead of kinds of proof
function complete(c: Case, proofs: string[], now: number, deps: Deps): 'done' | 'wait' | 'refused' {
  if (c.status !== 'open') return 'refused';
  if (now < c.holdUntil) return 'wait';
  const kinds = proofs.map((p) => deps.verify(p)).filter(Boolean);
  if (kinds.length < 2) return 'refused';
  deps.revokeAll();
  deps.notifyAll();
  c.status = 'completed';
  return 'done';
}
```

```ts wrong | Checks the proofs before the hold and spends the codes
function complete(c: Case, proofs: string[], now: number, deps: Deps): 'done' | 'wait' | 'refused' {
  if (c.status !== 'open') return 'refused';
  const kinds = new Set(proofs.map((p) => deps.verify(p)));
  const codes = (['saved_code', 'issued_code'] as const).filter((k) => kinds.has(k)).length;
  if (!(codes === 2 || (codes === 1 && kinds.has('password')))) return 'refused';
  if (now < c.holdUntil) return 'wait';
  deps.revokeAll();
  deps.notifyAll();
  c.status = 'completed';
  return 'done';
}
```

hint: Status first, then the clock, then the proofs.
hint: A `Set` of the kinds collapses repeats. Count how many of the two code kinds it holds.
why: Recovery is a second way to sign in. It is as strong as the weakest combination that it accepts, and Eve already had the password.
