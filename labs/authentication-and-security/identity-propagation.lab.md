---
title: Carry Dana's identity without trusting a header
minutes: 45
goal: Strip forged identity headers, exchange a token for one that fits a single service, make that service check who is presenting it, and stop notifications from acting as everybody.
---
WorkSphere has split into services, and "who is this for?" has become a network message. Maya's first draft answered it with an `X-User-Id` header. You will build the answer that survives Eve.

Signature checks are done for you here. The lab is about what a service may conclude **after** a token has verified.

## code | strip | Strip what the client may not say
see: headers

The gateway forwards requests to projects. Write `forward(headers)`. It receives the client's headers as name and value pairs, possibly with repeats, and returns them without any identity header: every name that starts with `x-user` or `x-forwarded-user`, or is `x-workspace-id`, in any mix of capitals. Everything else passes unchanged and in order.

```ts starter
function forward(headers: [string, string][]): [string, string][] {
  return headers;
}
```

```ts tests
test('the token and ordinary headers pass', () => {
  const h: [string, string][] = [['Authorization', 'Bearer EXAMPLE'], ['Accept', 'application/json']];
  assert.deepEqual(forward(h), h);
});
test('identity headers are removed however they are written', () => {
  assert.deepEqual(forward([['X-User-Id', 'u_7'], ['x-user-id', 'u_7'], ['X-USER-ROLE', 'admin'], ['X-Forwarded-User', 'priya'], ['X-Workspace-Id', 'w_acme']]), []);
});
test('every copy goes, not only the first', () => {
  assert.deepEqual(forward([['X-User-Id', 'u_91'], ['Accept', '*/*'], ['X-User-Id', 'u_7']]), [['Accept', '*/*']]);
});
```

```ts solution
function forward(headers: [string, string][]): [string, string][] {
  return headers.filter(([name]) => !/^(x-user|x-forwarded-user|x-workspace-id$)/i.test(name));
}
```

```ts wrong | Matches one spelling of one header
function forward(headers: [string, string][]): [string, string][] {
  return headers.filter(([name]) => name !== 'X-User-Id');
}
```

```ts wrong | Removes the first copy it finds
function forward(headers: [string, string][]): [string, string][] {
  const out = [...headers];
  for (const bad of ['x-user-id', 'x-user-role', 'x-forwarded-user', 'x-workspace-id']) {
    const i = out.findIndex(([name]) => name.toLowerCase() === bad);
    if (i >= 0) out.splice(i, 1);
  }
  return out;
}
```

hint: Lower-case the name before comparing, or use a regular expression with the `i` flag.
hint: `filter` looks at every pair, so repeats are handled for free.
why: Stripping is defense in depth. The real fix is that no service reads these headers, because a request can also reach a service without passing the gateway at all.

## code | exchange | Exchange a token for one hop
see: token-exchange

Write `exchange(request, now)`, the identity provider's side. The signatures of both tokens are already verified, and `request.certificate` is the workload name from the client's TLS certificate. Return `{ error }` or `{ claims }`.

1. `invalid_request`: there is no actor token (WorkSphere refuses impersonation), either token has expired, the actor token's `sub` is not the certificate's workload, or the subject token's `aud` is not the public API.
2. `invalid_target`: `POLICY` has no entry for this actor and `resource`.
3. `invalid_scope`: a requested scope is not in that entry, **or** it is a public API scope (`projects:…`) that the subject token does not have. No scope is ever added or silently dropped.
4. Otherwise the claims are: `sub` of the subject, `aud` the resource, `scope` as requested, `act: { sub: actor }`, `iat` now, and `exp` 120 seconds ahead but **never later than the subject token's**.

```ts setup
interface Token { sub: string; aud: string; scope: string; exp: number; act?: { sub: string } }
interface Request { subjectToken: Token; actorToken?: Token; certificate: string; resource: string; scope: string }
interface Claims { sub: string; aud: string; scope: string; act: { sub: string }; iat: number; exp: number }
type Result = { claims: Claims } | { error: 'invalid_request' | 'invalid_target' | 'invalid_scope' };
const API = 'https://api.worksphere.example';
const BILLING = 'https://billing.internal.worksphere.example';
const PROJECTS = 'https://projects.internal.worksphere.example';
const POLICY: Record<string, string[]> = {
  [`ws-svc-projects ${BILLING}`]: ['billing:read'],
  [`ws-svc-notifications ${PROJECTS}`]: ['projects:read'],
};
```

```ts starter
function exchange(request: Request, now: number): Result {
  const { subjectToken, resource, scope } = request;
  return { claims: { ...subjectToken, aud: resource, scope, act: { sub: request.certificate }, iat: now, exp: now + 3600 } };
}
```

```ts tests
const NOW = 1_792_742_400;
const dana: Token = { sub: 'u_42', aud: API, scope: 'projects:read projects:write', exp: NOW + 300 };
const workload = (sub: string): Token => ({ sub, aud: 'https://id.worksphere.example', scope: '', exp: NOW + 600 });
const req = (over: Partial<Request> = {}): Request => ({ subjectToken: dana, actorToken: workload('ws-svc-projects'), certificate: 'ws-svc-projects', resource: BILLING, scope: 'billing:read', ...over });
const notify = { actorToken: workload('ws-svc-notifications'), certificate: 'ws-svc-notifications', resource: PROJECTS };

test('projects gets a two-minute token for billing, in Dana’s name', () => {
  assert.deepEqual(exchange(req(), NOW), { claims: { sub: 'u_42', aud: BILLING, scope: 'billing:read', act: { sub: 'ws-svc-projects' }, iat: NOW, exp: NOW + 120 } });
});
test('no actor token, no exchange', () => {
  assert.deepEqual(exchange(req({ actorToken: undefined }), NOW), { error: 'invalid_request' });
});
test('a neighbor’s leaked workload token does not make you the neighbor', () => {
  assert.deepEqual(exchange(req({ certificate: 'ws-svc-search' }), NOW), { error: 'invalid_request' });
});
test('only live tokens made for the public API are exchanged', () => {
  assert.deepEqual(exchange(req({ subjectToken: { ...dana, exp: NOW } }), NOW), { error: 'invalid_request' }, 'expired subject');
  assert.deepEqual(exchange(req({ actorToken: { ...workload('ws-svc-projects'), exp: NOW - 1 } }), NOW), { error: 'invalid_request' }, 'expired actor');
  assert.deepEqual(exchange(req({ subjectToken: { ...dana, aud: 'ws-web' } }), NOW), { error: 'invalid_request' }, 'an ID token is not a subject token here');
});
test('the policy says who may ask for which service', () => {
  assert.deepEqual(exchange(req({ actorToken: workload('ws-svc-search'), certificate: 'ws-svc-search' }), NOW), { error: 'invalid_target' });
  assert.deepEqual(exchange(req({ scope: 'billing:write' }), NOW), { error: 'invalid_scope' });
  assert.deepEqual(exchange(req({ scope: 'billing:read billing:write' }), NOW), { error: 'invalid_scope' });
});
test('a public scope cannot grow on the way through', () => {
  assert.ok('claims' in exchange(req({ ...notify, scope: 'projects:read' }), NOW));
  assert.deepEqual(exchange(req({ ...notify, scope: 'projects:read', subjectToken: { ...dana, scope: 'openid' } }), NOW), { error: 'invalid_scope' }, 'Dana’s token never had projects:read');
});
test('an exchange never outlives the token it came from', () => {
  const result = exchange(req({ subjectToken: { ...dana, exp: NOW + 40 } }), NOW);
  assert.equal('claims' in result && result.claims.exp, NOW + 40);
});
```

```ts solution
function exchange(request: Request, now: number): Result {
  const { subjectToken: subject, actorToken: actor, certificate, resource, scope } = request;
  if (!actor || subject.exp <= now || actor.exp <= now || actor.sub !== certificate || subject.aud !== API) return { error: 'invalid_request' };
  const allowed = POLICY[`${actor.sub} ${resource}`];
  if (!allowed) return { error: 'invalid_target' };
  const held = subject.scope.split(' ');
  if (!scope.split(' ').every((s) => allowed.includes(s) && (!s.startsWith('projects:') || held.includes(s)))) return { error: 'invalid_scope' };
  return { claims: { sub: subject.sub, aud: resource, scope, act: { sub: actor.sub }, iat: now, exp: Math.min(now + 120, subject.exp) } };
}
```

```ts wrong | Believes the actor token without looking at the certificate
function exchange(request: Request, now: number): Result {
  const { subjectToken: subject, actorToken: actor, resource, scope } = request;
  if (!actor || subject.exp <= now || actor.exp <= now || subject.aud !== API) return { error: 'invalid_request' };
  const allowed = POLICY[`${actor.sub} ${resource}`];
  if (!allowed) return { error: 'invalid_target' };
  if (!scope.split(' ').every((s) => allowed.includes(s) && (!s.startsWith('projects:') || subject.scope.split(' ').includes(s)))) return { error: 'invalid_scope' };
  return { claims: { sub: subject.sub, aud: resource, scope, act: { sub: actor.sub }, iat: now, exp: Math.min(now + 120, subject.exp) } };
}
```

```ts wrong | Lets the policy hand out a scope the user never had, for two full minutes
function exchange(request: Request, now: number): Result {
  const { subjectToken: subject, actorToken: actor, certificate, resource, scope } = request;
  if (!actor || subject.exp <= now || actor.exp <= now || actor.sub !== certificate || subject.aud !== API) return { error: 'invalid_request' };
  const allowed = POLICY[`${actor.sub} ${resource}`];
  if (!allowed) return { error: 'invalid_target' };
  if (!scope.split(' ').every((s) => allowed.includes(s))) return { error: 'invalid_scope' };
  return { claims: { sub: subject.sub, aud: resource, scope, act: { sub: actor.sub }, iat: now, exp: now + 120 } };
}
```

hint: The policy key is the actor, a space and the resource.
hint: Check the whole list with `every`. A request that is partly allowed is refused, not trimmed.
hint: `Math.min(now + 120, subject.exp)`
why: One compromised service now holds only what the policy lets it ask for, about users who are calling it right now, for two minutes at most.

## code | billing | Check who is presenting the token
see: audience

Write `billingAccepts(token, peer, now)` for billing's internal plan-limits route for Studio North. `token` has a good signature and is `null` when there was none. `peer` is the workload from the client certificate, or `null` without one. Return:

- `403` when `peer` is not `ws-svc-projects`;
- `401` when there is no token, it has expired, its `aud` is not billing's internal audience, or its **current** actor is not `peer`;
- `403` when it lacks `billing:read`;
- `404` when `sub` is not a member of `w_studio`, the answer WorkSphere gives for a workspace the caller does not belong to;
- `200` otherwise.

```ts setup
interface Actor { sub: string; act?: Actor }
interface Token { sub: string; aud: string; scope: string; exp: number; act?: Actor }
const BILLING = 'https://billing.internal.worksphere.example';
const MEMBERS = new Set(['u_42']); // members of w_studio
```

```ts starter
function billingAccepts(token: Token | null, peer: string | null, now: number): 200 | 401 | 403 | 404 {
  return token ? 200 : 401;
}
```

```ts tests
const NOW = 1_792_742_400;
const good: Token = { sub: 'u_42', aud: BILLING, scope: 'billing:read', exp: NOW + 100, act: { sub: 'ws-svc-projects' } };
const P = 'ws-svc-projects';
test('projects, acting for Dana', () => {
  assert.equal(billingAccepts(good, P, NOW), 200);
});
test('no certificate or the wrong workload is turned away', () => {
  assert.equal(billingAccepts(good, null, NOW), 403);
  assert.equal(billingAccepts(good, 'ws-svc-search', NOW), 403, 'search replayed a token it found in a log');
});
test('Dana’s own edge token is not for billing’s internal route', () => {
  assert.equal(billingAccepts({ ...good, aud: 'https://api.worksphere.example', scope: 'billing:read' }, P, NOW), 401);
});
test('expired, or without an actor, or with another actor', () => {
  assert.equal(billingAccepts({ ...good, exp: NOW - 1 }, P, NOW), 401, 'expired');
  assert.equal(billingAccepts({ ...good, act: undefined }, P, NOW), 401, 'no actor');
  assert.equal(billingAccepts({ ...good, act: { sub: 'ws-svc-search' } }, P, NOW), 401, 'the token was issued to search');
  assert.equal(billingAccepts(null, P, NOW), 401);
});
test('only the current actor counts, not the history', () => {
  assert.equal(billingAccepts({ ...good, act: { sub: P, act: { sub: 'ws-svc-search' } } }, P, NOW), 200, 'an earlier actor is for the log');
  assert.equal(billingAccepts({ ...good, act: { sub: 'ws-svc-search', act: { sub: P } } }, P, NOW), 401, 'projects appears only as a prior actor');
});
test('a valid token carries authority, and the resource check still runs', () => {
  assert.equal(billingAccepts({ ...good, sub: 'u_7' }, P, NOW), 404, 'Priya is not in Studio North');
  assert.equal(billingAccepts({ ...good, scope: 'billing:readonly' }, P, NOW), 403);
});
```

```ts solution
function billingAccepts(token: Token | null, peer: string | null, now: number): 200 | 401 | 403 | 404 {
  if (peer !== 'ws-svc-projects') return 403;
  if (!token || token.exp <= now || token.aud !== BILLING || token.act?.sub !== peer) return 401;
  if (!token.scope.split(' ').includes('billing:read')) return 403;
  if (!MEMBERS.has(token.sub)) return 404;
  return 200;
}
```

```ts wrong | Accepts any actor found anywhere in the chain
function billingAccepts(token: Token | null, peer: string | null, now: number): 200 | 401 | 403 | 404 {
  if (peer !== 'ws-svc-projects') return 403;
  if (!token || token.exp <= now || token.aud !== BILLING || !JSON.stringify(token.act ?? {}).includes(peer)) return 401;
  if (!token.scope.split(' ').includes('billing:read')) return 403;
  if (!MEMBERS.has(token.sub)) return 404;
  return 200;
}
```

```ts wrong | Trusts the token and skips the membership check
function billingAccepts(token: Token | null, peer: string | null, now: number): 200 | 401 | 403 | 404 {
  if (peer !== 'ws-svc-projects') return 403;
  if (!token || token.exp <= now || token.aud !== BILLING || token.act?.sub !== peer) return 401;
  return token.scope.split(' ').includes('billing:read') ? 200 : 403;
}
```

hint: `token.act?.sub` is the current actor. Anything nested inside it is history.
hint: Check the peer, then the token as a credential, then what its subject may do.
why: The audience says which service may accept the token, `act` against the certificate says who may present it, and neither one says that the user belongs to this workspace.

## code | deputy | Stop the deputy
see: confused-deputy

Eve asks notifications for a digest preview of `p_12`, an Acme project. Notifications has a service token that reads every project, and uses it. Rewrite `preview(callerToken, projectId)` so that projects decides about **the caller**.

`idp.exchange(callerToken)` returns a token for projects with the caller as subject and notifications as actor. `projects.activity(token, projectId)` returns the titles, or `null` when the token's subject may not read the project. Return `{ status: 200, titles }` or `{ status: 404 }`.

```ts setup
interface Token { sub: string; act?: { sub: string } }
let log: Token[] = [];
const serviceToken: Token = { sub: 'ws-svc-notifications' }; // projects:read for every workspace
const idp = { exchange: async (caller: Token): Promise<Token> => ({ sub: caller.sub, act: { sub: 'ws-svc-notifications' } }) };
const readers: Record<string, string[]> = { p_12: ['u_7'], p_31: ['u_42'] };
const projects = {
  async activity(token: Token, projectId: string): Promise<string[] | null> {
    log.push(token);
    const may = token.sub === 'ws-svc-notifications' || (readers[projectId] ?? []).includes(token.sub);
    return may && readers[projectId] ? [`activity of ${projectId}`] : null;
  },
};
type Result = { status: 200; titles: string[] } | { status: 404 };
```

```ts starter
async function preview(callerToken: Token, projectId: string): Promise<Result> {
  const titles = await projects.activity(serviceToken, projectId);
  return titles ? { status: 200, titles } : { status: 404 };
}
```

```ts tests
test('Priya previews her own project', async () => {
  assert.deepEqual(await preview({ sub: 'u_7' }, 'p_12'), { status: 200, titles: ['activity of p_12'] });
});
test('Eve gets nothing of Acme’s', async () => {
  assert.deepEqual(await preview({ sub: 'u_91' }, 'p_12'), { status: 404 });
});
test('projects is shown who is asking, and who carries the question', async () => {
  log = [];
  await preview({ sub: 'u_42' }, 'p_31');
  assert.deepEqual(log, [{ sub: 'u_42', act: { sub: 'ws-svc-notifications' } }], 'one call, with the exchanged token only');
});
test('there is no fallback to the service’s own authority', async () => {
  log = [];
  await preview({ sub: 'u_91' }, 'p_12');
  assert.ok(log.every((t) => t.sub === 'u_91'), 'a refusal was followed by a call with a broader token');
});
```

```ts solution
async function preview(callerToken: Token, projectId: string): Promise<Result> {
  const titles = await projects.activity(await idp.exchange(callerToken), projectId);
  return titles ? { status: 200, titles } : { status: 404 };
}
```

```ts wrong | Tries the narrow token and falls back to the broad one
async function preview(callerToken: Token, projectId: string): Promise<Result> {
  let titles = await projects.activity(await idp.exchange(callerToken), projectId);
  titles ??= await projects.activity(serviceToken, projectId);
  return titles ? { status: 200, titles } : { status: 404 };
}
```

```ts wrong | Forwards the caller's edge token instead of exchanging it
async function preview(callerToken: Token, projectId: string): Promise<Result> {
  const titles = await projects.activity(callerToken, projectId);
  return titles ? { status: 200, titles } : { status: 404 };
}
```

hint: Exchange first, then pass the new token to `projects.activity`. The service token is not needed in this function at all.
why: No service in the attack made a wrong decision by its own rules. The fix is to change whose authority the question carries, and a "fallback when exchange is slow" would bring the deputy straight back.
