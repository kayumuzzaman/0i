---
title: Catch the leak, then close it
minutes: 35
goal: Write the two-workspace test that finds broken object-level authorization, then build a route that gives the right answer to all five kinds of caller.
---
Nina signed up with a test address, typed `/projects/p_19` into the address bar and read Studio North's client brief. `requireLogin` had passed. You will first automate what Nina did, so that no route can bring the bug back, and then write the route that should have been there.

## code | leaks | Automate what Nina did
see: bola

Write `findLeaks(routes, userId, foreignId, missingId)`. It calls every route twice as `userId`: once with `foreignId`, a project in a workspace the user does not belong to, and once with `missingId`, an ID that was never issued. It returns the names of the routes that treat the two differently, in the order given.

A route is safe only when the user cannot tell "not yours" from "does not exist". An answer has a `status` and a `body`, and both can give it away.

```ts setup
interface Answer { status: number; body: string }
interface Route { name: string; handle(userId: string, projectId: string): Answer }
```

```ts starter
function findLeaks(routes: Route[], userId: string, foreignId: string, missingId: string): string[] {
  return routes.filter((r) => r.handle(userId, foreignId).status === 200).map((r) => r.name);
}
```

```ts tests
const owner: Record<string, string> = { p_19: 'u_42', p_900: 'u_51' }; // p_900 is Nina's own project
const gone: Answer = { status: 404, body: 'Not found' };
const route = (name: string, foreign: Answer): Route => ({
  name,
  handle: (user, id) => (!owner[id] ? gone : owner[id] === user ? { status: 200, body: `project ${id}` } : foreign),
});
const safe = route('GET /projects/:id', gone);
const wideOpen = route('POST /projects/:id/rename', { status: 200, body: 'renamed' });
const forbids = route('DELETE /projects/:id', { status: 403, body: 'Forbidden' });
const talks = route('GET /projects/:id/files', { status: 404, body: 'You are not a member of Studio North' });

test('a route without a check is reported', () => {
  assert.deepEqual(findLeaks([safe, wideOpen], 'u_51', 'p_19', 'p_0'), ['POST /projects/:id/rename']);
});
test('a 403 also tells Nina that p_19 exists', () => {
  assert.deepEqual(findLeaks([forbids, safe], 'u_51', 'p_19', 'p_0'), ['DELETE /projects/:id']);
});
test('a 404 page with a different text is a leak too', () => {
  assert.deepEqual(findLeaks([safe, talks], 'u_51', 'p_19', 'p_0'), ['GET /projects/:id/files']);
});
test('a clean set of routes gives an empty list', () => {
  assert.deepEqual(findLeaks([safe], 'u_51', 'p_19', 'p_0'), []);
});
test('a different status with the same text is a leak', () => {
  const quiet = route('PUT /projects/:id', { status: 403, body: 'Not found' });
  assert.deepEqual(findLeaks([quiet, safe], 'u_51', 'p_19', 'p_0'), ['PUT /projects/:id']);
});
```

```ts solution
function findLeaks(routes: Route[], userId: string, foreignId: string, missingId: string): string[] {
  return routes.filter((r) => {
    const foreign = r.handle(userId, foreignId);
    const missing = r.handle(userId, missingId);
    return foreign.status !== missing.status || foreign.body !== missing.body;
  }).map((r) => r.name);
}
```

```ts wrong | Accepts any 404, even one that names the workspace
function findLeaks(routes: Route[], userId: string, foreignId: string, missingId: string): string[] {
  return routes.filter((r) => r.handle(userId, foreignId).status !== 404).map((r) => r.name);
}
```

hint: You do not need to know which status is right. Compare the two answers with each other.
hint: `assert` in the tests compares names, so return `r.name` and keep the order of `routes`.
why: Run this over every route that takes an ID, in the build, and a new endpoint written without the scoped query fails before it ships. It has one blind spot: a route that answers 404 to everybody passes, so pair it with a test in which Dana opens her own project.

## code | route | Give five callers the right answer
see: status

Rewrite Maya's `rename(db, userId, projectId, name)`. It returns a status code and follows WorkSphere's convention for HTML pages:

- `303` when nobody is logged in (`userId` is `null`).
- `404` when the project does not exist or this user may not see it.
- `403` when they may see it but not rename it.
- `503` when the facts cannot be read. The database throws in that case.
- `200` after changing the project's `name`.

Every decision that was made is pushed to `db.audit` as `{ userId, projectId, result }`, with `result` either `'allowed'` or `'denied'`. A request that got no decision writes no record. The function `can` is the one from the chapter.

```ts setup
type Role = 'owner' | 'admin' | 'member' | 'guest';
type Action = 'project:read' | 'project:update' | 'project:delete';
interface Project { id: string; workspaceId: string; ownerId: string; visibility: 'workspace' | 'private'; name: string }
interface Audit { userId: string; projectId: string; result: 'allowed' | 'denied' }

class Db {
  down = false;
  audit: Audit[] = [];
  projects: Project[] = [
    { id: 'p_19', workspaceId: 'w_studio', ownerId: 'u_42', visibility: 'workspace', name: 'Client brief' },
    { id: 'p_15', workspaceId: 'w_acme', ownerId: 'u_7', visibility: 'workspace', name: 'Launch assets' },
    { id: 'p_12', workspaceId: 'w_acme', ownerId: 'u_7', visibility: 'private', name: 'Q3 roadmap' },
  ];
  memberships: Record<string, Role> = { 'u_42 w_studio': 'member', 'u_42 w_acme': 'guest', 'u_7 w_acme': 'admin', 'u_51 w_12': 'owner' };
  private check() { if (this.down) throw new Error('membership query timed out after 200 ms'); }
  // Any project with this ID, in any workspace.
  findById(id: string): Project | null { this.check(); return this.projects.find((p) => p.id === id) ?? null; }
  // The project and the user's role in the project's own workspace, or null.
  findForMember(id: string, userId: string): { project: Project; role: Role } | null {
    const project = this.findById(id);
    const role = project && this.memberships[`${userId} ${project.workspaceId}`];
    return project && role ? { project, role } : null;
  }
}
function can(userId: string, role: Role, action: Action, project: Project): boolean {
  const privileged = role === 'owner' || role === 'admin';
  if (project.visibility === 'private' && project.ownerId !== userId && !privileged) return false;
  if (action === 'project:read') return true;
  if (action === 'project:update') return role !== 'guest';
  return privileged || project.ownerId === userId;
}
```

```ts starter
function rename(db: Db, userId: string | null, projectId: string, name: string): number {
  if (userId === null) return 303;
  const project = db.findById(projectId);
  if (!project) return 404;
  project.name = name; // logged in, so allowed?
  return 200;
}
```

```ts tests
const nameOf = (db: Db, id: string) => db.projects.find((p) => p.id === id)!.name;
test('a browser that is not logged in is sent to the login page', () => {
  assert.equal(rename(new Db(), null, 'p_19', 'x'), 303);
});
test('Dana renames a project in her own workspace, and it is recorded', () => {
  const db = new Db();
  assert.equal(rename(db, 'u_42', 'p_19', 'Client brief v2'), 200);
  assert.equal(nameOf(db, 'p_19'), 'Client brief v2');
  assert.deepEqual(db.audit, [{ userId: 'u_42', projectId: 'p_19', result: 'allowed' }]);
});
test('Nina gets the same 404 for a foreign project and for a missing one', () => {
  const db = new Db();
  assert.equal(rename(db, 'u_51', 'p_19', 'mine'), 404, 'a project of Studio North');
  assert.equal(rename(db, 'u_51', 'p_404', 'mine'), 404, 'an ID that was never issued');
  assert.equal(nameOf(db, 'p_19'), 'Client brief', 'the name after a refused rename');
  assert.deepEqual(db.audit[0], { userId: 'u_51', projectId: 'p_19', result: 'denied' }, 'the refusal must be on record');
});
test('Dana, a guest at Acme, may see p_15 but not rename it', () => {
  const db = new Db();
  assert.equal(rename(db, 'u_42', 'p_15', 'x'), 403);
  assert.equal(nameOf(db, 'p_15'), 'Launch assets');
  assert.equal(db.audit[0]?.result, 'denied');
});
test('a private project in her workspace is hidden from her, not forbidden', () => {
  assert.equal(rename(new Db(), 'u_42', 'p_12', 'x'), 404, 'a 403 would confirm that Acme has a private p_12');
});
test('when the membership query times out, nobody gets in and nothing is decided', () => {
  const db = new Db();
  db.down = true;
  assert.equal(rename(db, 'u_42', 'p_19', 'x'), 503);
  assert.deepEqual(db.audit, [], 'no decision was made about Dana, so there is none to record');
  assert.equal(nameOf(db, 'p_19'), 'Client brief');
});
```

```ts solution
function rename(db: Db, userId: string | null, projectId: string, name: string): number {
  if (userId === null) return 303;
  let found: { project: Project; role: Role } | null;
  try { found = db.findForMember(projectId, userId); } catch { return 503; }
  const record = (result: 'allowed' | 'denied') => db.audit.push({ userId, projectId, result });
  if (!found || !can(userId, found.role, 'project:read', found.project)) {
    record('denied');
    return 404;
  }
  if (!can(userId, found.role, 'project:update', found.project)) {
    record('denied');
    return 403;
  }
  record('allowed');
  found.project.name = name;
  return 200;
}
```

```ts wrong | Lets the request through when the check cannot be made
function rename(db: Db, userId: string | null, projectId: string, name: string): number {
  if (userId === null) return 303;
  const record = (result: 'allowed' | 'denied') => db.audit.push({ userId, projectId, result });
  try {
    const found = db.findForMember(projectId, userId);
    if (!found || !can(userId, found.role, 'project:read', found.project)) { record('denied'); return 404; }
    if (!can(userId, found.role, 'project:update', found.project)) { record('denied'); return 403; }
  } catch { /* an outage is not Dana's fault */ }
  db.projects.find((p) => p.id === projectId)!.name = name;
  record('allowed');
  return 200;
}
```

```ts wrong | Asks only about the update, so a hidden project answers 403
function rename(db: Db, userId: string | null, projectId: string, name: string): number {
  if (userId === null) return 303;
  let found: { project: Project; role: Role } | null;
  try { found = db.findForMember(projectId, userId); } catch { return 503; }
  const record = (result: 'allowed' | 'denied') => db.audit.push({ userId, projectId, result });
  if (!found) { record('denied'); return 404; }
  if (!can(userId, found.role, 'project:update', found.project)) { record('denied'); return 403; }
  record('allowed');
  found.project.name = name;
  return 200;
}
```

hint: Load with `findForMember`. For a stranger it returns `null`, exactly as it does for an ID that does not exist.
hint: Ask `can` twice: first whether the user may read the project, then whether they may update it. The first refusal is a 404 and the second is a 403.
hint: Put only the database call inside `try`, and return 503 from `catch`.
why: The scoped query keeps other workspaces out even if somebody deletes a check below it, and `can` decides what happens inside the workspace. The audit trail stops nothing, but a burst of `denied` records from one user across many IDs is how you would notice the next Nina, who may not be on your side.

## sort | sources | Decide what a rule may rely on
see: decision-model

Each value below is on hand when WorkSphere decides whether a request may edit a project. Sort them by how far an authorization rule may trust them.

item: The `workspace_id` on the project's own row || Current fact || The server read it now, from data the caller cannot edit. The tenant of a decision always comes from here.
item: The workspace in `/w/w_studio/projects/p_19` || Claim by the caller || Nina can type her own workspace there and another workspace's project after it.
item: The role that was copied into the session at login || Out-of-date copy || It was true then. The guest whom Acme removed yesterday still has it today.
item: The membership row read during this request || Current fact || A removal takes effect on the next request, with nothing to invalidate.
item: The header `X-User-Id: 42` || Claim by the caller || Any client can set any header. It identifies, and it proves nothing.
item: The user id in the session row that the cookie points to || Current fact || The cookie is a claim, and finding a live row for it is what turns it into a principal.
item: A hidden form field `ownerId` || Claim by the caller || Hidden means not drawn on the page. Developer tools change it in seconds.

why: The three groups fail in different ways. A claim fails the first time somebody lies, a copy fails quietly when the facts change after it was made, and only the last group survives both.
