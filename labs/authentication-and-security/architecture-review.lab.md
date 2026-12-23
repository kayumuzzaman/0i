---
title: Audit the whole system, not one part at a time
minutes: 40
goal: Compute what still works after a disablement, find the grants that nothing ends, and prove that every service refuses what it should.
---
The assessor does not want to hear that each component is correct. She wants to know what the system guarantees when Globex disables Omar at 14:02:00, and she wants numbers. Times below are seconds counted from that moment.

## code | survives | State what still works, and until when
see: lifecycle

Write `lastWorks(cred, design)`. It returns how many seconds after the disablement the credential can still succeed, in the worst case. `0` means it stops with the next request.

- A session, a refresh token and an introspected call stop at once.
- An access token lives `design.lifetime` seconds, and the API accepts it for `design.tolerance` seconds more. The worst case is a token issued in the last second before the disablement: count it as issued at second 0.
- On a route class listed in `design.listChecked`, the revoked-subjects list ends it after `design.listDelay` seconds, if that is sooner.
- An exchanged token that was issued at second 0 lives `design.exchanged` seconds, plus the same tolerance. New exchanges are refused.

```ts setup
type Cred = 'session' | 'refresh' | 'introspected' | 'read-token' | 'write-token' | 'exchanged';
interface Design { lifetime: number; tolerance: number; listDelay: number; listChecked: ('read' | 'write')[]; exchanged: number }
const FINAL: Design = { lifetime: 300, tolerance: 30, listDelay: 60, listChecked: ['write'], exchanged: 120 };
```

```ts starter
function lastWorks(cred: Cred, design: Design): number {
  return 0; // "We revoked all access immediately."
}
```

```ts tests
const all: Cred[] = ['session', 'refresh', 'introspected', 'read-token', 'write-token', 'exchanged'];
const table = (d: Design) => Object.fromEntries(all.map((c) => [c, lastWorks(c, d)]));
test('the final architecture', () => {
  assert.deepEqual(table(FINAL), { session: 0, refresh: 0, introspected: 0, 'read-token': 330, 'write-token': 60, exchanged: 150 });
});
test('Stage 4: fifteen minutes and no list', () => {
  const d = { ...FINAL, lifetime: 900, listChecked: [] };
  assert.equal(lastWorks('write-token', d), 930);
  assert.equal(lastWorks('read-token', d), 930);
});
test('checking the list on reads too', () => {
  assert.equal(lastWorks('read-token', { ...FINAL, listChecked: ['read', 'write'] }), 60);
});
test('a slow list is no worse than expiry', () => {
  assert.equal(lastWorks('write-token', { ...FINAL, listDelay: 600 }), 330);
});
```

```ts solution
function lastWorks(cred: Cred, design: Design): number {
  if (cred === 'session' || cred === 'refresh' || cred === 'introspected') return 0;
  if (cred === 'exchanged') return design.exchanged + design.tolerance;
  const expiry = design.lifetime + design.tolerance;
  const route = cred === 'read-token' ? 'read' : 'write';
  return design.listChecked.includes(route) ? Math.min(expiry, design.listDelay) : expiry;
}
```

```ts wrong | Forgets the clock tolerance
function lastWorks(cred: Cred, design: Design): number {
  if (cred === 'session' || cred === 'refresh' || cred === 'introspected') return 0;
  if (cred === 'exchanged') return design.exchanged;
  const route = cred === 'read-token' ? 'read' : 'write';
  return design.listChecked.includes(route) ? Math.min(design.lifetime, design.listDelay) : design.lifetime;
}
```

```ts wrong | Lets the list speak for every route
function lastWorks(cred: Cred, design: Design): number {
  if (cred === 'session' || cred === 'refresh' || cred === 'introspected') return 0;
  if (cred === 'exchanged') return design.exchanged + design.tolerance;
  return design.listChecked.length ? Math.min(design.lifetime + design.tolerance, design.listDelay) : design.lifetime + design.tolerance;
}
```

hint: Three kinds of credential are looked up on each use. Deal with them first.
why: This function is the table that goes to Acme. Every number in it is a consequence of one setting, so a proposal to change a setting can be answered with the row that it moves.

## code | orphans | Find the grants that nothing ends
see: grants

A grant outlives the click that made it. Write `orphaned(grants, events)`. A grant is orphaned when something that should have ended it has happened, and it is still active. Return the ids.

These end a grant:

- `user-disabled` for the person it belongs to;
- `left-workspace` for that person **and** that workspace;
- `expired`: the grant's `expiresAt` is at or before `now`.

A SCIM connector and a worker client belong to no person (`user` is `null`), so only expiry can end them here.

```ts setup
interface Grant { id: string; kind: string; user: string | null; workspace: string; active: boolean; expiresAt?: number }
type Event = { type: 'user-disabled'; user: string } | { type: 'left-workspace'; user: string; workspace: string };
```

```ts starter
function orphaned(grants: Grant[], events: Event[], now: number): string[] {
  return grants.filter((g) => !g.active).map((g) => g.id);
}
```

```ts tests
const g = (id: string, kind: string, user: string | null, workspace: string, active = true, expiresAt?: number): Grant =>
  ({ id, kind, user, workspace, active, expiresAt });
const grants = [
  g('orbit-omar', 'calendar', 'u_88', 'w_studio'),
  g('tv-omar', 'device', 'u_88', 'w_studio', false),
  g('orbit-dana-acme', 'calendar', 'u_42', 'w_acme'),
  g('orbit-dana-studio', 'calendar', 'u_42', 'w_studio'),
  g('link-old', 'share-link', 'u_7', 'w_acme', true, 500),
  g('link-new', 'share-link', 'u_7', 'w_acme', true, 5000),
  g('scim-acme', 'scim', null, 'w_acme'),
];
const events: Event[] = [{ type: 'user-disabled', user: 'u_88' }, { type: 'left-workspace', user: 'u_42', workspace: 'w_acme' }];
test('a disabled person keeps nothing', () => {
  const out = orphaned(grants, events, 1000);
  assert.ok(out.includes('orbit-omar'), 'the calendar connection of a disabled user is still active');
  assert.ok(!out.includes('tv-omar'), 'it was revoked already');
});
test('leaving one workspace ends the grants of that workspace only', () => {
  const out = orphaned(grants, events, 1000);
  assert.ok(out.includes('orbit-dana-acme'));
  assert.ok(!out.includes('orbit-dana-studio'), 'Dana is still in Studio North');
});
test('an expired link is found, a live one is not', () => {
  assert.deepEqual(orphaned(grants, [], 1000), ['link-old']);
  assert.deepEqual(orphaned(grants, [], 500), ['link-old'], 'expiresAt itself counts as expired');
});
test('nothing else is reported', () => {
  assert.deepEqual(orphaned(grants, events, 1000).sort(), ['link-old', 'orbit-dana-acme', 'orbit-omar']);
});
```

```ts solution
function orphaned(grants: Grant[], events: Event[], now: number): string[] {
  const ended = (g: Grant) =>
    (g.expiresAt !== undefined && g.expiresAt <= now) ||
    events.some((e) => e.user === g.user && (e.type === 'user-disabled' || e.workspace === g.workspace));
  return grants.filter((g) => g.active && ended(g)).map((g) => g.id);
}
```

```ts wrong | Ends every grant of a person who left one workspace
function orphaned(grants: Grant[], events: Event[], now: number): string[] {
  return grants
    .filter((g) => g.active && ((g.expiresAt !== undefined && g.expiresAt <= now) || events.some((e) => e.user === g.user)))
    .map((g) => g.id);
}
```

hint: `events.some(...)` answers "has anything happened that ends this grant?". Check the person first, then the kind of event.
why: The review makes each grant name how it ends, and then checks that the ending is wired up. A report like this one, run every night, is how you learn that a wire has come loose.

## code | boundary | Probe a service from inside the network
see: boundaries

The gateway validates every token, so a team stopped validating in one service. Write `failing(services, call)`. It returns the names of the services that accept something they must refuse.

Call each service directly, over a valid mTLS channel as `gateway`. A correct service named `billing` accepts an exchanged token only when `aud` is `billing`, `act` is `projects` and the mTLS peer is `projects` too. It refuses a request with no token even when an `X-User-Id` header is present.

Your probe of `act` needs a second channel: `call(service, peer, request)` lets you choose which workload you are.

```ts setup
interface Req { token?: { sub: string; aud: string; act?: string }; headers?: Record<string, string> }
type Call = (service: string, peer: string, req: Req) => number; // the HTTP status
```

```ts starter
function failing(services: string[], call: Call): string[] {
  return services.filter((s) => call(s, 'gateway', {}) === 200);
}
```

```ts tests
type Flaw = 'ok' | 'trusts-header' | 'no-audience' | 'any-actor' | 'ignores-peer';
function world(flaws: Record<string, Flaw>): Call {
  return (service, peer, req) => {
    const flaw = flaws[service];
    if (!req.token) return flaw === 'trusts-header' && req.headers?.['X-User-Id'] ? 200 : 401;
    if (flaw !== 'no-audience' && req.token.aud !== service) return 401;
    const act = req.token.act;
    if (flaw !== 'any-actor' && act !== 'projects') return 403;
    if (flaw !== 'ignores-peer' && act !== peer) return 403;
    return 200;
  };
}
const services = ['billing', 'search', 'notifications', 'files', 'reports'];
test('five correct services pass', () => {
  assert.deepEqual(failing(services, world({ billing: 'ok', search: 'ok', notifications: 'ok', files: 'ok', reports: 'ok' })), []);
});
test('each hole is found', () => {
  const found = failing(services, world({ billing: 'ok', search: 'trusts-header', notifications: 'no-audience', files: 'any-actor', reports: 'ignores-peer' }));
  assert.ok(found.includes('search'), 'one service believes an identity header');
  assert.ok(found.includes('notifications'), 'one service takes a token meant for someone else');
  assert.ok(found.includes('files'), 'one service takes a token from a caller that is not on its list');
  assert.ok(found.includes('reports'), 'one service does not compare the actor with the mTLS peer');
  assert.ok(!found.includes('billing'), 'the correct service was reported');
});
```

```ts solution
function failing(services: string[], call: Call): string[] {
  return services.filter((service) => {
    const token = (aud: string, act?: string) => ({ token: { sub: 'u_7', aud, act } });
    const mustRefuse = [
      call(service, 'gateway', { headers: { 'X-User-Id': 'u_7' } }),
      call(service, 'projects', token('https://api.worksphere.example', 'projects')),
      call(service, 'gateway', token(service)),
      call(service, 'search-worker', token(service, 'search-worker')),
      call(service, 'search-worker', token(service, 'projects')),
    ];
    return mustRefuse.includes(200);
  });
}
```

```ts wrong | Never presents somebody else's exchanged token
function failing(services: string[], call: Call): string[] {
  return services.filter((service) => [
    call(service, 'gateway', { headers: { 'X-User-Id': 'u_7' } }),
    call(service, 'projects', { token: { sub: 'u_7', aud: 'https://api.worksphere.example', act: 'projects' } }),
    call(service, 'search-worker', { token: { sub: 'u_7', aud: service, act: 'search-worker' } }),
  ].includes(200));
}
```

hint: One probe for each hole: an identity header and no token, the edge token, an actor that is not allowed, and an allowed actor that is not who is calling.
hint: The last one is a token that says `act: 'projects'`, presented by another workload.
why: The review did the first of these probes in staging against all five services. A boundary between two of your own components is still a boundary, and only a request that skips the gateway shows whether anyone checks it.
