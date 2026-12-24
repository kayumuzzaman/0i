---
title: Walk the relationships, and know where they stop
minutes: 45
goal: Count what pure roles would cost, write the graph walk behind relationship-based access, add the two rules it cannot express, and stop access from spreading through the share button.
---
WorkSphere's policy is seven rules, R1 to R7. In this lab each model gets the job it is good at. You start with the arithmetic that rules out pure roles, build the relationship check in about twenty lines, and then find out what those twenty lines cannot see.

## number | explosion | Count the roles
see: where-rbac-stops

Suppose WorkSphere used nothing but roles. Every workspace has its own 4 roles. Every project has one role for each of 3 relationships, and export with or without fresh MFA doubles the project roles. There are 500 workspaces with 30 projects each, and 6 people hold a grant on an average project.

field: Role definitions for the workspaces || 2000 || 0 || roles
field: Role definitions for the projects || 90000 || 0 || roles
field: Rows if grants are stored as relationships || 90000 || 0 || rows

hint: Projects first: 500 times 30. Then multiply by the relationships and by the two MFA variants.
why: The last two numbers are equal here, and they are not the same kind of thing. A row is created by a click on "Share" and removed by another. A role definition is something a person has to name, understand and review, and nobody reviews 92,000 of them.

## code | check | Answer a check by walking tuples
see: rebac

A tuple is `object#relation@subject`. The subject is a user such as `user:omar`, or a set such as `workspace:sn#member`, which means everyone who has that relation to that object. Write `check(tuples, object, relation, user)`, which returns `true` when some path leads from the object's relation to the user.

There are three ways to take a step:

1. A stored tuple for this object and relation names the user, or names a set that you have to check in turn.
2. `INCLUDES` says that one relation contains another on the same object. For example, every `owner` is an `editor`.
3. An entry like `parent>admin` means: find the object's `parent` tuples, and check the relation `admin` there.

Customers can put groups into groups, and somebody will build a circle.

```ts setup
interface Tuple { object: string; relation: string; subject: string }
const parse = (text: string): Tuple[] => text.trim().split('\n').map((line) => {
  const [left, subject] = line.trim().split('@');
  const [object, relation] = left.split('#');
  return { object, relation, subject };
});
// Rewrite rules, keyed by the type of the object and the relation.
const INCLUDES: Record<string, string[]> = {
  'workspace#admin': ['owner'],
  'workspace#member': ['admin'],
  'project#editor': ['owner', 'parent>admin'],
  'project#viewer': ['editor'],
  'project#manage': ['owner', 'parent>admin'],
};
```

```ts starter
function check(tuples: Tuple[], object: string, relation: string, user: string): boolean {
  return tuples.some((t) => t.object === object && t.relation === relation && t.subject === user);
}
```

```ts tests
const facts = parse(`
  workspace:sn#admin@user:dana
  workspace:sn#guest@user:omar
  workspace:acme#admin@user:priya
  workspace:acme#member@user:dana
  project:p_31#parent@workspace:sn
  project:p_31#owner@user:dana
  project:p_31#viewer@user:omar
  project:p_31#viewer@workspace:sn#member
  project:p_27#parent@workspace:sn
  project:p_27#owner@user:dana
  project:p_27#viewer@workspace:sn#member
  project:p_12#parent@workspace:acme
  project:p_12#owner@user:priya
  project:p_14#parent@workspace:acme
  project:p_14#owner@user:dana
  project:p_14#viewer@workspace:acme#member`);
const ask = (object: string, relation: string, user: string, tuples = facts) => check(tuples, object, relation, user);
test('one hop: a tuple names Omar on p_31, and none on p_27', () => {
  assert.equal(ask('project:p_31', 'viewer', 'user:omar'), true);
  assert.equal(ask('project:p_27', 'viewer', 'user:omar'), false, 'a guest is not in workspace:sn#member');
});
test('two hops: workspace visibility reaches the members', () => {
  const rows = parse('project:p_50#viewer@workspace:sn#member\nworkspace:sn#member@user:lena\nworkspace:sn#admin@user:dana');
  assert.equal(ask('project:p_50', 'viewer', 'user:lena', rows), true, 'a stored member');
  assert.equal(ask('project:p_50', 'viewer', 'user:dana', rows), true, 'an admin counts as a member');
});
test('Priya\'s private project stays private', () => {
  assert.equal(ask('project:p_12', 'viewer', 'user:priya'), true, 'owner, so editor, so viewer');
  assert.equal(ask('project:p_12', 'viewer', 'user:dana'), false, 'no path leads to Dana');
});
test('the admin of the parent workspace may manage, a viewer may not', () => {
  assert.equal(ask('project:p_14', 'manage', 'user:priya'), true, 'through parent>admin');
  assert.equal(ask('project:p_14', 'editor', 'user:priya'), true);
  assert.equal(ask('project:p_31', 'editor', 'user:omar'), false, 'viewer does not include editor');
});
test('groups inside groups work, and a circle of groups ends', () => {
  const rows = parse(`
    project:p_31#viewer@group:globex#member
    group:globex#member@group:contractors#member
    group:contractors#member@group:globex#member
    group:contractors#member@user:ines`);
  assert.equal(ask('project:p_31', 'viewer', 'user:ines', rows), true);
  assert.equal(ask('project:p_31', 'viewer', 'user:eve', rows), false, 'every path was tried once');
});
test('a long chain of groups is still a path', () => {
  const chain = Array.from({ length: 12 }, (_, i) => `group:g${i}#member@group:g${i + 1}#member`);
  const rows = parse(['project:p_31#viewer@group:g0#member', ...chain, 'group:g12#member@user:ines'].join('\n'));
  assert.equal(ask('project:p_31', 'viewer', 'user:ines', rows), true, 'twelve groups inside each other');
});
```

```ts solution
function check(tuples: Tuple[], object: string, relation: string, user: string, seen = new Set<string>()): boolean {
  const at = `${object}#${relation}`;
  if (seen.has(at)) return false;
  seen.add(at);
  const subjects = (rel: string) => tuples.filter((t) => t.object === object && t.relation === rel).map((t) => t.subject);
  for (const subject of subjects(relation)) {
    if (subject === user) return true;
    const [setObject, setRelation] = subject.split('#');
    if (setRelation && check(tuples, setObject, setRelation, user, seen)) return true;
  }
  for (const step of INCLUDES[`${object.split(':')[0]}#${relation}`] ?? []) {
    const [via, parentRelation] = step.split('>');
    const hit = parentRelation
      ? subjects(via).some((parent) => check(tuples, parent, parentRelation, user, seen))
      : check(tuples, object, step, user, seen);
    if (hit) return true;
  }
  return false;
}
```

```ts wrong | Walks in circles when two groups contain each other
function check(tuples: Tuple[], object: string, relation: string, user: string): boolean {
  const subjects = (rel: string) => tuples.filter((t) => t.object === object && t.relation === rel).map((t) => t.subject);
  if (subjects(relation).some((s) => s === user || (s.includes('#') && check(tuples, s.split('#')[0], s.split('#')[1], user)))) return true;
  return (INCLUDES[`${object.split(':')[0]}#${relation}`] ?? []).some((step) => {
    const [via, up] = step.split('>');
    return up ? subjects(via).some((p) => check(tuples, p, up, user)) : check(tuples, object, step, user);
  });
}
```

```ts wrong | Ends circles by giving up after a few steps, and loses people in nested groups
function check(tuples: Tuple[], object: string, relation: string, user: string, depth = 0): boolean {
  if (depth > 4) return false;
  const subjects = (rel: string) => tuples.filter((t) => t.object === object && t.relation === rel).map((t) => t.subject);
  if (subjects(relation).some((s) => s === user || (s.includes('#') && check(tuples, s.split('#')[0], s.split('#')[1], user, depth + 1)))) return true;
  return (INCLUDES[`${object.split(':')[0]}#${relation}`] ?? []).some((step) => {
    const [via, up] = step.split('>');
    return up ? subjects(via).some((p) => check(tuples, p, up, user, depth + 1)) : check(tuples, object, step, user, depth + 1);
  });
}
```

```ts wrong | Follows the sets and forgets the rewrite rules
function check(tuples: Tuple[], object: string, relation: string, user: string, seen = new Set<string>()): boolean {
  if (seen.has(`${object}#${relation}`)) return false;
  seen.add(`${object}#${relation}`);
  return tuples.filter((t) => t.object === object && t.relation === relation).some((t) => {
    const [o, r] = t.subject.split('#');
    return t.subject === user || (r !== undefined && check(tuples, o, r, user, seen));
  });
}
```

hint: Start with step 1 alone, and call `check` again when the subject contains a `#`.
hint: The type of an object is the part before the colon, so the key into `INCLUDES` is `project#viewer` and the like.
hint: Remember which `object#relation` pairs you have visited. Meeting one again means that this path has nothing new.
why: "No path" is a deny, so this model refuses by default without a rule that says so. The tuples you walked are also the explanation: a log that shows the path tells support more than the word "denied".

## code | combine | Add what the graph cannot see
see: worksphere

Two rules are not relationships between a person and a project. Finish `decide(facts, user, action, project, mfaAgeMinutes)`.

- **R1.** Without a membership in the project's workspace the answer is `false`, even if a forgotten grant still names the person.
- `read` needs the relation `viewer`, `edit` needs `editor`, and `share` and `delete` need `manage`.
- **R6.** `export` needs an owner or admin of the workspace whose MFA is at most 15 minutes old. `mfaAgeMinutes` is `null` when the session has seen no MFA at all.
- Any other action is refused.

`facts.role(user, project)` gives the role in the project's workspace or `null`. `facts.related(user, relation, project)` is the graph walk you just wrote.

```ts setup
type Role = 'owner' | 'admin' | 'member' | 'guest';
class Facts {
  private roles: Record<string, Role> = { 'dana p_31': 'admin', 'dana p_12': 'member', 'priya p_12': 'admin', 'omar p_31': 'guest' };
  private relations = new Set([
    'dana viewer p_31', 'dana editor p_31', 'dana manage p_31', 'priya viewer p_12', 'priya editor p_12', 'priya manage p_12',
    'omar viewer p_31', // Dana's grant
    'tariq editor p_31', 'tariq viewer p_31', // Tariq left the workspace, and this grant was not cleaned up
  ]);
  role(user: string, project: string): Role | null { return this.roles[`${user} ${project}`] ?? null; }
  related(user: string, relation: string, project: string): boolean { return this.relations.has(`${user} ${relation} ${project}`); }
}
```

```ts starter
function decide(facts: Facts, user: string, action: string, project: string, mfaAgeMinutes: number | null): boolean {
  if (action === 'export') return facts.related(user, 'manage', project);
  return facts.related(user, 'viewer', project);
}
```

```ts tests
const f = new Facts();
test('the relation decides read, edit, share and delete', () => {
  assert.equal(decide(f, 'omar', 'read', 'p_31', null), true);
  assert.equal(decide(f, 'omar', 'edit', 'p_31', null), false, 'Omar is a viewer');
  assert.equal(decide(f, 'dana', 'share', 'p_31', null), true);
  assert.equal(decide(f, 'dana', 'read', 'p_12', 3), false, 'private, and not hers');
});
test('R1: a grant that outlived the membership opens nothing', () => {
  assert.equal(decide(f, 'tariq', 'read', 'p_31', null), false);
  assert.equal(decide(f, 'tariq', 'edit', 'p_31', 5), false);
});
test('R6: export needs fresh MFA, and fifteen minutes is the limit', () => {
  assert.equal(decide(f, 'priya', 'export', 'p_12', 6), true);
  assert.equal(decide(f, 'priya', 'export', 'p_12', 15), true, 'exactly 15 minutes');
  assert.equal(decide(f, 'priya', 'export', 'p_12', 180), false, 'three hours ago');
});
test('R6: a session without any MFA cannot export', () => {
  assert.equal(decide(f, 'priya', 'export', 'p_12', null), false, 'null is not zero minutes');
});
test('R6: fresh MFA does not make a member or a guest an admin', () => {
  assert.equal(decide(f, 'dana', 'export', 'p_12', 1), false);
  assert.equal(decide(f, 'omar', 'export', 'p_31', 1), false);
});
test('an action without a rule is refused', () => {
  assert.equal(decide(f, 'dana', 'archive', 'p_31', 1), false);
});
test('R6: an owner may export as well as an admin', () => {
  const owners = { role: () => 'owner', related: () => true } as unknown as Facts;
  assert.equal(decide(owners, 'ana', 'export', 'p_1', 5), true);
  assert.equal(decide(owners, 'ana', 'export', 'p_1', 16), false);
});
```

```ts solution
function decide(facts: Facts, user: string, action: string, project: string, mfaAgeMinutes: number | null): boolean {
  const role = facts.role(user, project);
  if (role === null) return false;
  if (action === 'export') return (role === 'owner' || role === 'admin') && mfaAgeMinutes !== null && mfaAgeMinutes <= 15;
  const needs = new Map([['read', 'viewer'], ['edit', 'editor'], ['share', 'manage'], ['delete', 'manage']]).get(action);
  return needs !== undefined && facts.related(user, needs, project);
}
```

```ts wrong | Reads a missing MFA time as zero minutes ago
function decide(facts: Facts, user: string, action: string, project: string, mfaAgeMinutes: number | null): boolean {
  const role = facts.role(user, project);
  if (!role) return false;
  if (action === 'export') return (role === 'owner' || role === 'admin') && (mfaAgeMinutes ?? 0) <= 15;
  const needs = ({ read: 'viewer', edit: 'editor', share: 'manage', delete: 'manage' } as Record<string, string>)[action];
  return !!needs && facts.related(user, needs, project);
}
```

```ts wrong | Trusts the grant and never asks whether the person still belongs here
function decide(facts: Facts, user: string, action: string, project: string, mfaAgeMinutes: number | null): boolean {
  const role = facts.role(user, project);
  if (action === 'export') return (role === 'owner' || role === 'admin') && mfaAgeMinutes !== null && mfaAgeMinutes <= 15;
  const needs = ({ read: 'viewer', edit: 'editor', share: 'manage', delete: 'manage' } as Record<string, string>)[action];
  return !!needs && facts.related(user, needs, project);
}
```

hint: Put the tenant rule on the first line. Everything below it may then assume a membership.
hint: In JavaScript, `null <= 15` is `true`.
why: You have used all three models in ten lines: a role for the tenant and for export, a relationship for the project, and an attribute for the age of the MFA. That is ADR-AUTHZ-3. Each rule went to the model that states it most plainly, and no new component was needed.

## code | grant | Stop access from spreading
see: escalation

Maya's first share endpoint let every editor share. Omar shared with Eve, and Eve could then share with anyone. Write `mayGrant(grantor, relation, granteeIsMember)`, which returns whether the grant may be created.

- Only the project's owner and the workspace's owners and admins may share.
- The `relation` comes from the request body. Only `viewer` and `editor` can be granted.
- If the person receiving it has no membership in the workspace yet, the grant also creates a guest. That needs `grantor.mayInviteGuests` as well.

```ts setup
interface Grantor { role: 'owner' | 'admin' | 'member' | 'guest'; ownsProject: boolean; relation: 'viewer' | 'editor' | null; mayInviteGuests: boolean }
const person = (role: Grantor['role'], more: Partial<Grantor> = {}): Grantor =>
  ({ role, ownsProject: false, relation: null, mayInviteGuests: role === 'owner' || role === 'admin', ...more });
```

```ts starter
function mayGrant(grantor: Grantor, relation: string, granteeIsMember: boolean): boolean {
  return grantor.ownsProject || grantor.relation === 'editor'; // whoever can edit is trusted
}
```

```ts tests
// Everyone who gets in tries to bring one more outsider, up to 50 people.
function spread(first: Grantor): number {
  let current = first; let outsiders = 0;
  while (outsiders < 50 && mayGrant(current, 'editor', false)) { outsiders += 1; current = person('guest', { relation: 'editor' }); }
  return outsiders;
}
test('Omar, a guest with an editor grant, cannot let anyone in', () => {
  const n = spread(person('guest', { relation: 'editor' }));
  assert.equal(n, 0, 'outsiders who reached the project without the owner knowing');
});
test('being allowed to edit is not being allowed to share, even with a colleague', () => {
  assert.equal(mayGrant(person('member', { relation: 'editor' }), 'viewer', true), false);
});
test('the project owner and the workspace admins can share', () => {
  assert.equal(mayGrant(person('member', { ownsProject: true }), 'editor', true), true, 'the owner of the project');
  assert.equal(mayGrant(person('admin'), 'viewer', true), true, 'a workspace admin');
  assert.equal(mayGrant(person('owner'), 'editor', false), true, 'a workspace owner, with a new guest');
});
test('a new guest also needs the permission to invite guests', () => {
  assert.equal(mayGrant(person('member', { ownsProject: true, mayInviteGuests: false }), 'viewer', false), false, 'Acme lets only admins invite');
  assert.equal(mayGrant(person('member', { ownsProject: true, mayInviteGuests: true }), 'viewer', false), true);
});
test('nobody can hand out more than editor', () => {
  for (const r of ['owner', 'admin', 'manage', '', 'EDITOR']) assert.equal(mayGrant(person('owner', { ownsProject: true }), r, true), false, `relation "${r}" from the request body`);
});
```

```ts solution
function mayGrant(grantor: Grantor, relation: string, granteeIsMember: boolean): boolean {
  if (relation !== 'viewer' && relation !== 'editor') return false;
  if (!grantor.ownsProject && grantor.role !== 'owner' && grantor.role !== 'admin') return false;
  return granteeIsMember || grantor.mayInviteGuests;
}
```

```ts wrong | Refuses the word owner and lets every other surprise through
function mayGrant(grantor: Grantor, relation: string, granteeIsMember: boolean): boolean {
  if (relation === 'owner') return false;
  if (!grantor.ownsProject && grantor.role !== 'owner' && grantor.role !== 'admin') return false;
  return granteeIsMember || grantor.mayInviteGuests;
}
```

```ts wrong | Forgets that sharing with an outsider also creates a guest
function mayGrant(grantor: Grantor, relation: string, granteeIsMember: boolean): boolean {
  if (!['viewer', 'editor'].includes(relation)) return false;
  return grantor.ownsProject || grantor.role === 'owner' || grantor.role === 'admin';
}
```

hint: Three questions, three refusals: is the relation one that can be granted, may this person share, and does the grant bring in somebody new?
why: The permission to write relationships is itself a permission, and it should be narrower than the access it hands out. With the first draft, access spread one hop at a time and every hop looked legitimate in the log. A project owner can still share with the wrong person. That is a problem for the sharing screen, not for this function.
