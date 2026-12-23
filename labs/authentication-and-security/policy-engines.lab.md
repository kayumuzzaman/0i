---
title: Share one rule, and keep its facts fresh
minutes: 40
goal: Write a forbid rule that survives missing context, cache membership facts that a removal can reach, fail closed when facts are unavailable, and count what a central decision point would cost.
---
Five WorkSphere services now ask "may Dana do this to that?". One versioned library can give them the same rules. It cannot, by itself, give them fresh facts, or say what happens when an answer is missing.

You will build the places where those two things go wrong.

## code | forbid | A forbid that cannot be skipped
see: engines

The billing policy is written for a small engine that decides the way Cedar does: denied unless a `permit` matches, any matching `forbid` wins, and **a policy that throws an error is skipped**. Reading a context attribute that is not there is an error. `req.has(name)` asks whether it is there, `req.get(name)` reads it.

An admin may already do everything on billing. Write `stepUp.matches(req)` so that this `forbid` stops `billing:payment:change` unless the request carries `mfaAgeSeconds` and it is below 900. Other actions must not be affected.

```ts setup
interface Req { action: string; has(name: string): boolean; get(name: string): number }
interface Policy { effect: 'permit' | 'forbid'; matches(req: Req): boolean }
const adminMayBill: Policy = { effect: 'permit', matches: () => true };
function request(action: string, context: Record<string, number> = {}): Req {
  return {
    action,
    has: (name) => name in context,
    get: (name) => {
      const value = context[name];
      if (value === undefined) throw new Error('no such attribute: ' + name);
      return value;
    },
  };
}
function evaluate(policies: Policy[], req: Req): 'allow' | 'deny' {
  let permitted = false;
  for (const p of policies) {
    let matched: boolean;
    try { matched = p.matches(req); } catch { continue; } // skipped, as Cedar does
    if (matched && p.effect === 'forbid') return 'deny';
    if (matched) permitted = true;
  }
  return permitted ? 'allow' : 'deny';
}
```

```ts starter
const stepUp: Policy = {
  effect: 'forbid',
  matches: (req) => req.action === 'billing:payment:change' && req.get('mfaAgeSeconds') >= 900,
};
```

```ts tests
const run = (action: string, context?: Record<string, number>) => evaluate([adminMayBill, stepUp], request(action, context));
test('a fresh second factor may change payment details', () => {
  assert.equal(run('billing:payment:change', { mfaAgeSeconds: 0 }), 'allow');
  assert.equal(run('billing:payment:change', { mfaAgeSeconds: 899 }), 'allow');
});
test('an old second factor may not, from 900 seconds on', () => {
  assert.equal(run('billing:payment:change', { mfaAgeSeconds: 900 }), 'deny', 'below 900 means 900 is too old');
  assert.equal(run('billing:payment:change', { mfaAgeSeconds: 7200 }), 'deny');
});
test('a request that says nothing about MFA is forbidden too', () => {
  assert.equal(run('billing:payment:change'), 'deny', 'your rule threw, so the engine skipped it and the permit won');
});
test('reading the plan needs no second factor', () => {
  assert.equal(run('billing:plan:read'), 'allow');
  assert.equal(run('billing:plan:read', { mfaAgeSeconds: 7200 }), 'allow');
});
```

```ts solution
const stepUp: Policy = {
  effect: 'forbid',
  matches: (req) =>
    req.action === 'billing:payment:change' &&
    !(req.has('mfaAgeSeconds') && req.get('mfaAgeSeconds') < 900),
};
```

```ts wrong | Reads the attribute without asking whether it exists
const stepUp: Policy = {
  effect: 'forbid',
  matches: (req) => req.action === 'billing:payment:change' && !(req.get('mfaAgeSeconds') < 900),
};
```

```ts wrong | Forbids only when the attribute is present and old
const stepUp: Policy = {
  effect: 'forbid',
  matches: (req) => req.action === 'billing:payment:change' && req.has('mfaAgeSeconds') && req.get('mfaAgeSeconds') >= 900,
};
```

hint: The forbid must match when the proof is missing. Start from "there is proof that it is fresh" and negate that.
hint: `&&` stops at the first false part, so `get` is never reached when `has` says no.
why: Skip-on-error keeps one broken policy from denying everything, and it means a `forbid` protects only as long as it can be evaluated. In Cedar the same guard is `unless { context has mfaAgeSeconds && context.mfaAgeSeconds < 900 }`. Validating requests against a schema is a second line of defense.

## code | facts | A cache that a removal can reach
see: caching

Write `factsCache(source)`, the membership client inside `@worksphere/authz`. It has two functions.

`get(user, workspace, now, minRevision = 0)` returns `{ role, revision }`. A cached entry may answer only while it is **less than 30 seconds** old and its revision is at least `minRevision`. Otherwise read with `source.read(user, workspace, atLeast)` and cache the result. The source has read replicas: it answers from a lagging one unless `atLeast` forces a fresh enough one.

`onEvent({ user, workspace, revision })` is called when a membership changes. After it, no answer may come from before that revision, not even one read a moment later. Events can arrive twice or out of order. Keys are per user **and** workspace.

```ts setup
interface Fact { role: string | null; revision: number }
interface Source { read(user: string, workspace: string, atLeast: number): Fact }
function membershipService() {
  const primary = new Map<string, Fact>();
  const replica = new Map<string, Fact>(); // lags until replicate()
  let revision = 1000;
  let reads = 0;
  return {
    reads: () => reads,
    set(user: string, workspace: string, role: string | null): number {
      primary.set(user + ' ' + workspace, { role, revision: ++revision });
      return revision;
    },
    replicate() { for (const [k, v] of primary) replica.set(k, v); },
    read(user: string, workspace: string, atLeast: number): Fact {
      reads++;
      const k = user + ' ' + workspace;
      const old = replica.get(k) ?? { role: null, revision: 0 };
      return { ...(old.revision >= atLeast ? old : primary.get(k) ?? old) };
    },
  };
}
```

```ts starter
function factsCache(source: Source) {
  const cache = new Map<string, Fact & { at: number }>();
  return {
    get(user: string, workspace: string, now: number, minRevision = 0): Fact {
      const hit = cache.get(user);
      if (hit) return hit;
      const fact = source.read(user, workspace, 0);
      cache.set(user, { ...fact, at: now });
      return fact;
    },
    onEvent(event: { user: string; workspace: string; revision: number }): void {
      cache.delete(event.user);
    },
  };
}
```

```ts tests
function world() {
  const svc = membershipService();
  svc.set('u_42', 'w_acme', 'member');
  svc.set('u_42', 'w_studio', 'admin');
  svc.replicate();
  return { svc, facts: factsCache(svc) };
}
test('a hit is served from the cache for under 30 seconds', () => {
  const { svc, facts } = world();
  assert.equal(facts.get('u_42', 'w_acme', 0).role, 'member');
  assert.equal(facts.get('u_42', 'w_acme', 29).role, 'member');
  assert.equal(svc.reads(), 1);
});
test('one workspace never answers for another', () => {
  const { facts } = world();
  assert.equal(facts.get('u_42', 'w_studio', 0).role, 'admin');
  assert.equal(facts.get('u_42', 'w_acme', 1).role, 'member', 'the key must include the workspace');
});
test('a lost event is bounded by the 30 second lifetime', () => {
  const { svc, facts } = world();
  facts.get('u_42', 'w_acme', 0);
  svc.set('u_42', 'w_acme', null);
  svc.replicate();
  assert.equal(facts.get('u_42', 'w_acme', 30).role, null, 'at 30 seconds the entry is too old');
});
test('a hit does not extend the lifetime', () => {
  const { svc, facts } = world();
  facts.get('u_42', 'w_acme', 0);
  facts.get('u_42', 'w_acme', 20);
  svc.set('u_42', 'w_acme', null);
  svc.replicate();
  assert.equal(facts.get('u_42', 'w_acme', 40).role, null);
});
test('an event removes access even while the replica lags', () => {
  const { svc, facts } = world();
  facts.get('u_42', 'w_acme', 0);
  const revision = svc.set('u_42', 'w_acme', null); // not replicated yet
  facts.onEvent({ user: 'u_42', workspace: 'w_acme', revision });
  assert.equal(facts.get('u_42', 'w_acme', 1).role, null, 'the re-read put the old membership back');
  assert.equal(facts.get('u_42', 'w_acme', 40).role, null, 'still lagging after the entry expired');
});
test('a late copy of an older event does not lower the bar', () => {
  const { svc, facts } = world();
  const older = svc.set('u_42', 'w_acme', 'admin');
  svc.replicate();
  const newer = svc.set('u_42', 'w_acme', null);
  facts.onEvent({ user: 'u_42', workspace: 'w_acme', revision: newer });
  facts.onEvent({ user: 'u_42', workspace: 'w_acme', revision: older });
  assert.equal(facts.get('u_42', 'w_acme', 1).role, null);
});
test('a caller with a newer revision is not answered from an older entry', () => {
  const { svc, facts } = world();
  facts.get('u_42', 'w_acme', 0);
  const revision = svc.set('u_42', 'w_acme', null); // the event is still on its way
  assert.equal(facts.get('u_42', 'w_acme', 1, revision).role, null);
});
```

```ts solution
function factsCache(source: Source) {
  const cache = new Map<string, Fact & { at: number }>();
  const floor = new Map<string, number>(); // the newest revision each key is known to have
  const keyOf = (user: string, workspace: string) => JSON.stringify([user, workspace]);
  return {
    get(user: string, workspace: string, now: number, minRevision = 0): Fact {
      const key = keyOf(user, workspace);
      const atLeast = Math.max(minRevision, floor.get(key) ?? 0);
      const hit = cache.get(key);
      if (hit && now - hit.at < 30 && hit.revision >= atLeast) return hit;
      const fact = source.read(user, workspace, atLeast);
      cache.set(key, { ...fact, at: now });
      return fact;
    },
    onEvent(event: { user: string; workspace: string; revision: number }): void {
      const key = keyOf(event.user, event.workspace);
      floor.set(key, Math.max(event.revision, floor.get(key) ?? 0));
      cache.delete(key);
    },
  };
}
```

```ts wrong | Invalidates, then trusts whatever the next read says
function factsCache(source: Source) {
  const cache = new Map<string, Fact & { at: number }>();
  return {
    get(user: string, workspace: string, now: number, minRevision = 0): Fact {
      const key = user + ' ' + workspace;
      const hit = cache.get(key);
      if (hit && now - hit.at < 30 && hit.revision >= minRevision) return hit;
      const fact = source.read(user, workspace, minRevision);
      cache.set(key, { ...fact, at: now });
      return fact;
    },
    onEvent(event: { user: string; workspace: string; revision: number }): void {
      cache.delete(event.user + ' ' + event.workspace);
    },
  };
}
```

```ts wrong | Lets a cached entry answer for any revision
function factsCache(source: Source) {
  const cache = new Map<string, Fact & { at: number }>();
  const floor = new Map<string, number>();
  return {
    get(user: string, workspace: string, now: number, minRevision = 0): Fact {
      const key = user + ' ' + workspace;
      const hit = cache.get(key);
      if (hit && now - hit.at < 30) return hit;
      const fact = source.read(user, workspace, Math.max(minRevision, floor.get(key) ?? 0));
      cache.set(key, { ...fact, at: now });
      return fact;
    },
    onEvent(event: { user: string; workspace: string; revision: number }): void {
      const key = event.user + ' ' + event.workspace;
      floor.set(key, Math.max(event.revision, floor.get(key) ?? 0));
      cache.delete(key);
    },
  };
}
```

hint: Deleting the entry is half the job. What does the next read need to remember?
hint: Keep, per key, the highest revision any event has named, and ask the source for at least the larger of that and `minRevision`.
why: With events alone, the removal is followed at once by a re-read, which is exactly when a replica is most likely to be behind. This is the new enemy problem inside your own cache: the fix is the same consistency token.

## code | wrapper | No facts, no decision
see: worksphere

Write `authorize(facts, user, action, workspace)`, the wrapper every service calls. `facts(user, workspace, { bypassCache })` returns the role, or throws when the membership service is down or over its 250 ms budget.

It returns `{ status, outcome }`: 200 with `'allow'`, 404 with `'deny'` when the role is `null` (not a member), 403 with `'deny'` for a member who may not do this, and 503 with `'indeterminate'` when the facts could not be had. `decide(role, action)` is given. The actions in `SENSITIVE` must always skip the cache.

```ts setup
type Role = 'admin' | 'member' | null;
type Facts = (user: string, workspace: string, opts: { bypassCache: boolean }) => Role;
type Answer = { status: 200 | 403 | 404 | 503; outcome: 'allow' | 'deny' | 'indeterminate' };
const SENSITIVE = new Set(['billing:payment:change', 'workspace:export']);
function decide(role: Role, action: string): boolean {
  if (role === 'admin') return true;
  return role === 'member' && action === 'project:read';
}
function down(): never { throw new Error('membership service: timeout'); }
```

```ts starter
function authorize(facts: Facts, user: string, action: string, workspace: string): Answer {
  let role: Role = null;
  try {
    role = facts(user, workspace, { bypassCache: false });
  } catch {
    // carry on with what we have
  }
  return decide(role, action) ? { status: 200, outcome: 'allow' } : { status: 403, outcome: 'deny' };
}
```

```ts tests
test('allow, deny and not a member are three answers', () => {
  assert.deepEqual(authorize(() => 'member', 'u_42', 'project:read', 'w_acme'), { status: 200, outcome: 'allow' });
  assert.deepEqual(authorize(() => 'member', 'u_42', 'billing:payment:change', 'w_acme'), { status: 403, outcome: 'deny' });
  assert.deepEqual(authorize(() => null, 'u_91', 'project:read', 'w_acme'), { status: 404, outcome: 'deny' });
});
test('unavailable facts are indeterminate, for every action', () => {
  for (const action of ['project:read', 'billing:payment:change', 'workspace:export'])
    assert.deepEqual(authorize(down, 'u_42', action, 'w_acme'), { status: 503, outcome: 'indeterminate' }, 'an outage is not a deny and never an allow');
});
test('sensitive actions read the source of truth, others may use the cache', () => {
  const asked: boolean[] = [];
  const spy: Facts = (_u, _w, opts) => { asked.push(opts.bypassCache); return 'admin'; };
  authorize(spy, 'u_42', 'workspace:export', 'w_studio');
  authorize(spy, 'u_42', 'billing:payment:change', 'w_studio');
  authorize(spy, 'u_42', 'project:read', 'w_studio');
  assert.deepEqual(asked, [true, true, false]);
});
test('a failed fresh read is not replaced by a cached one', () => {
  const flaky: Facts = (_u, _w, opts) => (opts.bypassCache ? down() : 'admin');
  assert.equal(authorize(flaky, 'u_42', 'workspace:export', 'w_studio').status, 503);
});
```

```ts solution
function authorize(facts: Facts, user: string, action: string, workspace: string): Answer {
  let role: Role;
  try {
    role = facts(user, workspace, { bypassCache: SENSITIVE.has(action) });
  } catch {
    return { status: 503, outcome: 'indeterminate' };
  }
  if (role === null) return { status: 404, outcome: 'deny' };
  return decide(role, action) ? { status: 200, outcome: 'allow' } : { status: 403, outcome: 'deny' };
}
```

```ts wrong | Treats an outage as "not a member"
function authorize(facts: Facts, user: string, action: string, workspace: string): Answer {
  let role: Role = null;
  try {
    role = facts(user, workspace, { bypassCache: SENSITIVE.has(action) });
  } catch {}
  if (role === null) return { status: 404, outcome: 'deny' };
  return decide(role, action) ? { status: 200, outcome: 'allow' } : { status: 403, outcome: 'deny' };
}
```

```ts wrong | Falls back to the cache when the fresh read fails
function authorize(facts: Facts, user: string, action: string, workspace: string): Answer {
  let role: Role;
  try {
    try {
      role = facts(user, workspace, { bypassCache: SENSITIVE.has(action) });
    } catch {
      role = facts(user, workspace, { bypassCache: false });
    }
  } catch {
    return { status: 503, outcome: 'indeterminate' };
  }
  if (role === null) return { status: 404, outcome: 'deny' };
  return decide(role, action) ? { status: 200, outcome: 'allow' } : { status: 403, outcome: 'deny' };
}
```

hint: Return from the `catch`. Nothing after it has facts to work with.
hint: Check for `null` before asking `decide`, so that an outsider learns nothing about the workspace.
why: A 503 counted apart from denies makes the alert fire on the outage. An "indeterminate" that turns into a deny hides it, and one that turns into an allow is a bypass anyone who can slow the membership service may trigger.

## number | central | Price the central decision point
see: failure

A proposal puts every decision behind a central decision point. A request needs **5** decisions, made one after another and failing independently. The decision point answers **99.95%** of calls, the service fails closed, and the peak is **2,000** requests a second.

field: Failed requests per million, with no caching || 2498 || 5 || per million
field: Failed requests per million, with an 80% cache hit rate || 500 || 2 || per million
field: Decision point calls a second at peak, with an 80% hit rate || 2000 || 0 || calls/s

hint: A request succeeds only if every call it makes succeeds: multiply the success probabilities.
hint: With a cache, one decision fails only if it misses **and** the call fails: 0.2 times 0.0005.
why: An availability of 99.95% sounds like 500 failures per million. Five calls make it five times that, for every service at the same moment. The cache buys it back with staleness, which these numbers do not show.
