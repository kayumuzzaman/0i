---
title: Turn requirements into the smallest design
minutes: 35
goal: Code the chapter's questions so that each product gets only the parts it needs, close the cross-tenant hole that a cache opens, and name the layer of each choice.
---
Daniel will not name a stack before he has heard the requirements. Make that rule executable, then check one row of the matrix where the risk hides in a few lines of code.

## code | design | Add only what a requirement asks for
see: map

Write `blocks(req)`. It returns the building blocks that this product needs, in any order:

- `'session'`: a browser signs in (a server-side session in a cookie);
- `'oidc-client'`: somebody else verifies the authenticators (a company or your own identity provider);
- `'own-idp'`: you must run an identity provider, because a mobile app needs tokens or customers bring their own identity providers;
- `'pkce-app'`: there is a mobile app;
- `'federation'`: customers bring their identity providers. Add `'scim'` when leavers must lose access the same day;
- `'oauth-grants'`: you call another provider on behalf of your users;
- `'tuples'`: single objects are shared with single people;
- `'step-up'`: some actions need fresh proof;
- `'deny-list'`: tokens of your own must die before they expire (there is a mobile app, and access must end faster than a token lifetime).

Every product needs `'authz-check'`. When the company's identity provider verifies people, `'oidc-client'` is needed, and no `'own-idp'`.

```ts setup
interface Requirements {
  clients: ('browser' | 'mobile')[];
  identity: 'local' | 'company-idp' | 'customer-idps';
  sameDayLeavers: boolean;
  callsProviders: boolean;
  sharesObjects: boolean;
  sensitiveActions: boolean;
  endWithinSeconds: number | 'expiry';
  tokenLifetime: number;
}
```

```ts starter
function blocks(req: Requirements): string[] {
  // Copy what worked for the big product.
  return ['session', 'own-idp', 'pkce-app', 'federation', 'scim', 'oauth-grants', 'tuples', 'step-up', 'deny-list', 'authz-check'];
}
```

```ts tests
const tool: Requirements = { clients: ['browser'], identity: 'company-idp', sameDayLeavers: true, callsProviders: false,
  sharesObjects: false, sensitiveActions: true, endWithinSeconds: 0, tokenLifetime: 300 };
const worksphere: Requirements = { clients: ['browser', 'mobile'], identity: 'customer-idps', sameDayLeavers: true, callsProviders: true,
  sharesObjects: true, sensitiveActions: true, endWithinSeconds: 60, tokenLifetime: 300 };
const first: Requirements = { clients: ['browser'], identity: 'local', sameDayLeavers: false, callsProviders: false,
  sharesObjects: false, sensitiveActions: false, endWithinSeconds: 0, tokenLifetime: 300 };
const got = (r: Requirements) => [...blocks(r)].sort();
const want = (...b: string[]) => b.sort();
test('the first release needs almost nothing', () => {
  assert.deepEqual(got(first), want('session', 'authz-check'));
});
test('the internal tool for 300 employees', () => {
  assert.deepEqual(got(tool), want('session', 'oidc-client', 'step-up', 'authz-check'));
});
test('WorkSphere after Stage 11', () => {
  assert.deepEqual(got(worksphere), want('session', 'oidc-client', 'own-idp', 'pkce-app', 'federation', 'scim', 'oauth-grants', 'tuples', 'step-up', 'deny-list', 'authz-check'));
});
test('a phone changes the design', () => {
  assert.deepEqual(got({ ...first, clients: ['browser', 'mobile'], endWithinSeconds: 'expiry' }), want('session', 'oidc-client', 'own-idp', 'pkce-app', 'authz-check'));
});
test('a deny list only when expiry is too slow', () => {
  assert.ok(!blocks({ ...worksphere, endWithinSeconds: 300 }).includes('deny-list'), 'the token lifetime already meets the requirement');
  assert.ok(!blocks({ ...first, endWithinSeconds: 0 }).includes('deny-list'), 'a session ends on the next request without one');
});
```

```ts solution
function blocks(req: Requirements): string[] {
  const out = ['authz-check'];
  const mobile = req.clients.includes('mobile');
  const ownIdp = mobile || req.identity === 'customer-idps';
  if (req.clients.includes('browser')) out.push('session');
  if (ownIdp) out.push('own-idp');
  if (ownIdp || req.identity === 'company-idp') out.push('oidc-client');
  if (mobile) out.push('pkce-app');
  if (req.identity === 'customer-idps') {
    out.push('federation');
    if (req.sameDayLeavers) out.push('scim');
  }
  if (req.callsProviders) out.push('oauth-grants');
  if (req.sharesObjects) out.push('tuples');
  if (req.sensitiveActions) out.push('step-up');
  if (mobile && req.endWithinSeconds !== 'expiry' && req.endWithinSeconds < req.tokenLifetime) out.push('deny-list');
  return out;
}
```

```ts wrong | Adds a deny list whenever access must end quickly, tokens or not
function blocks(req: Requirements): string[] {
  const out = ['authz-check'];
  const mobile = req.clients.includes('mobile');
  const ownIdp = mobile || req.identity === 'customer-idps';
  if (req.clients.includes('browser')) out.push('session');
  if (ownIdp) out.push('own-idp');
  if (ownIdp || req.identity === 'company-idp') out.push('oidc-client');
  if (mobile) out.push('pkce-app');
  if (req.identity === 'customer-idps') { out.push('federation'); if (req.sameDayLeavers) out.push('scim'); }
  if (req.callsProviders) out.push('oauth-grants');
  if (req.sharesObjects) out.push('tuples');
  if (req.sensitiveActions) out.push('step-up');
  if (req.endWithinSeconds !== 'expiry' && req.endWithinSeconds < req.tokenLifetime) out.push('deny-list');
  return out;
}
```

hint: Start with `['authz-check']` and push a block only inside an `if`.
hint: "Same day" matters to SCIM only when the identities live at a customer.
why: The internal tool gets four blocks where WorkSphere has eleven. Each missing one is a component that nobody has to operate, rotate or debug at night.

## code | cache | Close the cross-tenant cache
see: m-tenant

The route takes the tenant from the signed-in context, and the database query is scoped. Then somebody added a cache. Fix `getProject(ctx, id)`: it must never return another tenant's project, must answer `null` for one, and must still ask the database only once for repeated reads by the same tenant.

```ts setup
interface Context { workspace: string }
interface Project { id: string; workspace: string; name: string }
class Db {
  queries = 0;
  private rows: Project[] = [{ id: 'p_12', workspace: 'w_acme', name: 'Q3 roadmap' }, { id: 'p_19', workspace: 'w_studio', name: 'Client brief' }];
  find(workspace: string, id: string): Project | null {
    this.queries += 1;
    return this.rows.find((r) => r.workspace === workspace && r.id === id) ?? null;
  }
}
```

```ts starter
class Projects {
  private cache = new Map<string, Project>();
  constructor(private db: Db) {}

  getProject(ctx: Context, id: string): Project | null {
    const hit = this.cache.get(id);
    if (hit) return hit;
    const row = this.db.find(ctx.workspace, id);
    if (row) this.cache.set(id, row);
    return row;
  }
}
```

```ts tests
const acme: Context = { workspace: 'w_acme' };
const studio: Context = { workspace: 'w_studio' };
test('a tenant reads its own project', () => {
  assert.equal(new Projects(new Db()).getProject(acme, 'p_12')?.name, 'Q3 roadmap');
});
test('a warm cache does not serve another tenant', () => {
  const projects = new Projects(new Db());
  projects.getProject(acme, 'p_12');
  assert.equal(projects.getProject(studio, 'p_12'), null, 'Studio North received Acme\'s roadmap');
});
test('repeated reads cost one query', () => {
  const db = new Db();
  const projects = new Projects(db);
  projects.getProject(acme, 'p_12');
  projects.getProject(acme, 'p_12');
  assert.equal(db.queries, 1);
});
test('the order of the tenants does not matter', () => {
  const projects = new Projects(new Db());
  assert.equal(projects.getProject(studio, 'p_12'), null);
  assert.equal(projects.getProject(acme, 'p_12')?.name, 'Q3 roadmap', 'one tenant\'s miss must not hide the project from its owner');
});
```

```ts solution
class Projects {
  private cache = new Map<string, Project>();
  constructor(private db: Db) {}

  getProject(ctx: Context, id: string): Project | null {
    const key = JSON.stringify([ctx.workspace, id]);
    const hit = this.cache.get(key);
    if (hit) return hit;
    const row = this.db.find(ctx.workspace, id);
    if (row) this.cache.set(key, row);
    return row;
  }
}
```

```ts wrong | Removes the cache instead of fixing its key
class Projects {
  constructor(private db: Db) {}
  getProject(ctx: Context, id: string): Project | null {
    return this.db.find(ctx.workspace, id);
  }
}
```

hint: A cache is a second copy of tenant data with its own lookup path. What does the lookup have to include?
why: The query was scoped and the test for the database path passed. The cache was a new path to the same data, and the chapter lists a cache keyed without the tenant among the principal risks.

## sort | layers | Name the layer before you compare
see: requirements-first

Put each choice in its layer. Two things from different layers never compete: you can use both.

item: JWT || Token format || It says how claims are written and protected, not where state lives
item: Opaque value || Token format || A format too: the meaning stays at the issuer
item: OAuth 2.0 || Protocol between parties || It lets a client act on a resource with limited permission
item: SAML 2.0 || Protocol between parties || It carries a sign-in from a customer's identity provider to another system
item: RBAC || Authorization model || It says what decides access
item: Relationship tuples || Authorization model || Also a way to decide, from who is related to which object
item: Server-side session || Where state or rules live || The record is in your store and ends when you delete it
item: A central policy engine || Where state or rules live || A deployment choice that can evaluate RBAC or another model

why: "JWT or sessions?" compares a format with a place to keep state. Questions that mix layers have no good answer.
