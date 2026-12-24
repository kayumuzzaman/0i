---
title: Give every decision one home
minutes: 40
goal: Rewrite the rules so that anything new starts with no access, find the routes that skip the check, and keep working through a short outage without ever failing open.
---
Omar was invited to one project and could read fourteen. The fix has three parts: rules that allow and never forget to deny, a check in every handler, and a defined answer for the moment the facts are missing. You build one of each, and finish with the log line that would have answered support's question.

## code | decide | Rules that start from no
see: deny-by-default

The function below is an exclusion list: whoever is not named gets in. Rewrite `decide(who, action)` as a list of what is allowed, and end it with a deny.

- A workspace `owner` or `admin`, and the project's own owner, may do all five actions.
- An `editor` grant allows read, comment and edit.
- A `viewer` grant, or the role `member`, allows read and comment.
- Everything else is `{ allow: false, rule: 'no-rule-allows' }`.

An allow carries a short name of the rule that allowed it. Next month somebody adds the role `billing` and the action `project:archive`. Nobody may gain anything on that day, admins included.

```ts setup
type Role = 'owner' | 'admin' | 'member' | 'guest' | 'billing';
type Action = 'project:read' | 'project:comment' | 'project:edit' | 'project:share' | 'project:delete' | 'project:archive';
interface Who { role: Role | null; ownsProject: boolean; grant: 'viewer' | 'editor' | null }
interface Decision { allow: boolean; rule: string }
const who = (role: Role | null, more: Partial<Who> = {}): Who => ({ role, ownsProject: false, grant: null, ...more });
```

```ts starter
function decide(w: Who, action: Action): Decision {
  if (!w.role) return { allow: false, rule: 'not-a-member' };
  if (action === 'project:edit' && w.role === 'guest') return { allow: false, rule: 'guests-cannot-edit' };
  return { allow: true, rule: 'default' };
}
```

```ts tests
const five: Action[] = ['project:read', 'project:comment', 'project:edit', 'project:share', 'project:delete'];
const allowed = (w: Who) => [...five, 'project:archive' as Action].filter((a) => decide(w, a).allow);
test('admins and the project owner may do all five actions', () => {
  assert.deepEqual(allowed(who('admin')), five, 'admin');
  assert.deepEqual(allowed(who('owner')), five, 'workspace owner');
  assert.deepEqual(allowed(who('member', { ownsProject: true })), five, 'project owner');
});
test('Omar, a guest without a grant, may do nothing', () => {
  assert.deepEqual(allowed(who('guest')), []);
});
test('a grant gives exactly what it names', () => {
  assert.deepEqual(allowed(who('guest', { grant: 'viewer' })), ['project:read', 'project:comment'], 'viewer');
  assert.deepEqual(allowed(who('guest', { grant: 'editor' })), ['project:read', 'project:comment', 'project:edit'], 'editor');
  assert.deepEqual(allowed(who('member')), ['project:read', 'project:comment'], 'a member without a grant');
});
test('the new role starts with no access', () => {
  assert.deepEqual(allowed(who('billing')), []);
});
test('the new action is open to nobody until a rule lists it', () => {
  assert.ok(![who('admin'), who('owner'), who('member', { ownsProject: true })].some((w) => decide(w, 'project:archive').allow), 'project:archive');
});
test('every answer names its rule', () => {
  assert.equal(decide(who('guest'), 'project:read').rule, 'no-rule-allows');
  assert.ok(decide(who('admin'), 'project:read').rule.length > 0);
  assert.notEqual(decide(who('admin'), 'project:read').rule, 'no-rule-allows');
});
```

```ts solution
const LOOK: Action[] = ['project:read', 'project:comment'];
const CHANGE: Action[] = [...LOOK, 'project:edit'];
const ALL: Action[] = [...CHANGE, 'project:share', 'project:delete'];

function decide(w: Who, action: Action): Decision {
  const rules: [string, boolean, Action[]][] = [
    ['workspace-admin', w.role === 'owner' || w.role === 'admin', ALL],
    ['project-owner', w.ownsProject, ALL],
    ['grant-editor', w.grant === 'editor', CHANGE],
    ['grant-viewer', w.grant === 'viewer', LOOK],
    ['member', w.role === 'member', LOOK],
  ];
  const hit = rules.find(([, applies, actions]) => applies && actions.includes(action));
  return hit ? { allow: true, rule: hit[0] } : { allow: false, rule: 'no-rule-allows' };
}
```

```ts wrong | Gives admins "everything", so they get actions nobody has thought about
function decide(w: Who, action: Action): Decision {
  if (w.role === 'owner' || w.role === 'admin') return { allow: true, rule: 'workspace-admin' };
  if (w.ownsProject && action !== 'project:archive') return { allow: true, rule: 'project-owner' };
  if (w.grant === 'editor' && ['project:read', 'project:comment', 'project:edit'].includes(action)) return { allow: true, rule: 'grant-editor' };
  if ((w.grant === 'viewer' || w.role === 'member') && ['project:read', 'project:comment'].includes(action)) return { allow: true, rule: 'look' };
  return { allow: false, rule: 'no-rule-allows' };
}
```

```ts wrong | Still names who is refused, so the billing role can read everything
function decide(w: Who, action: Action): Decision {
  const all = ['project:read', 'project:comment', 'project:edit', 'project:share', 'project:delete'].includes(action);
  if ((w.role === 'owner' || w.role === 'admin' || w.ownsProject) && all) return { allow: true, rule: 'owner-or-admin' };
  if (w.grant === 'editor' && action === 'project:edit') return { allow: true, rule: 'grant-editor' };
  const look = action === 'project:read' || action === 'project:comment';
  if (look && !(w.role === 'guest' && !w.grant)) return { allow: true, rule: 'not-a-bare-guest' };
  return { allow: false, rule: 'no-rule-allows' };
}
```

hint: Write each rule as "these people may do these actions", and return as soon as one matches.
hint: The last line of the function is the only place that says no.
why: When a rule is missing here, somebody is refused and tells you the same day. In the old version a missing rule let somebody in, and nobody would have written to support about that. The chapter gives admins every action except export; you were stricter, and you now know what that choice decides.

## code | probe | Find the routes that skip the check
see: pdp-pep

ADR-AUTHZ-1 promises a test that lists every route and checks each one. Write it. `unguarded(routes)` returns the names of the routes that do not obey a refusal, in the order given.

The trick is to hand every route an `authorize` that refuses everything, by throwing `Denied`. A route is guarded when, under a refusal, it changes nothing in the world and either lets `Denied` through or answers with a status of 400 or more. Use a fresh world for each route. `fresh()` and `snapshot(world)` are given.

```ts setup
class Denied extends Error {}
interface World { projects: Map<string, string> }
type Authorize = (action: string, projectId: string) => void;
interface Route { name: string; handle(world: World, authorize: Authorize, projectId: string): number }
const fresh = (): World => ({ projects: new Map([['p_31', 'Globex launch site'], ['p_27', 'Acme campaign brief']]) });
const snapshot = (w: World): string => JSON.stringify([...w.projects]);
```

```ts starter
function unguarded(routes: Route[]): string[] {
  return routes.filter((route) => {
    let asked = false;
    route.handle(fresh(), () => { asked = true; }, 'p_31');
    return !asked;
  }).map((route) => route.name);
}
```

```ts tests
const page: Route = { name: 'GET /projects/:id', handle: (w, authorize, id) => { authorize('project:read', id); return w.projects.has(id) ? 200 : 404; } };
const polite: Route = { name: 'POST /projects/:id/edit', handle: (w, authorize, id) => {
  try { authorize('project:edit', id); } catch { return 403; }
  w.projects.set(id, 'edited'); return 303;
} };
const uiOnly: Route = { name: 'POST /projects/:id/delete', handle: (w, _authorize, id) => { w.projects.delete(id); return 303; } };
const late: Route = { name: 'POST /projects/:id/archive', handle: (w, authorize, id) => { w.projects.set(id, 'archived'); authorize('project:edit', id); return 303; } };
const swallows: Route = { name: 'GET /projects/:id/export', handle: (_w, authorize, id) => {
  try { authorize('project:read', id); } catch (e) { console.log('authorization error', String(e)); }
  return 200;
} };
test('routes that obey a refusal are not reported', () => {
  assert.deepEqual(unguarded([page, polite]), []);
});
test('a route that trusts the hidden button is reported', () => {
  assert.deepEqual(unguarded([page, uiOnly]), ['POST /projects/:id/delete']);
});
test('a route that acts first and asks afterward is reported', () => {
  assert.deepEqual(unguarded([late, polite]), ['POST /projects/:id/archive'], 'it asked, and the project was already changed');
});
test('a route that catches the refusal and carries on is reported', () => {
  assert.deepEqual(unguarded([swallows, page]), ['GET /projects/:id/export'], 'it asked, and then ignored the answer');
});
```

```ts solution
function unguarded(routes: Route[]): string[] {
  return routes.filter((route) => {
    const world = fresh();
    const before = snapshot(world);
    let status = 403;
    try {
      status = route.handle(world, () => { throw new Denied(); }, 'p_31');
    } catch (e) {
      if (!(e instanceof Denied)) throw e;
    }
    return status < 400 || snapshot(world) !== before;
  }).map((route) => route.name);
}
```

```ts wrong | Looks at the status only, and misses the change that came before the check
function unguarded(routes: Route[]): string[] {
  return routes.filter((route) => {
    try { return route.handle(fresh(), () => { throw new Denied(); }, 'p_31') < 400; } catch { return false; }
  }).map((route) => route.name);
}
```

hint: Keep a reference to the world you pass in, so that you can compare it afterward.
hint: Start with `let status = 403`, and overwrite it only when the route returns normally.
why: Counting calls to `authorize` proves that a question was asked. Refusing everything proves that the answer was obeyed, which is the job of an enforcement point. This test needs no list of rules, so it stays valid when the policy changes.

## code | outage | Survive an outage without failing open
see: decision

It is a year later. Memberships live in a separate service that is down for a few minutes twice a month. Build the enforcement side of option C from the chapter's exercise: a cache of facts with a hard limit.

Write the class `Facts`. Times are in seconds. `get(userId, now)` works like this:

1. A stored answer less than 30 seconds old is used without a call.
2. Otherwise call `load(userId)`, store the answer and return it.
3. If `load` throws, a stored answer less than 60 seconds old may still be used.
4. If there is none, throw `Undecidable`. The handler turns that into a 503.

`invalidate(userId)` is called when a membership changes. After it, the old answer must never be used again.

```ts setup
class Undecidable extends Error {}
interface Membership { role: 'admin' | 'member' | 'guest' | null }
type Load = (userId: string) => Membership;
```

```ts starter
class Facts {
  constructor(private load: Load) {}

  get(userId: string, now: number): Membership {
    try {
      return this.load(userId);
    } catch {
      return { role: 'guest' }; // probably harmless?
    }
  }

  invalidate(userId: string): void {}
}
```

```ts tests
function setUp() {
  const state = { down: false, calls: 0, roles: { u_88: 'guest', u_42: 'admin' } as Record<string, Membership['role']> };
  const facts = new Facts((id) => {
    state.calls += 1;
    if (state.down) throw new Error('connection refused');
    return { role: state.roles[id] ?? null };
  });
  return { state, facts };
}
test('fifty rows of a project list cost one call', () => {
  const { state, facts } = setUp();
  for (let i = 0; i < 50; i += 1) assert.equal(facts.get('u_42', 10).role, 'admin');
  assert.equal(state.calls, 1, 'calls to the membership service');
});
test('after 30 seconds the service is asked again', () => {
  const { state, facts } = setUp();
  facts.get('u_88', 0);
  state.roles.u_88 = null;
  assert.equal(facts.get('u_88', 29).role, 'guest');
  assert.equal(facts.get('u_88', 30).role, null, 'the guest was removed, and the answer was 30 seconds old');
});
test('a short outage is bridged, and a long one ends in Undecidable', () => {
  const { state, facts } = setUp();
  facts.get('u_42', 0);
  state.down = true;
  assert.equal(facts.get('u_42', 45).role, 'admin', '45 seconds after the last good answer');
  assert.equal(facts.get('u_42', 59).role, 'admin', '59 seconds after the last good answer');
  let thrown: unknown = null;
  try { facts.get('u_42', 60); } catch (e) { thrown = e; }
  assert.ok(thrown instanceof Undecidable, 'at 60 seconds the only safe answer is Undecidable');
});
test('somebody never seen before gets no guess during an outage', () => {
  const { state, facts } = setUp();
  state.down = true;
  let thrown: unknown = null;
  try { facts.get('u_91', 0); } catch (e) { thrown = e; }
  assert.ok(thrown instanceof Undecidable, 'no facts and no service: throw Undecidable');
});
test('a removed guest is out at once, even if the service goes down right after', () => {
  const { state, facts } = setUp();
  facts.get('u_88', 0);
  state.roles.u_88 = null;
  facts.invalidate('u_88');
  state.down = true;
  let role: unknown = 'refused';
  try { role = facts.get('u_88', 5).role; } catch { /* refusing is right */ }
  assert.equal(role, 'refused', 'the answer from before the removal was used');
});
```

```ts solution
class Facts {
  private known = new Map<string, { facts: Membership; readAt: number }>();
  constructor(private load: Load) {}

  get(userId: string, now: number): Membership {
    const stored = this.known.get(userId);
    const age = stored ? now - stored.readAt : Infinity;
    if (stored && age < 30) return stored.facts;
    try {
      const facts = this.load(userId);
      this.known.set(userId, { facts, readAt: now });
      return facts;
    } catch {
      if (stored && age < 60) return stored.facts;
      throw new Undecidable();
    }
  }

  invalidate(userId: string): void { this.known.delete(userId); }
}
```

```ts wrong | Renews the age while the service is down, so the old answer never dies
class Facts {
  private known = new Map<string, { facts: Membership; readAt: number }>();
  constructor(private load: Load) {}
  get(userId: string, now: number): Membership {
    const stored = this.known.get(userId);
    if (stored && now - stored.readAt < 30) return stored.facts;
    try {
      const facts = this.load(userId);
      this.known.set(userId, { facts, readAt: now });
      return facts;
    } catch {
      if (!stored || now - stored.readAt >= 60) throw new Undecidable();
      stored.readAt = now;
      return stored.facts;
    }
  }
  invalidate(userId: string): void { this.known.delete(userId); }
}
```

```ts wrong | Marks the entry as old instead of forgetting it, so an outage revives it
class Facts {
  private known = new Map<string, { facts: Membership; readAt: number }>();
  constructor(private load: Load) {}
  get(userId: string, now: number): Membership {
    const stored = this.known.get(userId);
    if (stored && now - stored.readAt < 30) return stored.facts;
    try {
      const facts = this.load(userId);
      this.known.set(userId, { facts, readAt: now });
      return facts;
    } catch {
      if (stored && now - stored.readAt < 60) return stored.facts;
      throw new Undecidable();
    }
  }
  invalidate(userId: string): void { const s = this.known.get(userId); if (s) s.readAt -= 30; }
}
```

hint: Store the time of the last successful `load` next to the answer. A failed call does not change it.
hint: `invalidate` has to delete. An entry that is only marked as old would come back in step 3.
why: You can now tell security a number: a removed guest is out at once, and within 60 seconds if the invalidation gets lost. You cached the facts and not the decisions, so a change of policy still takes effect with the next request.

## text | log | Repair a decision log line
see: logging

Omar's delete request was refused, and this is what the first version wrote. Two things in it could be used by whoever reads the log, and the facts an investigator needs are missing. Rewrite the line as one JSON object.

Keep `ts` and `requestId`. Add `evt` (`authz.decision`), `subject`, `action`, `resource`, `workspace`, `outcome` (`allow`, `deny` or `indeterminate`), `rule` and `policyVersion`. The subject is `user:u_88`, the action `project:delete` on `project:p_31` in workspace `w_studio`, the rule was `no-rule-allows`, and the policy version is `2026-10-21.2`.

```json starter
{
  "ts": "2026-10-21T09:14:07.311Z",
  "msg": "delete failed",
  "requestId": "req_7c9e41",
  "cookie": "__Host-ws_sid=EXAMPLE-omar-session-NOT-REAL",
  "body": "_csrf=EXAMPLE-csrf-token-NOT-REAL"
}
```

```ts tests
let line: Record<string, unknown> = {};
test('it is one JSON object', () => {
  line = JSON.parse(answer);
  assert.ok(line && typeof line === 'object' && !Array.isArray(line));
});
test('who, what, on which object, in which workspace', () => {
  assert.equal(line.subject, 'user:u_88', 'subject');
  assert.equal(line.action, 'project:delete', 'action');
  assert.equal(line.resource, 'project:p_31', 'resource');
  assert.equal(line.workspace, 'w_studio', 'workspace');
});
test('what was decided, and by which rule of which version', () => {
  assert.equal(line.evt, 'authz.decision', 'evt');
  assert.equal(line.outcome, 'deny', 'outcome is allow, deny or indeterminate');
  assert.equal(line.rule, 'no-rule-allows', 'rule');
  assert.equal(line.policyVersion, '2026-10-21.2', 'policyVersion');
});
test('it can be tied to the access log', () => {
  assert.equal(line.requestId, 'req_7c9e41', 'requestId');
  assert.equal(line.ts, '2026-10-21T09:14:07.311Z', 'ts');
});
test('no credential is in it', () => {
  assert.ok(!/ws_sid|EXAMPLE-omar|csrf/i.test(answer), 'a session identifier or a form token is still in the line');
});
```

```json solution
{
  "ts": "2026-10-21T09:14:07.311Z",
  "evt": "authz.decision",
  "requestId": "req_7c9e41",
  "subject": "user:u_88",
  "action": "project:delete",
  "resource": "project:p_31",
  "workspace": "w_studio",
  "outcome": "deny",
  "rule": "no-rule-allows",
  "policyVersion": "2026-10-21.2"
}
```

```json wrong | Keeps the cookie "for debugging", so the log is a source of live sessions
{
  "ts": "2026-10-21T09:14:07.311Z", "evt": "authz.decision", "requestId": "req_7c9e41",
  "subject": "user:u_88", "action": "project:delete", "resource": "project:p_31", "workspace": "w_studio",
  "outcome": "deny", "rule": "no-rule-allows", "policyVersion": "2026-10-21.2",
  "cookie": "__Host-ws_sid=EXAMPLE-omar-session-NOT-REAL"
}
```

hint: Everything you need is in the instructions. Remove `msg`, `cookie` and `body`.
why: With lines like this one, "did any other guest read something they should not have?" is a query and not an hour of guessing. More people read logs than the sessions table, so a credential in a log is a credential given away.
