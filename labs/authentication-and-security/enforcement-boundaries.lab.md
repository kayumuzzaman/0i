---
title: Make a forgotten check fail closed
minutes: 45
goal: Write a row-level security boundary that survives an attack on it, put the request checks in the right order, and stop a lint rule from being switched off quietly.
---
The export route is fixed. The next one that forgets its check must not be able to return another tenant's rows, and the build should say so before a customer does. You will add the three guards.

The database is a real PostgreSQL with a small WorkSphere schema of its own.

## sql | rls | Add the second tenant boundary
see: rls

`projects` holds `p_27` (Studio North), `p_12` (Acme) and `p_e` (Eve's own workspace, `w_eve`). Dana is `u_42` and Eve is `u_91`. The application connects as `ws_app` and sets `app.user_id` for one transaction. You are running as `ws_owner`, who owns the tables. The `memberships` table already has its own row security.

Protect `projects`:

1. A `SECURITY DEFINER` function `app_member_workspaces()` that returns the workspaces of the current `app.user_id`, and nothing when it is not set.
2. Row security that applies to the owner too.
3. For `ws_app`: a **restrictive** policy for the tenant boundary, on reads and writes, and the permissive policy that it needs beside it.

Expect an attacker who can run any SQL as `ws_app`, for example through an injection.

```sql before
DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ws_owner') THEN CREATE ROLE ws_owner; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ws_app') THEN CREATE ROLE ws_app; END IF; END $$;
GRANT USAGE ON SCHEMA public TO ws_app;
GRANT USAGE, CREATE ON SCHEMA public TO ws_owner;
CREATE TABLE memberships (user_id text, workspace_id text);
CREATE TABLE projects (id text PRIMARY KEY, workspace_id text NOT NULL);
ALTER TABLE memberships OWNER TO ws_owner;
ALTER TABLE projects OWNER TO ws_owner;
INSERT INTO memberships VALUES ('u_42', 'w_studio'), ('u_42', 'w_acme'), ('u_91', 'w_eve');
INSERT INTO projects VALUES ('p_27', 'w_studio'), ('p_12', 'w_acme'), ('p_e', 'w_eve');
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_rows ON memberships TO ws_app USING (user_id = current_setting('app.user_id', true));
GRANT SELECT ON memberships TO ws_app;
GRANT SELECT, UPDATE ON projects TO ws_app;

-- Helpers for the checks.
CREATE FUNCTION visible_to(who text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('app.user_id', who, true);
  RETURN (SELECT coalesce(string_agg(id, ',' ORDER BY id), 'nothing') FROM projects);
END $$;
CREATE FUNCTION move_project(who text, project text, target text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  PERFORM set_config('app.user_id', who, true);
  UPDATE projects SET workspace_id = target WHERE id = project;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN CASE WHEN n = 0 THEN 'no such row' ELSE 'moved' END;
EXCEPTION WHEN insufficient_privilege THEN RETURN 'refused';
END $$;
CREATE FUNCTION shadow_attack(who text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  CREATE TEMP TABLE memberships (user_id text, workspace_id text);
  INSERT INTO pg_temp.memberships VALUES (who, 'w_acme'), (who, 'w_studio'), (who, 'w_eve');
  GRANT SELECT ON pg_temp.memberships TO PUBLIC;
  RETURN visible_to(who);
END $$;
SET ROLE ws_owner;
```

```sql starter
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant ON projects TO ws_app
  USING (true);  -- "the repository already filters"
```

```sql solution
CREATE FUNCTION app_member_workspaces() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT workspace_id FROM public.memberships
  WHERE user_id = NULLIF(current_setting('app.user_id', true), '')
$$;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;
CREATE POLICY projects_tenant ON projects AS RESTRICTIVE TO ws_app
  USING (workspace_id IN (SELECT app_member_workspaces()))
  WITH CHECK (workspace_id IN (SELECT app_member_workspaces()));
CREATE POLICY projects_base ON projects AS PERMISSIVE TO ws_app USING (true) WITH CHECK (true);
```

```sql verify
-- back to the administrator
RESET ROLE;
-- act as the application
SET ROLE ws_app;
-- Eve cannot read Acme by shadowing the memberships table
SELECT shadow_attack('u_91');
-- remove the attacker's table
DROP TABLE IF EXISTS pg_temp.memberships;
-- Dana sees her two workspaces
SELECT visible_to('u_42');
-- Eve sees only her own
SELECT visible_to('u_91');
-- no principal, no rows
SELECT visible_to('');
-- Dana cannot move a project into a workspace that is not hers
SELECT move_project('u_42', 'p_27', 'w_eve');
-- Eve cannot pull Acme's project into her own workspace
SELECT move_project('u_91', 'p_12', 'w_eve');
-- back to the administrator again
RESET ROLE;
-- a later feature adds a permissive policy
CREATE POLICY feature ON projects FOR SELECT TO ws_app USING (true);
-- act as the application again
SET ROLE ws_app;
-- the new policy does not widen the boundary
SELECT visible_to('u_91');
-- back once more
RESET ROLE;
-- act as the table owner
SET ROLE ws_owner;
-- the owner does not slip past the policies
SELECT visible_to('');
```

```sql wrong | Leaves pg_temp out of the search_path, so a temporary table is searched first
CREATE FUNCTION app_member_workspaces() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT workspace_id FROM memberships WHERE user_id = NULLIF(current_setting('app.user_id', true), '')
$$;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;
CREATE POLICY projects_tenant ON projects AS RESTRICTIVE TO ws_app
  USING (workspace_id IN (SELECT app_member_workspaces())) WITH CHECK (workspace_id IN (SELECT app_member_workspaces()));
CREATE POLICY projects_base ON projects AS PERMISSIVE TO ws_app USING (true) WITH CHECK (true);
```

```sql wrong | Forgets FORCE, so the owner reads everything
CREATE FUNCTION app_member_workspaces() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT workspace_id FROM public.memberships WHERE user_id = NULLIF(current_setting('app.user_id', true), '')
$$;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY projects_tenant ON projects AS RESTRICTIVE TO ws_app
  USING (workspace_id IN (SELECT app_member_workspaces())) WITH CHECK (workspace_id IN (SELECT app_member_workspaces()));
CREATE POLICY projects_base ON projects AS PERMISSIVE TO ws_app USING (true) WITH CHECK (true);
```

```sql wrong | Makes the boundary an ordinary permissive policy, which the next one widens
CREATE FUNCTION app_member_workspaces() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT workspace_id FROM public.memberships WHERE user_id = NULLIF(current_setting('app.user_id', true), '')
$$;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;
CREATE POLICY projects_tenant ON projects TO ws_app
  USING (workspace_id IN (SELECT app_member_workspaces())) WITH CHECK (workspace_id IN (SELECT app_member_workspaces()));
```

hint: Inside the function, `NULLIF(current_setting('app.user_id', true), '')` turns "not set" into NULL, which matches no row.
hint: A `SECURITY DEFINER` function needs `SET search_path = pg_catalog, public, pg_temp`. Unless `pg_temp` is named, temporary tables are searched before everything else.
hint: `ENABLE` and `FORCE ROW LEVEL SECURITY` are two statements. A restrictive policy only narrows, so add one permissive policy `USING (true)` beside it.
why: The boundary now holds for a query that forgot its join. It does not hold against code that can set `app.user_id` itself, which is why this is the second layer and not the first.

## code | pipeline | Put the five checks in order
see: pipeline

Write `handle(req)` for `PATCH /v1/projects/{projectId}` (rename). Return the status code.

1. No principal: `401`. Nothing else runs.
2. The principal lacks the scope `projects:write`: `403`, before anything is loaded.
3. Load with `repo.findInMemberWorkspace(projectId, userId)`. No row: `404`.
4. Ask `decide(userId, project)`. `'unavailable'`: `503`. `'hide'`: `404`. `'deny'`: `403`.
5. Only then call `rename(project)` and return `200`.

```ts setup
interface Principal { userId: string; scopes: string[] }
interface Project { id: string; workspaceId: string }
interface Req { principal?: Principal; projectId: string }
type Decision = 'allow' | 'deny' | 'hide' | 'unavailable';
let log: string[] = [];
let decision: Decision = 'allow';
const rows: Project[] = [{ id: 'p_31', workspaceId: 'w_studio' }];
const members: Record<string, string[]> = { u_omar: ['w_studio'], u_91: ['w_eve'] };
const repo = {
  findInMemberWorkspace(id: string, userId: string): Project | undefined {
    log.push('load');
    return rows.find((p) => p.id === id && members[userId]?.includes(p.workspaceId));
  },
};
const decide = (userId: string, project: Project): Decision => { log.push('decide'); return decision; };
const rename = (project: Project) => { log.push('rename'); };
```

```ts starter
function handle(req: Req): 200 | 401 | 403 | 404 | 503 {
  if (!req.principal) return 401;
  rename({ id: req.projectId, workspaceId: '?' });
  return 200;
}
```

```ts tests
const omar: Principal = { userId: 'u_omar', scopes: ['projects:read', 'projects:write'] };
const run = (req: Req, d: Decision = 'allow') => { log = []; decision = d; return [handle(req), log.join(' ')] as const; };
test('no credential: nothing is touched', () => {
  assert.deepEqual(run({ projectId: 'p_31' }), [401, '']);
});
test('a missing scope is refused before the database', () => {
  assert.deepEqual(run({ principal: { ...omar, scopes: ['projects:read'] }, projectId: 'p_31' }), [403, '']);
});
test('another tenant gets the same 404 as a missing ID, with no decision needed', () => {
  assert.deepEqual(run({ principal: { ...omar, userId: 'u_91' }, projectId: 'p_31' }), [404, 'load']);
  assert.deepEqual(run({ principal: omar, projectId: 'p_404' }), [404, 'load']);
});
test('a visible project he may not change is 403', () => {
  assert.deepEqual(run({ principal: omar, projectId: 'p_31' }, 'deny'), [403, 'load decide']);
});
test('a hidden one is 404', () => {
  assert.deepEqual(run({ principal: omar, projectId: 'p_31' }, 'hide'), [404, 'load decide']);
});
test('no facts, no decision, no change', () => {
  assert.deepEqual(run({ principal: omar, projectId: 'p_31' }, 'unavailable'), [503, 'load decide']);
});
test('only an allowed request reaches the handler', () => {
  assert.deepEqual(run({ principal: omar, projectId: 'p_31' }), [200, 'load decide rename']);
});
```

```ts solution
function handle(req: Req): 200 | 401 | 403 | 404 | 503 {
  if (!req.principal) return 401;
  if (!req.principal.scopes.includes('projects:write')) return 403;
  const project = repo.findInMemberWorkspace(req.projectId, req.principal.userId);
  if (!project) return 404;
  const verdict = decide(req.principal.userId, project);
  if (verdict === 'unavailable') return 503;
  if (verdict === 'hide') return 404;
  if (verdict === 'deny') return 403;
  rename(project);
  return 200;
}
```

```ts wrong | Refuses only on an explicit deny, so missing facts fall through
function handle(req: Req): 200 | 401 | 403 | 404 | 503 {
  if (!req.principal) return 401;
  if (!req.principal.scopes.includes('projects:write')) return 403;
  const project = repo.findInMemberWorkspace(req.projectId, req.principal.userId);
  if (!project) return 404;
  const verdict = decide(req.principal.userId, project);
  if (verdict === 'hide') return 404;
  if (verdict === 'deny') return 403;
  rename(project);
  return 200;
}
```

```ts wrong | Loads before checking what the client may do at all
function handle(req: Req): 200 | 401 | 403 | 404 | 503 {
  if (!req.principal) return 401;
  const project = repo.findInMemberWorkspace(req.projectId, req.principal.userId);
  if (!project) return 404;
  if (!req.principal.scopes.includes('projects:write')) return 403;
  const verdict = decide(req.principal.userId, project);
  if (verdict !== 'allow') return verdict === 'unavailable' ? 503 : verdict === 'hide' ? 404 : 403;
  rename(project);
  return 200;
}
```

hint: Write one early return for each refusal, in the order of the list.
hint: Fail closed: everything that is not `'allow'` must leave the function before `rename`.
why: The cheap checks protect the database from callers who have no business there, and the decisive check waits until the row says which tenant it belongs to.

## code | disable | Catch the comment that switches the guard off
see: guards

A lint rule, `no-restricted-imports`, keeps request code away from unscoped data. Write the CI check `bypasses(source)`: it returns `true` when a comment in the file can switch that rule off.

- `eslint-disable`, `eslint-disable-line` and `eslint-disable-next-line` that name the rule, or that name **no rule at all**.
- A configuration comment, `/* eslint … */`, that mentions the rule.

Rule names are separated by commas. Text after ` -- ` is a description, not a rule name. ESLint reads `eslint-disable-line` and `eslint-disable-next-line` in both comment styles; the other two work only in `/* */`.

```ts starter
function bypasses(source: string): boolean {
  return source.includes('eslint-disable-next-line no-restricted-imports');
}
```

```ts tests
const R = 'no-restricted-imports';
test('the rule named after a disable', () => {
  assert.ok(bypasses(`// eslint-disable-next-line ${R}\nimport x from '../db/unscoped/projects';`), 'next-line');
  assert.ok(bypasses(`import pg from 'pg'; // eslint-disable-line no-console, ${R}`), 'second in a list');
  assert.ok(bypasses(`/* eslint-disable ${R} */`), 'whole file');
});
test('a disable that names nothing switches off everything', () => {
  assert.ok(bypasses('/* eslint-disable */'), 'bare block disable');
  assert.ok(bypasses(`// eslint-disable-next-line\nimport pg from 'pg';`), 'bare next-line');
  assert.ok(bypasses('/* eslint-disable -- legacy code */'), 'a description is not a rule name');
});
test('a configuration comment needs no "disable"', () => {
  assert.ok(bypasses(`/* eslint ${R}: "off" */`));
  assert.ok(bypasses(`/* eslint\n   ${R}: 0 */`), 'over two lines');
});
test('other rules and ordinary code pass', () => {
  assert.ok(!bypasses('// eslint-disable-next-line no-console\nconsole.log(1);'), 'another rule');
  assert.ok(!bypasses(`/* eslint-disable no-console -- not ${R} */`), 'the rule appears only in the description');
  assert.ok(!bypasses('/* eslint-enable */\n// eslint is configured in eslint.config.js\nconst a = 1;'));
});
```

```ts solution
function bypasses(source: string): boolean {
  const comments = /\/\*\s*(eslint(?:-disable(?:-next-line|-line)?)?)(?![\w-])([\s\S]*?)\*\/|\/\/[ \t]*(eslint-disable(?:-next-line|-line))(?![\w-])(.*)/g;
  for (const m of source.matchAll(comments)) {
    const directive = m[1] ?? m[3];
    const body = (m[2] ?? m[4]).split(/\s-{2,}\s/)[0].trim();
    if (body.includes('no-restricted-imports')) return true;
    if (directive !== 'eslint' && body === '') return true;
  }
  return false;
}
```

```ts wrong | Looks only for the rule's name, so a bare disable walks past
function bypasses(source: string): boolean {
  return /(\/\/|\/\*)\s*eslint[^\n*]*?\s+(?:(?!--)[^\n*])*no-restricted-imports|\/\*\s*eslint\s+no-restricted-imports/.test(source);
}
```

```ts wrong | Watches the disable comments and forgets configuration comments
function bypasses(source: string): boolean {
  for (const m of source.matchAll(/\/\*\s*(eslint-disable(?:-next-line|-line)?)(?![\w-])([\s\S]*?)\*\/|\/\/[ \t]*(eslint-disable(?:-next-line|-line))(?![\w-])(.*)/g)) {
    const body = (m[2] ?? m[4]).split(/\s-{2,}\s/)[0].trim();
    if (body === '' || body.includes('no-restricted-imports')) return true;
  }
  return false;
}
```

hint: A regular expression with two branches, one for `/* … */` and one for `//`, can capture the directive and the rest of the comment.
hint: Cut the rest at ` -- ` before you look at it. For a disable, an empty remainder is the worst case of all.
why: A guard that can be turned off by a comment nobody reviews is a suggestion. Running the linter with inline configuration ignored is stronger still, and then this check only has to explain the failure.
