---
title: Let the right people in, and all the way out
minutes: 50
goal: Decide which account a federated identity belongs to, send and handle the SCIM message that ends somebody's access, and state how long that takes in minutes you can defend.
---
The broker says "NameID `acme-1c2d`, email `priya@acme.example`", and the signature is good. That is where this chapter starts: whose account is it, and what happens on the day Acme lets that person go?

You will write the linking rules first and let Eve try them. Then you write one SCIM request and the handler that receives it.

## code | link | Find the account behind an identity
see: linking

Finish the two functions. The store gives you what you need:

- `store.linked(connId, subject)` and `store.addLink(connId, subject, userId)`
- `store.byEmail(email)`, which ignores upper and lower case, and `store.create(email, workspace)`, which makes a user with the role `member` and returns it. Both work with a `User`, and you may set `user.email`.
- `store.elsewhere(userId, workspace)`, which is true when the account also belongs to another workspace

`signIn(store, conn, who)` follows these steps in order:

1. The domain of `who.email` must be one of `conn.domains`, compared whole and in lower case. Otherwise return `{ kind: 'refused' }`.
2. If this connection and subject are linked, return `{ kind: 'in', user: id }`. Set the user's email to the asserted one first, but only when the account belongs to no other workspace. Password-reset links go to that address, so Acme must not be able to move it for an account that Studio North uses too.
3. If a local account has this address, return `{ kind: 'confirm', user: id }` and write nothing.
4. Otherwise create a user in `conn.workspace`, link it, and return `{ kind: 'in', user: id }`.

`confirm(store, conn, who, proof)` runs after step 3, when the person has signed in to an existing account in the same browser. `proof` says which account that was, and which factors were checked. Write the link and return `in` only when it is the account that `signIn` asks about and both factors are true. Otherwise return `refused`.

```ts setup
interface Connection { id: string; workspace: string; domains: string[] }
interface Identity { subject: string; email: string }
interface User { id: string; email: string }
interface Proof { user: string; password: boolean; totp: boolean }
type Result = { kind: 'in' | 'confirm'; user: string } | { kind: 'refused' };
class Store {
  users: User[] = [{ id: 'u_42', email: 'dana@studio-north.example' }, { id: 'u_7', email: 'priya@acme.example' }];
  links = new Map<string, string>();
  members: string[] = [];
  lookups = 0; // how often somebody searched by email
  invited = new Map([['u_42', 'w_studio_north']]); // who was a member somewhere before
  elsewhere(user: string, workspace: string) { return (this.invited.get(user) ?? workspace) !== workspace; }
  linked(conn: string, subject: string) { const id = this.links.get(JSON.stringify([conn, subject])); return this.users.find((u) => u.id === id); }
  addLink(conn: string, subject: string, user: string) { this.links.set(JSON.stringify([conn, subject]), user); }
  byEmail(email: string) { this.lookups += 1; return this.users.find((u) => u.email.toLowerCase() === email.toLowerCase()); }
  create(email: string, workspace: string) { const user = { id: `u_${299 + this.users.length}`, email }; this.users.push(user); this.members.push(`${user.id} member of ${workspace}`); return user; }
}
```

```ts starter
function signIn(store: Store, conn: Connection, who: Identity): Result {
  // "The assertion has an email. We look the user up by email and we are done."
  const user = store.byEmail(who.email) ?? store.create(who.email, conn.workspace);
  store.addLink(conn.id, who.subject, user.id);
  return { kind: 'in', user: user.id };
}

function confirm(store: Store, conn: Connection, who: Identity, proof: Proof): Result {
  return { kind: 'refused' };
}
```

```ts tests
const acme: Connection = { id: 'acme-saml', workspace: 'w_acme', domains: ['acme.example'] };
const mallory: Connection = { id: 'mallory-oidc', workspace: 'w_mallory', domains: ['mallory.example'] };
const priya: Identity = { subject: 'acme-1c2d', email: 'priya@acme.example' };
const both = { password: true, totp: true };
test('Eve\'s own identity provider names Dana, and nothing happens', () => {
  for (const email of ['dana@studio-north.example', 'DANA@studio-north.example', 'priya@acme.example', 'x@notmallory.example', 'x@mallory.example.evil.example']) {
    const store = new Store();
    assert.deepEqual(signIn(store, mallory, { subject: 'e1', email }), { kind: 'refused' }, `Mallory Ltd asserts ${email}`);
    assert.equal(store.links.size + store.members.length + store.lookups, 0, 'refuse before you search, create or link anything');
  }
});
test('a new Acme employee gets an account, and the same one tomorrow', () => {
  const store = new Store();
  const first = signIn(store, acme, { subject: 'acme-5e10c2', email: 'Sam.Rivera@ACME.example' });
  assert.deepEqual(first, { kind: 'in', user: 'u_301' });
  assert.deepEqual(store.members, ['u_301 member of w_acme']);
  assert.deepEqual(signIn(store, acme, { subject: 'acme-5e10c2', email: 'sam.rivera@acme.example' }), first);
});
test('Priya already has an account: ask, do not merge', () => {
  const store = new Store();
  assert.deepEqual(signIn(store, acme, priya), { kind: 'confirm', user: 'u_7' });
  assert.equal(store.links.size, 0, 'a matching address is a reason to ask; no link yet');
});
test('the link needs both factors of that very account', () => {
  const store = new Store();
  assert.deepEqual(confirm(store, acme, priya, { user: 'u_7', password: true, totp: false }), { kind: 'refused' }, 'without the second factor');
  assert.deepEqual(confirm(store, acme, priya, { user: 'u_42', ...both }), { kind: 'refused' }, 'somebody proved another account');
  assert.equal(store.links.size, 0, 'links written so far');
  assert.deepEqual(confirm(store, acme, priya, { user: 'u_7', ...both }), { kind: 'in', user: 'u_7' });
  assert.deepEqual(signIn(store, acme, priya), { kind: 'in', user: 'u_7' }, 'from now on Acme\'s login is enough');
});
test('confirm repeats the domain rule', () => {
  const store = new Store();
  assert.deepEqual(confirm(store, mallory, { subject: 'e1', email: 'dana@studio-north.example' }, { user: 'u_42', ...both }), { kind: 'refused' });
});
test('a renamed employee keeps her account, and the next owner of her address gets a new one', () => {
  const store = new Store();
  const jane = signIn(store, acme, { subject: 'acme-101', email: 'j.doe@acme.example' });
  assert.deepEqual(signIn(store, acme, { subject: 'acme-101', email: 'jane.doe@acme.example' }), jane, 'the same NameID after the rename');
  const hire = signIn(store, acme, { subject: 'acme-202', email: 'j.doe@acme.example' });
  assert.equal(hire.kind, 'in', 'nobody uses this address any more');
  assert.notEqual(hire.kind === 'in' && hire.user, jane.kind === 'in' && jane.user, 'the new hire landed in Jane\'s account');
});
test('Acme cannot move the address of an account that Studio North uses too', () => {
  const store = new Store();
  store.addLink(acme.id, 'acme-7f3a91', 'u_42'); // Dana linked this from her settings
  assert.deepEqual(signIn(store, acme, { subject: 'acme-7f3a91', email: 'mailbox-of-eve@acme.example' }), { kind: 'in', user: 'u_42' });
  assert.equal(store.users.find((u) => u.id === 'u_42')?.email, 'dana@studio-north.example', 'the next password-reset link for Dana would go to an address that Acme chose');
});
test('the second factor without the password is not enough', () => {
  const store = new Store();
  assert.deepEqual(confirm(store, acme, priya, { user: 'u_7', password: false, totp: true }), { kind: 'refused' });
  assert.equal(store.links.size, 0);
});
```

```ts solution
const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase();

function signIn(store: Store, conn: Connection, who: Identity): Result {
  if (!conn.domains.includes(domainOf(who.email))) return { kind: 'refused' };
  const known = store.linked(conn.id, who.subject);
  if (known) {
    if (!store.elsewhere(known.id, conn.workspace)) known.email = who.email;
    return { kind: 'in', user: known.id };
  }
  const local = store.byEmail(who.email);
  if (local) return { kind: 'confirm', user: local.id };
  const user = store.create(who.email, conn.workspace);
  store.addLink(conn.id, who.subject, user.id);
  return { kind: 'in', user: user.id };
}

function confirm(store: Store, conn: Connection, who: Identity, proof: Proof): Result {
  const asked = signIn(store, conn, who);
  if (asked.kind !== 'confirm' || asked.user !== proof.user || !proof.password || !proof.totp) return { kind: 'refused' };
  store.addLink(conn.id, who.subject, proof.user);
  return { kind: 'in', user: proof.user };
}
```

```ts wrong | Links to whichever account the browser proved
const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase();
function signIn(store: Store, conn: Connection, who: Identity): Result {
  if (!conn.domains.includes(domainOf(who.email))) return { kind: 'refused' };
  const known = store.linked(conn.id, who.subject);
  if (known) { if (!store.elsewhere(known.id, conn.workspace)) known.email = who.email; return { kind: 'in', user: known.id }; }
  const local = store.byEmail(who.email);
  if (local) return { kind: 'confirm', user: local.id };
  const user = store.create(who.email, conn.workspace);
  store.addLink(conn.id, who.subject, user.id);
  return { kind: 'in', user: user.id };
}
function confirm(store: Store, conn: Connection, who: Identity, proof: Proof): Result {
  if (!conn.domains.includes(domainOf(who.email)) || !proof.password || !proof.totp) return { kind: 'refused' };
  store.addLink(conn.id, who.subject, proof.user);
  return { kind: 'in', user: proof.user };
}
```

```ts wrong | Lets a customer's sign-in move the address of a shared account
const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase();
function signIn(store: Store, conn: Connection, who: Identity): Result {
  if (!conn.domains.includes(domainOf(who.email))) return { kind: 'refused' };
  const known = store.linked(conn.id, who.subject);
  if (known) { known.email = who.email; return { kind: 'in', user: known.id }; }
  const local = store.byEmail(who.email);
  if (local) return { kind: 'confirm', user: local.id };
  const user = store.create(who.email, conn.workspace);
  store.addLink(conn.id, who.subject, user.id);
  return { kind: 'in', user: user.id };
}
function confirm(store: Store, conn: Connection, who: Identity, proof: Proof): Result {
  const asked = signIn(store, conn, who);
  if (asked.kind !== 'confirm' || asked.user !== proof.user || !proof.password || !proof.totp) return { kind: 'refused' };
  store.addLink(conn.id, who.subject, proof.user);
  return { kind: 'in', user: proof.user };
}
```

```ts wrong | Searches by email before it looks at the link
const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase();
function signIn(store: Store, conn: Connection, who: Identity): Result {
  if (!conn.domains.includes(domainOf(who.email))) return { kind: 'refused' };
  const user = store.byEmail(who.email) ?? store.linked(conn.id, who.subject) ?? store.create(who.email, conn.workspace);
  if ([...store.links.values()].includes(user.id)) return { kind: 'in', user: user.id };
  if (user.id === 'u_7' || user.id === 'u_42') return { kind: 'confirm', user: user.id };
  store.addLink(conn.id, who.subject, user.id);
  return { kind: 'in', user: user.id };
}
function confirm(store: Store, conn: Connection, who: Identity, proof: Proof): Result {
  const asked = signIn(store, conn, who);
  if (asked.kind !== 'confirm' || asked.user !== proof.user || !proof.password || !proof.totp) return { kind: 'refused' };
  store.addLink(conn.id, who.subject, proof.user);
  return { kind: 'in', user: proof.user };
}
```

hint: Put the domain check on the first line. Everything after it may assume that this connection is allowed to talk about this address.
hint: `confirm` can call `signIn` to find out which account is being asked about. In that state `signIn` writes nothing.
why: Every protocol check passes when Eve's provider names Dana: the state, the nonce, the signature. The rule that saves Dana is not in any protocol. It is one line of WorkSphere's own configuration that says whom this connection may speak for.

## text | patch | Send the message that ends access
see: scim

Dana's contract with Acme ends. Play Acme's identity provider and write the SCIM request that deactivates her in WorkSphere. The draft below has a mistake in nearly every line.

- Her SCIM `id` at WorkSphere is `7d2a91f0-3c1e-4b8e-9a51-0c5f2e7b1a44`.
- Acme's token is `EXAMPLE-scim-w_acme-not-a-real-token`.
- Change one attribute and leave the rest of the user alone.

```ts setup
const DANA = '/scim/v2/Users/7d2a91f0-3c1e-4b8e-9a51-0c5f2e7b1a44';
function parse(text: string) {
  const [head, ...rest] = text.trim().split(/\r?\n[ \t]*\r?\n/);
  const [line, ...lines] = head.split(/\r?\n/);
  const [method, path] = line.trim().split(/\s+/);
  const headers = Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf(':')).trim().toLowerCase(), l.slice(l.indexOf(':') + 1).trim()]));
  let body: any = null;
  try { body = JSON.parse(rest.join('\n')); } catch { /* reported by a test */ }
  return { method, path, headers, body };
}
// What a SCIM server does with the operations: returns the user after the change.
function apply(body: any) {
  const user: Record<string, unknown> = { userName: 'dana@acme.example', active: true };
  for (const op of body?.Operations ?? []) {
    if (!/^(add|replace)$/i.test(op.op)) continue;
    if (op.path) user[op.path] = op.value;
    else Object.assign(user, op.value);
  }
  return user;
}
```

```http starter
PUT /scim/v2/Users/u_42 HTTP/1.1
Host: api.worksphere.example
Content-Type: application/json

{ "active": "false" }
```

```ts tests
const req = parse(answer);
test('it changes part of Dana\'s resource, found by the id that WorkSphere gave Acme', () => {
  assert.equal(req.path, DANA, 'Acme has never seen u_42: WorkSphere does not show its own user ids to a customer');
  assert.equal(req.method, 'PATCH', 'PUT replaces the whole user, so everything you leave out would be lost');
});
test('it is authenticated and says what it is', () => {
  assert.equal(req.headers.authorization, 'Bearer EXAMPLE-scim-w_acme-not-a-real-token', 'the Authorization header');
  assert.match(req.headers['content-type'], /^application\/scim\+json\b/i, 'the media type of SCIM');
});
test('the body is a PatchOp message', () => {
  assert.ok(req.body, 'the body is not valid JSON, or there is no empty line before it');
  assert.deepEqual(req.body.schemas, ['urn:ietf:params:scim:api:messages:2.0:PatchOp']);
  assert.ok(Array.isArray(req.body.Operations) && req.body.Operations.length > 0, 'the changes go into a list called Operations');
});
test('after it, Dana is inactive and nothing else changed', () => {
  assert.deepEqual(apply(req.body), { userName: 'dana@acme.example', active: false }, 'active is a Boolean; the text "false" is a non-empty string, which many programs read as true');
});
```

```http solution
PATCH /scim/v2/Users/7d2a91f0-3c1e-4b8e-9a51-0c5f2e7b1a44 HTTP/1.1
Host: api.worksphere.example
Authorization: Bearer EXAMPLE-scim-w_acme-not-a-real-token
Content-Type: application/scim+json

{ "schemas": ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
  "Operations": [{ "op": "replace", "path": "active", "value": false }] }
```

```http wrong | Sends the flag as text
PATCH /scim/v2/Users/7d2a91f0-3c1e-4b8e-9a51-0c5f2e7b1a44 HTTP/1.1
Host: api.worksphere.example
Authorization: Bearer EXAMPLE-scim-w_acme-not-a-real-token
Content-Type: application/scim+json

{ "schemas": ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
  "Operations": [{ "op": "replace", "path": "active", "value": "false" }] }
```

```http wrong | Uses the schema of a user instead of the schema of a patch
PATCH /scim/v2/Users/7d2a91f0-3c1e-4b8e-9a51-0c5f2e7b1a44 HTTP/1.1
Host: api.worksphere.example
Authorization: Bearer EXAMPLE-scim-w_acme-not-a-real-token
Content-Type: application/scim+json

{ "schemas": ["urn:ietf:params:scim:schemas:core:2.0:User"], "active": false }
```

hint: The body has two members: `schemas`, with the URN of a PatchOp message, and `Operations`, a list.
hint: One operation is enough. It has an `op`, a `path` and a `value`.
why: This small message is the whole reason that Acme pays for SCIM. Sign-in through Acme already fails for Dana, and nothing else in WorkSphere would have noticed for days.

## code | deactivate | Handle it, even when half the system is down
see: deprovisioning

Now be WorkSphere. `deactivate(db, idp, connId, scimId)` returns the HTTP status:

- `404` when this connection has no user with that `scimId`. Nothing changes.
- Suspend the membership in this connection's workspace (`active: false`).
- Set the user to `'disabled'` as well, but only if the connection manages the account: the user has no membership in any other workspace, and `linkedHow` is not `'confirmed_link'`. A confirmed link means that the person already had the account and connected it.
- Remove all of the user's web sessions.
- Revoke all refresh token families with `await idp.revokeFamilies(user)`. It throws when the identity provider cannot be reached. Then return `503`, so that Acme sends the request again. What the database can do must already be done.
- Otherwise return `200`. The same request a second time is also `200`.

```ts setup
class Db {
  users: Record<string, 'active' | 'disabled'> = { u_42: 'active', u_302: 'active', u_88: 'active', u_7: 'active' };
  connections: Record<string, string> = { 'acme-saml': 'w_acme', 'globex-oidc': 'w_globex' }; // connection to workspace
  scim = [
    { conn: 'acme-saml', id: '7d2a', user: 'u_42', linkedHow: 'confirmed_link' }, { conn: 'acme-saml', id: '2819', user: 'u_302', linkedHow: 'scim' },
    { conn: 'acme-saml', id: '51bb', user: 'u_7', linkedHow: 'confirmed_link' }, { conn: 'globex-oidc', id: 'c05e', user: 'u_88', linkedHow: 'jit' },
  ];
  memberships = [
    { user: 'u_42', workspace: 'w_acme', active: true }, { user: 'u_42', workspace: 'w_studio', active: true },
    { user: 'u_302', workspace: 'w_acme', active: true }, { user: 'u_88', workspace: 'w_globex', active: true }, { user: 'u_7', workspace: 'w_acme', active: true },
  ];
  sessions = [{ id: 's1', user: 'u_42' }, { id: 's2', user: 'u_42' }, { id: 's3', user: 'u_302' }, { id: 's4', user: 'u_88' }];
}
class Idp {
  down = false;
  families = [{ id: 'f1', user: 'u_42' }, { id: 'f2', user: 'u_302' }, { id: 'f3', user: 'u_88' }];
  async revokeFamilies(user: string): Promise<void> {
    if (this.down) throw new Error('connect timeout');
    this.families = this.families.filter((f) => f.user !== user);
  }
}
```

```ts starter
async function deactivate(db: Db, idp: Idp, connId: string, scimId: string): Promise<number> {
  const entry = db.scim.find((s) => s.id === scimId);
  if (!entry) return 404;
  db.users[entry.user] = 'disabled';
  return 200;
}
```

```ts tests
const world = () => ({ db: new Db(), idp: new Idp() });
const active = (db: Db, user: string) => db.memberships.filter((m) => m.user === user && m.active).map((m) => m.workspace);
test('Acme created Sam and he belongs nowhere else: the whole user goes', async () => {
  const { db, idp } = world();
  assert.equal(await deactivate(db, idp, 'acme-saml', '2819'), 200);
  assert.equal(db.users.u_302, 'disabled');
  assert.deepEqual(active(db, 'u_302'), [], 'active memberships');
  assert.deepEqual([db.sessions.map((s) => s.id), idp.families.map((f) => f.id)], [['s1', 's2', 's4'], ['f1', 'f3']], 'sessions and refresh families that are left');
});
test('Dana also belongs to Studio North, and Acme has no say there', async () => {
  const { db, idp } = world();
  assert.equal(await deactivate(db, idp, 'acme-saml', '7d2a'), 200);
  assert.equal(db.users.u_42, 'active', 'Acme cannot switch off her Studio North account');
  assert.deepEqual(active(db, 'u_42'), ['w_studio'], 'active memberships');
  assert.deepEqual(db.sessions.filter((s) => s.user === 'u_42'), [], 'web sessions: every one of them could open Acme until now');
  assert.deepEqual(idp.families.filter((f) => f.user === 'u_42'), [], 'refresh token families');
});
test('Priya made her own account and linked it to Acme later: she loses Acme, not her account', async () => {
  const { db, idp } = world();
  assert.equal(await deactivate(db, idp, 'acme-saml', '51bb'), 200);
  assert.deepEqual(active(db, 'u_7'), [], 'active memberships');
  assert.equal(db.users.u_7, 'active', 'Acme did not create this account, so Acme cannot switch it off');
});
test('the identity provider is down: Acme data is closed at once, and Acme is told to try again', async () => {
  const { db, idp } = world();
  idp.down = true;
  assert.equal(await deactivate(db, idp, 'acme-saml', '7d2a'), 503, 'a 200 here would mean that nobody ever retries');
  assert.deepEqual(active(db, 'u_42'), ['w_studio'], 'the membership must not wait for the identity provider');
  idp.down = false;
  assert.equal(await deactivate(db, idp, 'acme-saml', '7d2a'), 200, 'the retry');
  assert.deepEqual(idp.families.map((f) => f.id), ['f2', 'f3'], 'families after the retry');
});
test('the same message twice is not an error', async () => {
  const { db, idp } = world();
  await deactivate(db, idp, 'acme-saml', '2819');
  const before = JSON.stringify([db, idp]);
  assert.equal(await deactivate(db, idp, 'acme-saml', '2819'), 200);
  assert.equal(JSON.stringify([db, idp]), before, 'the second request changed something');
});
test('Globex cannot deactivate Acme\'s people', async () => {
  const { db, idp } = world();
  const before = JSON.stringify([db, idp]);
  assert.equal(await deactivate(db, idp, 'globex-oidc', '2819'), 404, 'the id belongs to another connection');
  assert.equal(JSON.stringify([db, idp]), before);
});
```

```ts solution
async function deactivate(db: Db, idp: Idp, connId: string, scimId: string): Promise<number> {
  const entry = db.scim.find((s) => s.conn === connId && s.id === scimId);
  if (!entry) return 404;
  const { user } = entry;
  const workspace = db.connections[connId];
  const mine = db.memberships.filter((m) => m.user === user);
  for (const m of mine) if (m.workspace === workspace) m.active = false;
  if (entry.linkedHow !== 'confirmed_link' && mine.every((m) => m.workspace === workspace)) db.users[user] = 'disabled';
  db.sessions = db.sessions.filter((s) => s.user !== user);
  try {
    await idp.revokeFamilies(user);
  } catch {
    return 503;
  }
  return 200;
}
```

```ts wrong | Reports success although the refresh tokens are still alive
async function deactivate(db: Db, idp: Idp, connId: string, scimId: string): Promise<number> {
  const entry = db.scim.find((s) => s.conn === connId && s.id === scimId);
  if (!entry) return 404;
  const mine = db.memberships.filter((m) => m.user === entry.user);
  for (const m of mine) if (m.workspace === db.connections[connId]) m.active = false;
  if (entry.linkedHow !== 'confirmed_link' && mine.every((m) => m.workspace === db.connections[connId])) db.users[entry.user] = 'disabled';
  db.sessions = db.sessions.filter((s) => s.user !== entry.user);
  await idp.revokeFamilies(entry.user).catch((e) => console.log('revocation failed', e.message));
  return 200;
}
```

```ts wrong | Calls the identity provider first, so an outage leaves everything open
async function deactivate(db: Db, idp: Idp, connId: string, scimId: string): Promise<number> {
  const entry = db.scim.find((s) => s.conn === connId && s.id === scimId);
  if (!entry) return 404;
  try { await idp.revokeFamilies(entry.user); } catch { return 503; }
  const mine = db.memberships.filter((m) => m.user === entry.user);
  for (const m of mine) if (m.workspace === db.connections[connId]) m.active = false;
  if (entry.linkedHow !== 'confirmed_link' && mine.every((m) => m.workspace === db.connections[connId])) db.users[entry.user] = 'disabled';
  db.sessions = db.sessions.filter((s) => s.user !== entry.user);
  return 200;
}
```

```ts wrong | Disables every account that has no other workspace, also the ones people made themselves
async function deactivate(db: Db, idp: Idp, connId: string, scimId: string): Promise<number> {
  const entry = db.scim.find((s) => s.conn === connId && s.id === scimId);
  if (!entry) return 404;
  const mine = db.memberships.filter((m) => m.user === entry.user);
  for (const m of mine) if (m.workspace === db.connections[connId]) m.active = false;
  if (mine.every((m) => m.workspace === db.connections[connId])) db.users[entry.user] = 'disabled';
  db.sessions = db.sessions.filter((s) => s.user !== entry.user);
  try { await idp.revokeFamilies(entry.user); } catch { return 503; }
  return 200;
}
```

```ts wrong | Updates the membership table and forgets the sessions and tokens
async function deactivate(db: Db, idp: Idp, connId: string, scimId: string): Promise<number> {
  const entry = db.scim.find((s) => s.conn === connId && s.id === scimId);
  if (!entry) return 404;
  for (const m of db.memberships) if (m.user === entry.user && m.workspace === db.connections[connId]) m.active = false;
  return 200;
}
```

hint: Look the user up by connection and id together. The bearer token of a customer opens only that customer's list.
hint: Do the database work first, then try the call that can fail. Because each step only sets a final state, running all of it again does no harm.
why: A leaver's access is closed in two systems, and there is no transaction across them. So the design needs an order in which the worst failure is still safe, and somebody who retries. Here that somebody is Acme, and the 503 is how you ask.

## number | minutes | State the delay in minutes
see: timeline

Acme's contract says that access ends within one hour after an account is disabled at Acme. Its provisioning service sends changes on a fixed cycle, so a change can wait up to 40 minutes. WorkSphere revokes sessions and refresh token families when the message arrives, and its access tokens live 15 minutes and are validated locally. Leave the API's clock tolerance out of it.

field: Worst case until Acme's workspace data is closed to a leaver || 40 || 0 || minutes
field: Worst case until the last access token stops working || 55 || 0 || minutes
field: Longest delivery delay that still meets the contract, once access tokens live 5 minutes || 55 || 0 || minutes
field: How long the phone stays signed in if only the membership table is updated and refresh families live 30 days || 30 || 1% || days

hint: Workspace data depends on the membership, which is checked on every request. The token only matters where no membership is checked.
hint: The last token can be issued one moment before the message arrives.
why: Two different answers to "when does access end?" are both true, and a customer deserves both. The first number belongs to Acme's cycle alone. No setting of yours can make it smaller, which is worth knowing before anyone signs.
