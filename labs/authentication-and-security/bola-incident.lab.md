---
title: Close the export hole and prove it stays closed
minutes: 40
goal: Fix the export route, build the matrix that would have caught it, find who used it, and raise the alarm the next time someone probes.
---
A researcher changed one ID in a URL and received a Globex project. The token was valid and the scope was right. You will run the incident from the fix to the alert.

## code | export | Fix the export route
see: fix

Write `exportProject(userId, projectId)`. The token and scope are already checked. Return `{ status: 200, files }` with the files from `zipOf(project)`, or `{ status: 404 }`.

A user may export a project that they may read: they must be a member of its workspace, and the project must be workspace-visible, or owned by them, or they must be an `admin` there. Answer everything else exactly as you answer an ID that does not exist.

```ts setup
interface Project { id: string; workspaceId: string; ownerId: string; visibility: 'workspace' | 'private'; files: string[] }
interface Membership { userId: string; workspaceId: string; role: 'admin' | 'member' }
const projects: Project[] = [
  { id: 'p_27', workspaceId: 'w_studio', ownerId: 'u_42', visibility: 'workspace', files: ['brief.md'] },
  { id: 'p_12', workspaceId: 'w_acme', ownerId: 'u_7', visibility: 'private', files: ['roadmap.md'] },
  { id: 'p_14', workspaceId: 'w_acme', ownerId: 'u_42', visibility: 'workspace', files: ['intranet.md'] },
  { id: 'p_7713', workspaceId: 'w_globex', ownerId: 'u_88', visibility: 'workspace', files: ['launch.md'] },
];
const memberships: Membership[] = [
  { userId: 'u_42', workspaceId: 'w_studio', role: 'admin' },
  { userId: 'u_42', workspaceId: 'w_acme', role: 'member' },
  { userId: 'u_7', workspaceId: 'w_acme', role: 'admin' },
  { userId: 'u_88', workspaceId: 'w_globex', role: 'admin' },
];
const findById = (id: string) => projects.find((p) => p.id === id);          // unscoped: any tenant's row
const membershipsOf = (userId: string) => memberships.filter((m) => m.userId === userId);
const zipOf = (project: Project) => project.files;
type Result = { status: 200; files: string[] } | { status: 403 } | { status: 404 };
```

```ts starter
function exportProject(userId: string, projectId: string): Result {
  const project = findById(projectId); // the handler as it shipped
  if (!project) return { status: 404 };
  return { status: 200, files: zipOf(project) };
}
```

```ts tests
test('Dana exports her own projects in both workspaces', () => {
  assert.deepEqual(exportProject('u_42', 'p_27'), { status: 200, files: ['brief.md'] });
  assert.deepEqual(exportProject('u_42', 'p_14'), { status: 200, files: ['intranet.md'] });
});
test('another tenant’s project looks like one that does not exist', () => {
  assert.deepEqual(exportProject('u_42', 'p_7713'), exportProject('u_42', 'p_9999'), 'the answer tells a prober which IDs are real');
  assert.deepEqual(exportProject('u_42', 'p_7713'), { status: 404 });
});
test('membership alone does not open a private project', () => {
  assert.deepEqual(exportProject('u_42', 'p_12'), { status: 404 });
});
test('a project’s owner who has left the workspace is out', () => {
  const at = memberships.findIndex((m) => m.userId === 'u_42' && m.workspaceId === 'w_acme');
  const [left] = memberships.splice(at, 1); // Acme removes Dana, and p_14 still names her as its owner
  try { assert.deepEqual(exportProject('u_42', 'p_14'), { status: 404 }); } finally { memberships.splice(at, 0, left); }
});
test('an admin of the workspace may export it', () => {
  assert.equal(exportProject('u_7', 'p_14').status, 200);
  assert.equal(exportProject('u_7', 'p_12').status, 200);
});
test('being admin somewhere else counts for nothing', () => {
  assert.equal(exportProject('u_88', 'p_12').status, 404);
});
test('a private project opens for its owner and for an admin, and for nobody else', () => {
  projects.push({ id: 'p_15', workspaceId: 'w_acme', ownerId: 'u_42', visibility: 'private', files: ['notes.md'] });
  try {
    assert.equal(exportProject('u_42', 'p_15').status, 200, 'Dana owns it');
    assert.equal(exportProject('u_7', 'p_15').status, 200, 'Priya is an admin there, and does not own it');
    assert.equal(exportProject('u_88', 'p_15').status, 404);
  } finally { projects.pop(); }
});
```

```ts solution
function exportProject(userId: string, projectId: string): Result {
  const mine = membershipsOf(userId);
  const project = projects.find((p) => p.id === projectId && mine.some((m) => m.workspaceId === p.workspaceId));
  if (!project) return { status: 404 };
  const role = mine.find((m) => m.workspaceId === project.workspaceId)?.role;
  const mayRead = project.visibility === 'workspace' || project.ownerId === userId || role === 'admin';
  return mayRead ? { status: 200, files: zipOf(project) } : { status: 404 };
}
```

```ts wrong | Checks the tenant and stops there
function exportProject(userId: string, projectId: string): Result {
  const project = findById(projectId);
  if (!project || !membershipsOf(userId).some((m) => m.workspaceId === project.workspaceId)) return { status: 404 };
  return { status: 200, files: zipOf(project) };
}
```

```ts wrong | Answers 403 for another tenant, which confirms that the project exists
function exportProject(userId: string, projectId: string): Result {
  const project = findById(projectId);
  if (!project) return { status: 404 };
  const membership = membershipsOf(userId).find((m) => m.workspaceId === project.workspaceId);
  if (!membership) return { status: 403 };
  const mayRead = project.visibility === 'workspace' || project.ownerId === userId || membership.role === 'admin';
  return mayRead ? { status: 200, files: zipOf(project) } : { status: 404 };
}
```

```ts wrong | Lets the project's owner in before it asks about membership
function exportProject(userId: string, projectId: string): Result {
  const project = findById(projectId);
  if (!project) return { status: 404 };
  if (project.ownerId === userId) return { status: 200, files: zipOf(project) };
  const membership = membershipsOf(userId).find((m) => m.workspaceId === project.workspaceId);
  if (!membership) return { status: 404 };
  const mayRead = project.visibility === 'workspace' || membership.role === 'admin';
  return mayRead ? { status: 200, files: zipOf(project) } : { status: 404 };
}
```

```ts wrong | Asks whether the user is an admin anywhere
function exportProject(userId: string, projectId: string): Result {
  const mine = membershipsOf(userId);
  const project = projects.find((p) => p.id === projectId && mine.some((m) => m.workspaceId === p.workspaceId));
  if (!project) return { status: 404 };
  const mayRead = project.visibility === 'workspace' || project.ownerId === userId || mine.some((m) => m.role === 'admin');
  return mayRead ? { status: 200, files: zipOf(project) } : { status: 404 };
}
```

hint: Scope the load first: find the project only among the workspaces that this user belongs to.
hint: The role that counts is the one in the project's own workspace.
why: The scoped load makes the tenant boundary structural. The check after it is policy inside the tenant, and each of the two still protects something when the other one has a mistake.

## code | matrix | Build the matrix that would have caught it
see: matrix

Four routes, five kinds of caller, two tenants. `call(route, caller, tenant)` sends a real request at an object in that tenant and returns the status. The callers are all people of tenant `'a'` (`outsider` belongs to neither tenant).

Write `findHoles()`. Try every combination, work out the right status from `POLICY`, and return one string per broken route, without repeats:

- `"BOLA <route>"`: a request at tenant `'b'`, or by the outsider, returned 200;
- `"BFLA <route>"`: a member of the right tenant without the role got 200;
- `"REFUSES <route>"`: someone who should be allowed did not get 200.

```ts setup
type Caller = 'owner' | 'admin' | 'member' | 'guest' | 'outsider';
type Tenant = 'a' | 'b';
type Route = 'read' | 'export' | 'delete' | 'audit-events';
const ROUTES: Route[] = ['read', 'export', 'delete', 'audit-events'];
const CALLERS: Caller[] = ['owner', 'admin', 'member', 'guest', 'outsider'];
const TENANTS: Tenant[] = ['a', 'b'];
// Who may use each route, on objects of their own tenant. The guest holds a grant on the project.
const POLICY: Record<Route, Caller[]> = {
  read: ['owner', 'admin', 'member', 'guest'],
  export: ['owner', 'admin', 'member', 'guest'],
  delete: ['owner', 'admin'],
  'audit-events': ['owner', 'admin'],
};
let bugs = new Set<string>();
function call(route: Route, caller: Caller, tenant: Tenant): number {
  const inTenant = tenant === 'a' && caller !== 'outsider';
  if (bugs.has('export-unscoped') && route === 'export') return 200;
  if (bugs.has('audit-any-member') && route === 'audit-events') return inTenant ? 200 : 404;
  if (bugs.has('delete-nobody') && route === 'delete') return inTenant ? 403 : 404;
  if (!inTenant) return 404;
  return POLICY[route].includes(caller) ? 200 : 403;
}
```

```ts starter
function findHoles(): string[] {
  // The tests that shipped with the export route: one user, their own data.
  return ROUTES.filter((route) => call(route, 'owner', 'a') !== 200).map((route) => `REFUSES ${route}`);
}
```

```ts tests
const found = (...which: string[]) => { bugs = new Set(which); return [...findHoles()].sort(); };
test('a correct router has no holes', () => {
  assert.deepEqual(found(), []);
});
test('the export route of the incident is caught', () => {
  assert.deepEqual(found('export-unscoped'), ['BOLA export']);
});
test('a member reading the audit log is caught', () => {
  assert.deepEqual(found('audit-any-member'), ['BFLA audit-events']);
});
test('refusing the people who should get in is a bug too', () => {
  assert.deepEqual(found('delete-nobody'), ['REFUSES delete']);
});
test('three bugs at once are all reported', () => {
  assert.deepEqual(found('export-unscoped', 'audit-any-member', 'delete-nobody'), ['BFLA audit-events', 'BOLA export', 'REFUSES delete']);
});
```

```ts solution
function findHoles(): string[] {
  const holes = new Set<string>();
  for (const route of ROUTES) {
    for (const caller of CALLERS) {
      for (const tenant of TENANTS) {
        const status = call(route, caller, tenant);
        const inTenant = tenant === 'a' && caller !== 'outsider';
        const allowed = inTenant && POLICY[route].includes(caller);
        if (allowed && status !== 200) holes.add(`REFUSES ${route}`);
        if (!allowed && status === 200) holes.add(`${inTenant ? 'BFLA' : 'BOLA'} ${route}`);
      }
    }
  }
  return [...holes];
}
```

```ts wrong | Tests only the people and objects of one tenant
function findHoles(): string[] {
  const holes = new Set<string>();
  for (const route of ROUTES) for (const caller of CALLERS.filter((c) => c !== 'outsider')) {
    const status = call(route, caller, 'a');
    const allowed = POLICY[route].includes(caller);
    if (allowed && status !== 200) holes.add(`REFUSES ${route}`);
    if (!allowed && status === 200) holes.add(`BFLA ${route}`);
  }
  return [...holes];
}
```

```ts wrong | Tries only the owner and a stranger
function findHoles(): string[] {
  const holes = new Set<string>();
  for (const route of ROUTES) for (const tenant of TENANTS) {
    const mine = call(route, 'owner', tenant);
    if (tenant === 'a' && mine !== 200) holes.add(`REFUSES ${route}`);
    if (tenant === 'b' && mine === 200) holes.add(`BOLA ${route}`);
    if (call(route, 'outsider', tenant) === 200) holes.add(`BOLA ${route}`);
  }
  return [...holes];
}
```

hint: Three nested loops give you all the cases. A caller is inside the object's tenant only when the tenant is `'a'` and the caller is not the outsider.
hint: Outside the tenant, any 200 is a BOLA. Inside it, a 200 without the role is a BFLA.
why: One user and their own data can never find a BOLA. The cells that find it are the ones where the right answer is a refusal, and someone has to write those down.

## code | exposure | Find who used it
see: detection

The route was open for nine days. Write `crossTenantReads(events, memberships)`: it returns the `requestId` of every **successful** event where the subject had no membership in the workspace that owns the object **at the time of the event**.

A membership counts from `from` up to, but not including, `to` (a missing `to` means it still exists).

```ts setup
interface ExportEvent { requestId: string; at: number; subjectId: string; objectWorkspaceId: string; status: number }
interface Membership { userId: string; workspaceId: string; from: number; to?: number }
```

```ts starter
function crossTenantReads(events: ExportEvent[], memberships: Membership[]): string[] {
  return [];
}
```

```ts tests
const members: Membership[] = [
  { userId: 'u_res', workspaceId: 'w_res', from: 0 },
  { userId: 'u_42', workspaceId: 'w_studio', from: 0 },
  { userId: 'u_42', workspaceId: 'w_acme', from: 0, to: 500 },
  { userId: 'u_new', workspaceId: 'w_globex', from: 900 },
];
const ev = (requestId: string, at: number, subjectId: string, objectWorkspaceId: string, status = 200): ExportEvent => ({ requestId, at, subjectId, objectWorkspaceId, status });
test('a stranger’s successful export is listed, their own is not', () => {
  assert.deepEqual(crossTenantReads([ev('r1', 10, 'u_res', 'w_res'), ev('r2', 11, 'u_res', 'w_globex')], members), ['r2']);
});
test('a refused attempt read nothing', () => {
  assert.deepEqual(crossTenantReads([ev('r3', 12, 'u_res', 'w_globex', 404)], members), []);
});
test('membership is judged at the time of the read, not today', () => {
  const events = [ev('before', 100, 'u_42', 'w_acme'), ev('after', 500, 'u_42', 'w_acme'), ev('early', 800, 'u_new', 'w_globex'), ev('joined', 900, 'u_new', 'w_globex')];
  assert.deepEqual(crossTenantReads(events, members), ['after', 'early']);
});
test('somebody else’s membership does not help', () => {
  assert.deepEqual(crossTenantReads([ev('r9', 50, 'u_res', 'w_studio')], members), ['r9'], 'Dana belongs to w_studio, u_res does not');
});
```

```ts solution
function crossTenantReads(events: ExportEvent[], memberships: Membership[]): string[] {
  return events
    .filter((e) => e.status === 200)
    .filter((e) => !memberships.some((m) => m.userId === e.subjectId && m.workspaceId === e.objectWorkspaceId && m.from <= e.at && (m.to === undefined || e.at < m.to)))
    .map((e) => e.requestId);
}
```

```ts wrong | Compares with today's memberships
function crossTenantReads(events: ExportEvent[], memberships: Membership[]): string[] {
  return events
    .filter((e) => e.status === 200)
    .filter((e) => !memberships.some((m) => m.userId === e.subjectId && m.workspaceId === e.objectWorkspaceId && m.to === undefined))
    .map((e) => e.requestId);
}
```

```ts wrong | Counts refused attempts as data that left
function crossTenantReads(events: ExportEvent[], memberships: Membership[]): string[] {
  return events
    .filter((e) => !memberships.some((m) => m.userId === e.subjectId && m.workspaceId === e.objectWorkspaceId && m.from <= e.at && (m.to === undefined || e.at < m.to)))
    .map((e) => e.requestId);
}
```

hint: Filter for status 200 first, then keep the events for which no membership was valid at `e.at`.
why: This answer decides what happens next. Three reads by one researcher is a fix and a notice to one customer. Three hundred by a stranger is a breach disclosure.

## code | alert | Raise the alarm on probing
see: detection

Write `probers(denies)`: the subjects who were refused **more than 5 different objects of other tenants within one hour**. Each event is a deny written by the decision point. Times are in seconds, the events can be in any order, and two events count as within one hour when they are less than 3600 seconds apart. Return each subject once, in alphabetical order.

```ts setup
interface Deny { at: number; subjectId: string; objectId: string; subjectInObjectWorkspace: boolean }
```

```ts starter
function probers(denies: Deny[]): string[] {
  return [];
}
```

```ts tests
const run = (subjectId: string, start: number, count: number, gap: number, inside = false): Deny[] =>
  Array.from({ length: count }, (_, i) => ({ at: start + i * gap, subjectId, objectId: `p_${7700 + i}`, subjectInObjectWorkspace: inside }));
test('six strangers’ objects in a few minutes raise the alarm', () => {
  assert.deepEqual(probers(run('eve', 100, 6, 60)), ['eve']);
});
test('five do not', () => {
  assert.deepEqual(probers(run('eve', 100, 5, 60)), []);
});
test('one object retried twenty times is not enumeration', () => {
  assert.deepEqual(probers(run('bob', 100, 20, 10).map((d) => ({ ...d, objectId: 'p_1' }))), []);
});
test('refusals inside your own workspace are not cross-tenant probing', () => {
  assert.deepEqual(probers(run('dana', 100, 9, 60, true)), []);
});
test('a burst that straddles the top of the hour is still a burst', () => {
  assert.deepEqual(probers(run('eve', 3500, 6, 40).reverse()), ['eve'], 'use a sliding window, not clock hours');
});
test('slow probing below the threshold stays quiet', () => {
  assert.deepEqual(probers(run('eve', 0, 12, 720)), [], 'at most 5 of these fall within any one hour');
});
test('each subject is counted alone, and the list is alphabetical', () => {
  const half = (who: string, from: number) => run(who, 100, 6, 60).slice(from, from + 3);
  assert.deepEqual(probers([...half('bob', 0), ...half('eve', 3)]), [], 'three objects each');
  assert.deepEqual(probers([...run('zed', 100, 6, 60), ...run('ann', 5000, 6, 60)]), ['ann', 'zed']);
});
```

```ts solution
function probers(denies: Deny[]): string[] {
  const outside = denies.filter((d) => !d.subjectInObjectWorkspace).sort((a, b) => a.at - b.at);
  const found = new Set<string>();
  for (const first of outside) {
    const inWindow = outside.filter((d) => d.subjectId === first.subjectId && d.at >= first.at && d.at - first.at < 3600);
    if (new Set(inWindow.map((d) => d.objectId)).size > 5) found.add(first.subjectId);
  }
  return [...found].sort();
}
```

```ts wrong | Counts in clock hours
function probers(denies: Deny[]): string[] {
  const buckets = new Map<string, Set<string>>();
  const found = new Set<string>();
  for (const d of denies) {
    if (d.subjectInObjectWorkspace) continue;
    const key = `${d.subjectId} ${Math.floor(d.at / 3600)}`;
    const objects = buckets.get(key) ?? new Set<string>();
    buckets.set(key, objects.add(d.objectId));
    if (objects.size > 5) found.add(d.subjectId);
  }
  return [...found].sort();
}
```

```ts wrong | Counts refusals instead of different objects
function probers(denies: Deny[]): string[] {
  const outside = denies.filter((d) => !d.subjectInObjectWorkspace);
  return [...new Set(outside.filter((f) => outside.filter((d) => d.subjectId === f.subjectId && d.at >= f.at && d.at - f.at < 3600).length > 5).map((f) => f.subjectId))].sort();
}
```

hint: For each event, look at the same subject's events in the hour that starts there.
hint: A `Set` of `objectId` counts different objects.
why: This rule hears someone testing doors that are locked. It hears nothing from a route that never asks the decision point, which is why the matrix, not the alert, is what keeps the next hole from shipping.
