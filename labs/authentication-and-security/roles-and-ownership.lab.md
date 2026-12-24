---
title: Build the walls and doors of a shared workspace
minutes: 55
goal: Judge each request by the right tenant, list exactly what each person may read, let the database refuse a grant across tenants, and build a sharing link that expires and can be taken back.
---
Dana is an admin in Studio North and a member in Acme. Omar is a guest with one grant. Eve has no business in either. These three people are enough to break almost every shortcut in a permission system, and the four tasks below use them for that.

## code | gates | Judge by the tenant of the project
see: tenant-isolation

A review found that the project page takes Dana's role from her session's current workspace. Rewrite `judge(session, action, project, db)`. It passes a request through four gates, in this order, and returns the `status` and the gate it was `stoppedBy`. For an allowed request that is `200` and `null`.

1. `tenant`: no role in the project's own workspace: 404.
2. `visibility`: the person cannot see the project: 404. Workspace owners and admins, the project's owner and anyone with a grant see it. A member also sees projects with visibility `workspace`.
3. `action`: 403. Workspace owners and admins and the project's owner may do everything, an `editor` may also `read` and `edit`, and everyone else who sees the project may only `read`.
4. `settings`: a `link` action in a workspace where links are turned off: 403, whoever asks.

`db.role(userId, workspaceId)`, `db.grant(userId, projectId)` and `db.linksEnabled(workspaceId)` read current facts.

```ts setup
type Role = 'owner' | 'admin' | 'member' | 'guest';
type Action = 'read' | 'edit' | 'delete' | 'link';
type Gate = 'tenant' | 'visibility' | 'action' | 'settings';
interface Session { userId: string; currentWorkspace: string }
interface Project { id: string; workspaceId: string; ownerId: string; visibility: 'workspace' | 'private' }
interface Verdict { status: 200 | 403 | 404; stoppedBy: Gate | null }
class Db {
  roles: Record<string, Role> = { 'u_42 w_studio': 'admin', 'u_42 w_acme': 'member', 'u_7 w_acme': 'admin', 'u_88 w_studio': 'guest', 'u_91 w_eve': 'owner' };
  grants: Record<string, 'viewer' | 'editor'> = { 'u_88 p_31': 'viewer', 'u_60 p_31': 'editor' };
  linksOff = new Set(['w_acme']); // Acme's admins turned share links off
  role(userId: string, workspaceId: string): Role | null { return this.roles[`${userId} ${workspaceId}`] ?? null; }
  grant(userId: string, projectId: string): 'viewer' | 'editor' | null { return this.grants[`${userId} ${projectId}`] ?? null; }
  linksEnabled(workspaceId: string): boolean { return !this.linksOff.has(workspaceId); }
}
const P: Record<string, Project> = {
  p_31: { id: 'p_31', workspaceId: 'w_studio', ownerId: 'u_42', visibility: 'workspace' },
  p_27: { id: 'p_27', workspaceId: 'w_studio', ownerId: 'u_42', visibility: 'workspace' },
  p_12: { id: 'p_12', workspaceId: 'w_acme', ownerId: 'u_7', visibility: 'private' },
  p_14: { id: 'p_14', workspaceId: 'w_acme', ownerId: 'u_42', visibility: 'workspace' },
  p_15: { id: 'p_15', workspaceId: 'w_acme', ownerId: 'u_7', visibility: 'workspace' },
};
```

```ts starter
function judge(session: Session, action: Action, project: Project, db: Db): Verdict {
  const role = db.role(session.userId, session.currentWorkspace);
  if (!role) return { status: 404, stoppedBy: 'tenant' };
  if (role === 'owner' || role === 'admin' || project.ownerId === session.userId) return { status: 200, stoppedBy: null };
  return action === 'read' ? { status: 200, stoppedBy: null } : { status: 403, stoppedBy: 'action' };
}
```

```ts tests
const db = new Db();
db.roles['u_60 w_studio'] = 'guest';
const ask = (userId: string, currentWorkspace: string, action: Action, id: string) => judge({ userId, currentWorkspace }, action, P[id], db);
const stop = (status: number, stoppedBy: Gate | null) => ({ status, stoppedBy });
test('Dana deletes in Studio North, and her admin role stays there', () => {
  assert.deepEqual(ask('u_42', 'w_studio', 'delete', 'p_27'), stop(200, null));
  assert.deepEqual(ask('u_42', 'w_studio', 'delete', 'p_12'), stop(404, 'visibility'), 'Priya\'s private project in Acme');
  assert.deepEqual(ask('u_42', 'w_studio', 'delete', 'p_15'), stop(403, 'action'), 'a visible project in Acme that is not hers');
});
test('the workspace shown in the sidebar changes nothing', () => {
  for (const current of ['w_studio', 'w_acme', 'w_nowhere']) assert.deepEqual(ask('u_42', current, 'read', 'p_31'), stop(200, null), `current workspace ${current}`);
});
test('Eve is stopped at the wall', () => {
  assert.deepEqual(ask('u_91', 'w_eve', 'read', 'p_12'), stop(404, 'tenant'));
  assert.deepEqual(ask('u_91', 'w_acme', 'read', 'p_15'), stop(404, 'tenant'), 'she may name any workspace she likes');
});
test('Omar sees the one project with a grant, and may only read it', () => {
  assert.deepEqual(ask('u_88', 'w_studio', 'read', 'p_31'), stop(200, null));
  assert.deepEqual(ask('u_88', 'w_studio', 'edit', 'p_31'), stop(403, 'action'));
  assert.deepEqual(ask('u_88', 'w_studio', 'read', 'p_27'), stop(404, 'visibility'));
});
test('an editor may edit and may not delete or share', () => {
  assert.deepEqual(ask('u_60', 'w_studio', 'edit', 'p_31'), stop(200, null));
  assert.deepEqual(ask('u_60', 'w_studio', 'delete', 'p_31'), stop(403, 'action'));
  assert.deepEqual(ask('u_60', 'w_studio', 'link', 'p_31'), stop(403, 'action'));
});
test('ownership does not override the rules of the workspace', () => {
  assert.deepEqual(ask('u_42', 'w_studio', 'link', 'p_31'), stop(200, null), 'Studio North allows links');
  assert.deepEqual(ask('u_42', 'w_acme', 'link', 'p_14'), stop(403, 'settings'), 'Dana owns p_14, and Acme turned links off');
  assert.deepEqual(ask('u_7', 'w_acme', 'link', 'p_15'), stop(403, 'settings'), 'an admin can change the setting, not ignore it');
});
test('an owner and an admin of the workspace see and do everything in it', () => {
  const own = new Db();
  own.roles['u_1 w_studio'] = 'owner'; own.roles['u_2 w_studio'] = 'admin';
  const secret: Project = { id: 'p_99', workspaceId: 'w_studio', ownerId: 'u_42', visibility: 'private' };
  for (const userId of ['u_1', 'u_2']) assert.deepEqual(judge({ userId, currentWorkspace: 'w_studio' }, 'delete', secret, own), stop(200, null), userId);
});
```

```ts solution
function judge(session: Session, action: Action, project: Project, db: Db): Verdict {
  const { userId } = session;
  const role = db.role(userId, project.workspaceId);
  if (!role) return { status: 404, stoppedBy: 'tenant' };
  const full = role === 'owner' || role === 'admin' || project.ownerId === userId;
  const grant = db.grant(userId, project.id);
  const sees = full || grant !== null || (role === 'member' && project.visibility === 'workspace');
  if (!sees) return { status: 404, stoppedBy: 'visibility' };
  const may = full || action === 'read' || (action === 'edit' && grant === 'editor');
  if (!may) return { status: 403, stoppedBy: 'action' };
  if (action === 'link' && !db.linksEnabled(project.workspaceId)) return { status: 403, stoppedBy: 'settings' };
  return { status: 200, stoppedBy: null };
}
```

```ts wrong | Lets the project's owner skip every later gate
function judge(session: Session, action: Action, project: Project, db: Db): Verdict {
  const role = db.role(session.userId, project.workspaceId);
  if (!role) return { status: 404, stoppedBy: 'tenant' };
  if (role === 'owner' || role === 'admin' || project.ownerId === session.userId) return { status: 200, stoppedBy: null };
  const grant = db.grant(session.userId, project.id);
  if (!grant && !(role === 'member' && project.visibility === 'workspace')) return { status: 404, stoppedBy: 'visibility' };
  if (action === 'read' || (action === 'edit' && grant === 'editor')) return { status: 200, stoppedBy: null };
  return { status: 403, stoppedBy: 'action' };
}
```

```ts wrong | Checks the right tenant, then takes the role from the wrong one
function judge(session: Session, action: Action, project: Project, db: Db): Verdict {
  if (!db.role(session.userId, project.workspaceId)) return { status: 404, stoppedBy: 'tenant' };
  const role = db.role(session.userId, session.currentWorkspace);
  const full = role === 'owner' || role === 'admin' || project.ownerId === session.userId;
  const grant = db.grant(session.userId, project.id);
  if (!full && !grant && !(role === 'member' && project.visibility === 'workspace')) return { status: 404, stoppedBy: 'visibility' };
  if (!full && action !== 'read' && !(action === 'edit' && grant === 'editor')) return { status: 403, stoppedBy: 'action' };
  if (action === 'link' && !db.linksEnabled(project.workspaceId)) return { status: 403, stoppedBy: 'settings' };
  return { status: 200, stoppedBy: null };
}
```

hint: `session.currentWorkspace` should not appear in your answer at all.
hint: Compute "sees the project" first. It decides between 404 and 403.
hint: The settings gate comes last and has no exception for owners or admins.
why: Dana's admin role was real, and it answered for the wrong workspace. That is why "is she an admin?" is not a question. "Is she an admin in the workspace that owns this row?" is one.

## sql | list | Who can read what
see: lists

Nina wants a report for the review: every pair of `user_id` and `project_id` in which that person may read that project, ordered by both. The page cannot call the decision function for each row, so write the rule in SQL. It is the same rule as above. A grant counts only until its `expires_at`; `NULL` means that it never expires. Use the fixed time `TIMESTAMPTZ '2026-10-21 12:00+00'` as the current time.

The tables are `memberships (user_id, workspace_id, role)`, `projects (id, workspace_id, owner_id, visibility)` and `project_grants (workspace_id, project_id, user_id, relation, expires_at)`.

ordered: yes

```sql before
CREATE TABLE memberships (user_id text, workspace_id text, role text, PRIMARY KEY (user_id, workspace_id));
CREATE TABLE projects (id text PRIMARY KEY, workspace_id text, owner_id text, visibility text);
CREATE TABLE project_grants (workspace_id text, project_id text, user_id text, relation text, expires_at timestamptz, PRIMARY KEY (project_id, user_id));
INSERT INTO memberships VALUES ('u_42','w_studio','admin'), ('u_42','w_acme','member'), ('u_7','w_acme','admin'), ('u_88','w_studio','guest'), ('u_91','w_eve','owner');
INSERT INTO projects VALUES ('p_19','w_studio','u_42','workspace'), ('p_27','w_studio','u_42','workspace'), ('p_31','w_studio','u_42','workspace'),
  ('p_12','w_acme','u_7','private'), ('p_14','w_acme','u_42','workspace'), ('p_15','w_acme','u_7','workspace');
INSERT INTO project_grants VALUES ('w_studio','p_31','u_88','viewer',NULL), ('w_studio','p_27','u_88','viewer','2026-10-20 12:00+00');
```

```sql starter
-- Stage 1: whoever is in the workspace can read what is visible in it.
SELECT m.user_id, p.id AS project_id
FROM projects AS p
JOIN memberships AS m ON m.workspace_id = p.workspace_id
WHERE p.visibility = 'workspace'
ORDER BY m.user_id, p.id;
```

```sql solution
SELECT m.user_id, p.id AS project_id
FROM projects AS p
JOIN memberships AS m ON m.workspace_id = p.workspace_id
LEFT JOIN project_grants AS g
  ON g.project_id = p.id AND g.workspace_id = p.workspace_id AND g.user_id = m.user_id
 AND (g.expires_at IS NULL OR g.expires_at > TIMESTAMPTZ '2026-10-21 12:00+00')
WHERE m.role IN ('owner', 'admin')
   OR p.owner_id = m.user_id
   OR g.relation IS NOT NULL
   OR (m.role = 'member' AND p.visibility = 'workspace')
ORDER BY m.user_id, p.id;
```

```sql variant
INSERT INTO memberships VALUES ('u_61','w_studio','member'), ('u_62','w_studio','guest');
INSERT INTO projects VALUES ('p_40','w_studio','u_61','private'), ('p_41','w_studio','u_42','private');
INSERT INTO project_grants VALUES ('w_studio','p_41','u_61','editor',NULL), ('w_studio','p_40','u_62','editor','2026-11-01 12:00+00'),
  ('w_studio','p_19','u_61','editor','2026-10-01 12:00+00');
```

```sql wrong | Treats everyone who is not a guest as if they could see private projects
SELECT m.user_id, p.id AS project_id
FROM projects AS p
JOIN memberships AS m ON m.workspace_id = p.workspace_id
LEFT JOIN project_grants AS g ON g.project_id = p.id AND g.user_id = m.user_id
 AND (g.expires_at IS NULL OR g.expires_at > TIMESTAMPTZ '2026-10-21 12:00+00')
WHERE m.role <> 'guest' OR g.relation IS NOT NULL
ORDER BY m.user_id, p.id;
```

```sql wrong | Tests the expiry in WHERE, so an old grant takes away what the role allows
SELECT m.user_id, p.id AS project_id
FROM projects AS p
JOIN memberships AS m ON m.workspace_id = p.workspace_id
LEFT JOIN project_grants AS g ON g.project_id = p.id AND g.user_id = m.user_id
WHERE (g.expires_at IS NULL OR g.expires_at > TIMESTAMPTZ '2026-10-21 12:00+00')
  AND (m.role IN ('owner', 'admin') OR p.owner_id = m.user_id OR g.relation IS NOT NULL OR (m.role = 'member' AND p.visibility = 'workspace'))
ORDER BY m.user_id, p.id;
```

hint: Join `memberships` on the project's own workspace, and `LEFT JOIN` the grants, because most people have none.
hint: Put the expiry test into the `ON` clause. An expired grant should count as no grant, not as a reason to drop the row.
why: The rule now exists twice, once in SQL and once in TypeScript, and the two can drift apart. WorkSphere keeps them together with a test that generates people and projects and compares both answers for every pair.

## sql | keys | Let the database refuse a grant across tenants
see: tenant-isolation

A bug in the application could still insert a grant that joins Studio North's guest to Acme's private project. Change the tables so that PostgreSQL refuses it: both the project and the person's membership must belong to the workspace named in the grant. When a membership or a project is deleted, its grants must go too.

`project_grants` is empty and has no foreign keys yet. `memberships` has the primary key `(user_id, workspace_id)`. `projects` has the primary key `(id)`.

```sql before
CREATE TABLE memberships (user_id text, workspace_id text, role text NOT NULL, PRIMARY KEY (user_id, workspace_id));
CREATE TABLE projects (id text PRIMARY KEY, workspace_id text NOT NULL, owner_id text NOT NULL);
CREATE TABLE project_grants (workspace_id text NOT NULL, project_id text NOT NULL, user_id text NOT NULL, relation text NOT NULL, PRIMARY KEY (project_id, user_id));
INSERT INTO memberships VALUES ('u_42','w_studio','admin'), ('u_42','w_acme','member'), ('u_7','w_acme','admin'), ('u_88','w_studio','guest');
INSERT INTO projects VALUES ('p_31','w_studio','u_42'), ('p_27','w_studio','u_42'), ('p_12','w_acme','u_7');
```

```sql starter
ALTER TABLE project_grants
  ADD FOREIGN KEY (project_id) REFERENCES projects (id);
```

```sql solution
ALTER TABLE projects ADD UNIQUE (id, workspace_id);
ALTER TABLE project_grants
  ADD FOREIGN KEY (project_id, workspace_id) REFERENCES projects (id, workspace_id) ON DELETE CASCADE,
  ADD FOREIGN KEY (user_id, workspace_id) REFERENCES memberships (user_id, workspace_id) ON DELETE CASCADE;
```

```sql verify
-- Omar, a guest of Studio North, can get a grant on a Studio North project
INSERT INTO project_grants VALUES ('w_studio', 'p_31', 'u_88', 'viewer');
-- A grant in Studio North that points at Acme's p_12 is refused
INSERT INTO project_grants VALUES ('w_studio', 'p_12', 'u_88', 'viewer');
-- A grant in Acme for somebody without a membership there is refused
INSERT INTO project_grants VALUES ('w_acme', 'p_12', 'u_88', 'viewer');
-- Dana can get a grant in Acme, where she is a member
INSERT INTO project_grants VALUES ('w_acme', 'p_12', 'u_42', 'editor');
-- Removing Omar from Studio North is accepted
DELETE FROM memberships WHERE user_id = 'u_88' AND workspace_id = 'w_studio';
-- Deleting the project p_12 is accepted
DELETE FROM projects WHERE id = 'p_12';
-- No grant is left behind by either of them
SELECT count(*) AS grants_left FROM project_grants;
```

```sql wrong | Points at the project alone, so the grant can name any workspace
ALTER TABLE project_grants
  ADD FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE,
  ADD FOREIGN KEY (user_id, workspace_id) REFERENCES memberships (user_id, workspace_id) ON DELETE CASCADE;
```

```sql wrong | Leaves out the cascade, so nobody with a grant can be removed
ALTER TABLE projects ADD UNIQUE (id, workspace_id);
ALTER TABLE project_grants
  ADD FOREIGN KEY (project_id, workspace_id) REFERENCES projects (id, workspace_id),
  ADD FOREIGN KEY (user_id, workspace_id) REFERENCES memberships (user_id, workspace_id);
```

hint: A foreign key may have two columns, and it must point at columns that are unique together. `projects` needs a `UNIQUE (id, workspace_id)` first.
hint: Both foreign keys share the column `workspace_id`. That shared column is what ties the project and the person to one tenant.
why: The check in the application can be forgotten in the next endpoint. A constraint cannot. It also turns "remove Omar" into one `DELETE`, with nothing left over that could come back to life if he is invited again.

## code | links | A sharing link you can take back
see: sharing

A sharing link names nobody, so whoever holds it gets in. Finish the class so that the damage stays small. Times are in milliseconds.

- `create(projectId, now, days = 7)` returns `{ id, token }`. It throws for more than 30 days. The store keeps the SHA-256 of the token, never the token.
- `redeem(token, userId, now)` gives that user a grant with the link's expiry, and returns `true`. For an unknown, expired or revoked link it returns `false` and grants nothing.
- `canRead(userId, projectId, now)` is `true` while the user has a grant for the project that has not expired.
- `revoke(id)` ends the link and every grant made through it, and nothing else.

A link or a grant has expired when `now` reaches `expiresAt`.

```ts setup
const DAY = 86_400_000;
interface Link { id: string; projectId: string; tokenHash: string; expiresAt: number; revoked: boolean }
interface Grant { userId: string; projectId: string; viaLinkId: string; expiresAt: number }
interface Store { links: Link[]; grants: Grant[] }
function newToken(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
```

```ts starter
class ShareLinks {
  constructor(private store: Store) {}

  async create(projectId: string, now: number, days = 7): Promise<{ id: string; token: string }> {
    const token = newToken();
    const id = `link_${this.store.links.length + 1}`;
    this.store.links.push({ id, projectId, tokenHash: token, expiresAt: now + days * DAY, revoked: false });
    return { id, token };
  }

  async redeem(token: string, userId: string, now: number): Promise<boolean> {
    return false;
  }

  canRead(userId: string, projectId: string, now: number): boolean {
    return false;
  }

  revoke(id: string): void {}
}
```

```ts tests
const setUp = () => { const store: Store = { links: [], grants: [] }; return { store, links: new ShareLinks(store) }; };
test('a colleague at Globex opens the link and can read one project', async () => {
  const { links } = setUp();
  const { token } = await links.create('p_31', 0);
  assert.equal(await links.redeem(token, 'u_70', DAY), true);
  assert.equal(links.canRead('u_70', 'p_31', DAY), true);
  assert.equal(links.canRead('u_70', 'p_27', DAY), false, 'another project');
  assert.equal(links.canRead('u_91', 'p_31', DAY), false, 'somebody who never opened the link');
});
test('a stolen copy of the store contains no working link', async () => {
  const { store, links } = setUp();
  const { token } = await links.create('p_31', 0);
  assert.ok(!JSON.stringify(store).includes(token), 'the token itself is in the store');
  assert.equal(await links.redeem(store.links[0].tokenHash, 'u_91', 1), false, 'the stored value was accepted as a token');
});
test('after seven days the link is dead, and so is what it gave', async () => {
  const { links } = setUp();
  const { token } = await links.create('p_31', 0);
  await links.redeem(token, 'u_70', DAY);
  assert.equal(links.canRead('u_70', 'p_31', 7 * DAY - 1), true, 'one millisecond before');
  assert.equal(links.canRead('u_70', 'p_31', 7 * DAY), false, 'the grant must end with the link, not seven days after it was opened');
  assert.equal(await links.redeem(token, 'u_71', 7 * DAY), false);
});
test('no link lives longer than 30 days', async () => {
  const { links } = setUp();
  await links.create('p_31', 0, 30);
  await assert.rejects(() => links.create('p_31', 0, 31), undefined, 'create(…, 31)');
});
test('Eve got the forwarded email; Dana revokes the link, and only that one', async () => {
  const { links } = setUp();
  const leaked = await links.create('p_31', 0);
  const other = await links.create('p_31', 0);
  await links.redeem(leaked.token, 'u_91', 1);
  await links.redeem(other.token, 'u_70', 1);
  links.revoke(leaked.id);
  assert.equal(links.canRead('u_91', 'p_31', 2), false, 'Eve still has her grant');
  assert.equal(await links.redeem(leaked.token, 'u_91', 2), false, 'Eve opened the revoked link again');
  assert.equal(links.canRead('u_70', 'p_31', 2), true, 'the colleague used the other link');
});
```

```ts solution
class ShareLinks {
  constructor(private store: Store) {}

  async create(projectId: string, now: number, days = 7): Promise<{ id: string; token: string }> {
    if (days > 30) throw new Error('a sharing link lasts at most 30 days');
    const token = newToken();
    const id = `link_${this.store.links.length + 1}`;
    this.store.links.push({ id, projectId, tokenHash: await sha256hex(token), expiresAt: now + days * DAY, revoked: false });
    return { id, token };
  }

  async redeem(token: string, userId: string, now: number): Promise<boolean> {
    const hash = await sha256hex(token);
    const link = this.store.links.find((l) => l.tokenHash === hash);
    if (!link || link.revoked || now >= link.expiresAt) return false;
    this.store.grants.push({ userId, projectId: link.projectId, viaLinkId: link.id, expiresAt: link.expiresAt });
    return true;
  }

  canRead(userId: string, projectId: string, now: number): boolean {
    return this.store.grants.some((g) => g.userId === userId && g.projectId === projectId && now < g.expiresAt);
  }

  revoke(id: string): void {
    for (const link of this.store.links) if (link.id === id) link.revoked = true;
    this.store.grants = this.store.grants.filter((g) => g.viaLinkId !== id);
  }
}
```

```ts wrong | Revokes the link and forgets the people who already used it
class ShareLinks {
  constructor(private store: Store) {}
  async create(projectId: string, now: number, days = 7): Promise<{ id: string; token: string }> {
    if (days > 30) throw new Error('too long');
    const token = newToken();
    const id = `link_${this.store.links.length + 1}`;
    this.store.links.push({ id, projectId, tokenHash: await sha256hex(token), expiresAt: now + days * DAY, revoked: false });
    return { id, token };
  }
  async redeem(token: string, userId: string, now: number): Promise<boolean> {
    const hash = await sha256hex(token);
    const link = this.store.links.find((l) => l.tokenHash === hash);
    if (!link || link.revoked || now >= link.expiresAt) return false;
    this.store.grants.push({ userId, projectId: link.projectId, viaLinkId: link.id, expiresAt: link.expiresAt });
    return true;
  }
  canRead(userId: string, projectId: string, now: number): boolean {
    return this.store.grants.some((g) => g.userId === userId && g.projectId === projectId && now < g.expiresAt);
  }
  revoke(id: string): void { for (const link of this.store.links) if (link.id === id) link.revoked = true; }
}
```

hint: Hash the token in `create` and again in `redeem`, and compare the hashes.
hint: Copy the link's `expiresAt` into the grant. Do not compute a new one.
hint: `viaLinkId` is there so that `revoke` can find the grants that came from one link.
why: You did not stop Eve from opening the link, and no design could: possession is all a link asks for. What you control is how much she gets, for how long, and whether one click ends it. What she read before that click stays read.
