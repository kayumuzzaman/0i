---
title: Make four design answers executable
minutes: 45
goal: Triage an ambiguous reuse alert, enforce SSO per workspace, authorize a partner's call, and choose revocation settings that survive a broken channel.
---
In a design interview you can say "triage per family" or "SSO is a workspace policy" and move on. Here you write each of those sentences as code and find the cases that the sentence left out.

## code | triage | Separate the retry bug from the theft
see: refresh-theft

Each family raised a reuse alert. Its event holds the two uses of the same refresh token, with the DPoP key thumbprint and the source network of each. Write `verdict(event)`:

- `'bug'` only when both uses have the same key and the same network, and both fields are recorded;
- `'theft'` in every other case. Missing evidence is not evidence of a bug.

Then write `order(families)`: the ids of the families with the verdict `'theft'`, admins first, otherwise in the order given.

```ts setup
interface Use { jkt?: string; network?: string }
interface Family { id: string; admin: boolean; first: Use; second: Use }
```

```ts starter
function verdict(event: Family): 'bug' | 'theft' {
  return 'bug'; // it was the 07:00 release
}
function order(families: Family[]): string[] {
  return [];
}
```

```ts tests
const u = (jkt?: string, network?: string): Use => ({ jkt, network });
const f = (id: string, first: Use, second: Use, admin = false): Family => ({ id, admin, first, second });
test('same key and same network is the retry bug', () => {
  assert.equal(verdict(f('a', u('k1', 'mobile-bd'), u('k1', 'mobile-bd'))), 'bug');
});
test('another key or another network is suspected theft', () => {
  assert.equal(verdict(f('a', u('k1', 'mobile-bd'), u('k2', 'mobile-bd'))), 'theft', 'a different key');
  assert.equal(verdict(f('a', u('k1', 'mobile-bd'), u('k1', 'hosting-xx'))), 'theft', 'a different network');
});
test('nothing recorded proves nothing', () => {
  assert.equal(verdict(f('a', u(undefined, 'mobile-bd'), u(undefined, 'mobile-bd'))), 'theft', 'no key on either use');
  assert.equal(verdict(f('a', u('k1'), u('k1'))), 'theft', 'no network on either use');
});
test('the families to escalate, admins first', () => {
  const same = u('k1', 'n1');
  const families = [f('F1', same, same, true), f('F2', same, u('k2', 'n1')), f('F3', same, same), f('F4', same, u('k1', 'n2'), true), f('F5', same, u('k9', 'n9'))];
  assert.deepEqual(order(families), ['F4', 'F2', 'F5']);
});
```

```ts solution
function verdict(event: Family): 'bug' | 'theft' {
  const { first, second } = event;
  const sameKey = first.jkt !== undefined && first.jkt === second.jkt;
  const sameNetwork = first.network !== undefined && first.network === second.network;
  return sameKey && sameNetwork ? 'bug' : 'theft';
}
function order(families: Family[]): string[] {
  return families
    .filter((f) => verdict(f) === 'theft')
    .sort((a, b) => Number(b.admin) - Number(a.admin))
    .map((f) => f.id);
}
```

```ts wrong | Treats two missing values as two equal values
function verdict(event: Family): 'bug' | 'theft' {
  return event.first.jkt === event.second.jkt && event.first.network === event.second.network ? 'bug' : 'theft';
}
function order(families: Family[]): string[] {
  return families.filter((f) => verdict(f) === 'theft').sort((a, b) => Number(b.admin) - Number(a.admin)).map((f) => f.id);
}
```

hint: `undefined === undefined` is `true`. Check that the value exists before you compare.
why: Reuse detection had already contained every family, so the question left was which accounts to treat as compromised. This rule still cannot see an attacker who runs code on the phone itself: same key, same network. Know what your evidence cannot show.

## code | sso | Make SSO a rule of the workspace
see: sso

Dana's colleague has one account and two workspaces. Write `canEnter(session, workspace)`. A person needs a membership. When the workspace has `requiresIdp`, the session must have signed in **through that identity provider**. A workspace without it accepts a member who signed in with a WorkSphere password or passkey (no `idp`), but not a session that came through another company's identity provider: Globex's IdP vouches only for Globex's workspace, so a Globex sign-in alone must not open Studio North, as the Enterprise SSO chapter sets out.

Then write `deprovision(account, sessions, workspace)` for Globex removing a leaver: delete that workspace's membership and return the sessions that survive, which are all except those that signed in through that workspace's identity provider.

```ts setup
interface Workspace { id: string; requiresIdp?: string }
interface Account { id: string; memberships: Set<string> }
interface Session { id: string; account: Account; idp?: string } // idp is missing for a password or passkey sign-in
```

```ts starter
function canEnter(session: Session, workspace: Workspace): boolean {
  return session.account.memberships.has(workspace.id);
}
function deprovision(account: Account, sessions: Session[], workspace: Workspace): Session[] {
  account.memberships.clear();
  return [];
}
```

```ts tests
const globex: Workspace = { id: 'w_globex', requiresIdp: 'idp-globex' };
const studio: Workspace = { id: 'w_studio' };
const make = () => {
  const account: Account = { id: 'u_77', memberships: new Set(['w_globex', 'w_studio']) };
  const local: Session = { id: 's-local', account };
  const sso: Session = { id: 's-sso', account, idp: 'idp-globex' };
  const other: Session = { id: 's-other', account, idp: 'idp-somebody-else' };
  return { account, local, sso, other };
};
test('Globex requires its own sign-in, Studio North does not', () => {
  const w = make();
  assert.equal(canEnter(w.sso, globex), true);
  assert.equal(canEnter(w.local, globex), false, 'a password session in the SSO workspace');
  assert.equal(canEnter(w.other, globex), false, 'a sign-in through a different provider');
  assert.equal(canEnter(w.local, studio), true, 'Studio North must not lose access');
});
test("another company's sign-in does not open Studio North", () => {
  const w = make();
  assert.equal(canEnter(w.sso, studio), false, 'a Globex SSO session alone must not reach Studio North');
  assert.equal(canEnter(w.other, studio), false, 'nor a sign-in through any other provider');
});
test('signing in with SSO gives no membership', () => {
  const w = make();
  w.account.memberships.delete('w_globex');
  assert.equal(canEnter(w.sso, globex), false);
});
test('a Globex leaver keeps Studio North', () => {
  const w = make();
  const left = deprovision(w.account, [w.local, w.sso], globex);
  assert.deepEqual(left.map((s) => s.id), ['s-local']);
  assert.deepEqual([...w.account.memberships], ['w_studio']);
  assert.equal(canEnter(w.local, studio), true);
  assert.equal(canEnter(w.local, globex), false);
});
test('removal from a workspace without SSO ends no session', () => {
  const w = make();
  assert.equal(deprovision(w.account, [w.local, w.sso], studio).length, 2);
});
```

```ts solution
function canEnter(session: Session, workspace: Workspace): boolean {
  if (!session.account.memberships.has(workspace.id)) return false;
  if (workspace.requiresIdp === undefined) return session.idp === undefined; // another company's IdP never counts here
  return session.idp === workspace.requiresIdp;
}
function deprovision(account: Account, sessions: Session[], workspace: Workspace): Session[] {
  account.memberships.delete(workspace.id);
  return sessions.filter((s) => workspace.requiresIdp === undefined || s.idp !== workspace.requiresIdp);
}
```

```ts wrong | Accepts any SSO session where SSO is required
function canEnter(session: Session, workspace: Workspace): boolean {
  if (!session.account.memberships.has(workspace.id)) return false;
  if (workspace.requiresIdp === undefined) return session.idp === undefined;
  return session.idp !== undefined;
}
function deprovision(account: Account, sessions: Session[], workspace: Workspace): Session[] {
  account.memberships.delete(workspace.id);
  return sessions.filter((s) => workspace.requiresIdp === undefined || s.idp !== workspace.requiresIdp);
}
```

```ts wrong | Signs the person out of everything
function canEnter(session: Session, workspace: Workspace): boolean {
  if (!session.account.memberships.has(workspace.id)) return false;
  if (workspace.requiresIdp === undefined) return session.idp === undefined; // another company's IdP never counts here
  return session.idp === workspace.requiresIdp;
}
function deprovision(account: Account, sessions: Session[], workspace: Workspace): Session[] {
  account.memberships.delete(workspace.id);
  return [];
}
```

```ts wrong | Lets a Globex sign-in open Studio North, a workspace without SSO required
function canEnter(session: Session, workspace: Workspace): boolean {
  if (!session.account.memberships.has(workspace.id)) return false;
  return workspace.requiresIdp === undefined || session.idp === workspace.requiresIdp;
}
function deprovision(account: Account, sessions: Session[], workspace: Workspace): Session[] {
  account.memberships.delete(workspace.id);
  return sessions.filter((s) => workspace.requiresIdp === undefined || s.idp !== workspace.requiresIdp);
}
```

hint: Both functions need `workspace.requiresIdp`, and both have to treat "not set" as its own case. "Not set" does not mean "any sign-in": a session that came only through another company's identity provider proves nothing to this workspace.
why: Because the rule belongs to the workspace and is checked at access time, one person can satisfy two companies' rules, and neither company controls the other's access. The looser rule, where a workspace without SSO accepts any session, turns every customer's identity provider into a key to every other workspace that shares a member: a compromised Globex IdP could sign in as this person and open Studio North.

## code | partner | Answer a partner's API call
see: partners

A time-tracking partner calls the API for a user. Write `mayCall(token, request, world)`. All of these must hold:

- the workspace of the **resource** has the partner on its admin allowlist;
- the token was issued for that same workspace, and a grant for this user, workspace and client still exists;
- the token carries the scope that the action needs;
- the user may do this themselves (`world.userMay`).

```ts setup
interface Token { sub: string; clientId: string; workspace: string; scopes: string[] }
interface Request { resourceWorkspace: string; action: 'tasks:read' | 'comments:write'; resource: string }
interface World {
  allowlist: Record<string, string[]>; // workspace -> allowed client ids
  grants: Set<string>; // `${sub}|${workspace}|${clientId}`
  userMay(sub: string, action: Request['action'], resource: string): boolean;
}
```

```ts starter
function mayCall(token: Token, request: Request, world: World): boolean {
  return token.scopes.includes(request.action);
}
```

```ts tests
const world = (): World => ({
  allowlist: { w_acme: ['timer'], w_studio: ['timer'] },
  grants: new Set(['u_42|w_acme|timer']),
  userMay: (sub, _action, resource) => sub === 'u_42' && resource !== 'p_12',
});
const token: Token = { sub: 'u_42', clientId: 'timer', workspace: 'w_acme', scopes: ['tasks:read'] };
const req: Request = { resourceWorkspace: 'w_acme', action: 'tasks:read', resource: 'p_15' };
test('the ordinary call works', () => {
  assert.equal(mayCall(token, req, world()), true);
});
test('one action of the admin cuts the partner off', () => {
  const w = world();
  w.allowlist.w_acme = [];
  assert.equal(mayCall(token, req, w), false, 'the token has not expired, and the block must still count');
});
test('a revoked grant counts at once', () => {
  const w = world();
  w.grants.clear();
  assert.equal(mayCall(token, req, w), false);
});
test('a grant for one workspace does not reach another', () => {
  const w = world();
  w.grants.add('u_42|w_studio|timer');
  assert.equal(mayCall(token, { ...req, resourceWorkspace: 'w_studio', resource: 'p_19' }, w), false, 'this token was issued for Acme');
});
test('a scope never adds to what the user may do', () => {
  assert.equal(mayCall(token, { ...req, resource: 'p_12' }, world()), false, 'Priya\'s private project');
  assert.equal(mayCall(token, { ...req, action: 'comments:write' }, world()), false, 'the scope was not granted');
});
```

```ts solution
function mayCall(token: Token, request: Request, world: World): boolean {
  const ws = request.resourceWorkspace;
  return (
    token.workspace === ws &&
    (world.allowlist[ws] ?? []).includes(token.clientId) &&
    world.grants.has(`${token.sub}|${ws}|${token.clientId}`) &&
    token.scopes.includes(request.action) &&
    world.userMay(token.sub, request.action, request.resource)
  );
}
```

```ts wrong | Lets the scope stand in for the user's own permission
function mayCall(token: Token, request: Request, world: World): boolean {
  const ws = request.resourceWorkspace;
  return token.workspace === ws && (world.allowlist[ws] ?? []).includes(token.clientId)
    && world.grants.has(`${token.sub}|${ws}|${token.clientId}`) && token.scopes.includes(request.action);
}
```

```ts wrong | Looks up the grant of the resource's workspace and ignores the token's
function mayCall(token: Token, request: Request, world: World): boolean {
  const ws = request.resourceWorkspace;
  return (world.allowlist[ws] ?? []).includes(token.clientId) && world.grants.has(`${token.sub}|${ws}|${token.clientId}`)
    && token.scopes.includes(request.action) && world.userMay(token.sub, request.action, request.resource);
}
```

hint: Take the workspace from the resource and require the token to agree with it.
why: The partner asks, the user's membership decides, and the admin can end it. A blocked app that works until its token expires would not be the "one action" that Acme asked for.

## text | budget | Meet the deadlines with the channel broken
see: revocation

A customer requires: after a disablement, every write fails within 30 seconds and every read within 2 minutes, **even when the revoked list stops arriving**, and the list being away must not stop reads. The API accepts a token for 30 seconds past its expiry. A push takes up to 15 seconds. The token endpoint can take at most 4 times the refresh traffic that 5-minute tokens cause.

Choose the four settings. `staleAfter` is the age of the list copy, in seconds, after which writes fail closed.

```ts setup
interface Settings { tokenSeconds: number; listCacheSeconds: number; staleAfter: number; staleBlocksReads: boolean }
function consequences(s: Settings) {
  const listStops = 15 + s.listCacheSeconds; // push, then the next reload
  const expiry = s.tokenSeconds + 30;
  return {
    writeListUp: Math.min(listStops, expiry),
    writeListDown: Math.min(s.staleAfter, expiry), // the last good copy was loaded just before the disablement
    readWorst: expiry, // the list may be away
    refreshLoad: 300 / s.tokenSeconds,
  };
}
```

```json starter
{ "tokenSeconds": 300, "listCacheSeconds": 60, "staleAfter": 330, "staleBlocksReads": false }
```

```ts tests
const s: Settings = JSON.parse(answer);
const c = consequences(s);
test('writes stop within 30 seconds while the list arrives', () => {
  assert.ok(c.writeListUp <= 30, `they stop after ${c.writeListUp} seconds`);
});
test('writes stop within 30 seconds when it does not', () => {
  assert.ok(c.writeListDown <= 30, `a copy can be trusted for too long: writes go on for ${c.writeListDown} seconds`);
});
test('reads stop within 2 minutes', () => {
  assert.ok(c.readWorst <= 120, `lifetime plus tolerance is ${c.readWorst} seconds`);
});
test('the token endpoint survives', () => {
  assert.ok(c.refreshLoad <= 4, `${c.refreshLoad.toFixed(1)} times the traffic`);
});
test('the list can be reloaded before it goes stale, and reads do not depend on it', () => {
  assert.ok(s.staleAfter > s.listCacheSeconds, 'a copy that is stale before the next reload blocks writes all the time');
  assert.equal(s.staleBlocksReads, false);
});
```

```json solution
{ "tokenSeconds": 90, "listCacheSeconds": 15, "staleAfter": 30, "staleBlocksReads": false }
```

```json wrong | Two-minute tokens, which forgets the clock tolerance
{ "tokenSeconds": 120, "listCacheSeconds": 15, "staleAfter": 30, "staleBlocksReads": false }
```

```json wrong | Very short tokens for everything, and a token endpoint that falls over
{ "tokenSeconds": 30, "listCacheSeconds": 15, "staleAfter": 30, "staleBlocksReads": false }
```

hint: Start from the reads: nothing but the lifetime stops them when the list is away.
hint: For the writes, the cache period is added to the push delay.
why: Each deadline has its own mechanism, and each mechanism has a failure. A promise that holds only while the revoked list arrives is a promise about good days.
