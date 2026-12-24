---
title: Play all four roles of OAuth
minutes: 40
goal: Match clients to grants, narrow a scope at the authorization server, answer correctly at the resource server, and close the hole that opens when a site takes an access token for a login.
---
OAuth has four roles, and each task puts you in the seat of a different one. In the last task you run a third site with a "Sign in with WorkSphere" button, and Eve is already logged in as Dana.

## sort | grants | Give each client a grant
see: grants

Each of these programs wants something from an API. Decide how it should get its access token, or whether its request should be refused.

item: WorkSphere's mobile app, used by Dana on her phone || Authorization code with PKCE || A person is present and the phone has a browser. The app is a public client, so PKCE is required.
item: A dashboard that runs only in the browser and today receives tokens through the implicit grant || Authorization code with PKCE || Implicit puts the token in the URL. The workaround was for browsers that could not call the token endpoint, and CORS ended that.
item: WorkSphere's backend, connecting Dana's calendar at Orbit || Authorization code with PKCE || WorkSphere is the client here. It has a secret and still uses PKCE, because the user approves through a browser.
item: The nightly job that deletes expired exports || Client credentials || No user is present, so there is no authority to delegate. The job acts as itself.
item: The WorkSphere Wall dashboard on an office TV || Device grant || A TV has no keyboard to speak of. The approval happens on a phone or laptop.
item: A partner's time tracker that asks users to type their WorkSphere password into its own form || Refuse || That is the password grant. The partner would hold a credential for everything, and MFA and enterprise SSO would stop working.

hint: Ask first whether a person is there to approve. Then ask whether the device can show a browser.
why: The grant follows from who is acting and what the client can protect, not from how the client is built. The same dashboard and the same backend end up with the same grant, for different reasons.

## code | narrow | Grant less than was asked
see: scopes

You are the authorization server. Write `grantScope(requested, registered, policy)`. All three are scope strings: space-delimited and case-sensitive. `registered` is what the client may ever ask for, and `policy` is what the workspace allows on this kind of client.

- Grant the requested scopes that appear in both lists. Unknown ones are left out.
- When nothing is left, return `{ error: 'invalid_scope' }`.
- Otherwise return `{ scope }` with the granted scopes. The client must be told whenever this differs from its request, and telling it always is allowed.

```ts setup
type Answer = { scope: string } | { error: 'invalid_scope' };
```

```ts starter
function grantScope(requested: string, registered: string, policy: string): Answer {
  return { scope: requested };
}
```

```ts tests
const mobile = 'openid offline_access projects:read projects:write';
const granted = (a: Answer) => ('scope' in a ? a.scope.split(' ').sort() : a);
test('everything asked for, allowed and granted', () => {
  assert.deepEqual(granted(grantScope('projects:read projects:write', mobile, mobile)), ['projects:read', 'projects:write']);
});
test('the workspace allows mobile clients to read only', () => {
  assert.deepEqual(granted(grantScope('projects:read projects:write', mobile, 'openid projects:read')), ['projects:read'], 'the client must learn that it cannot write');
});
test('a client cannot get a scope it was not registered for', () => {
  assert.deepEqual(granted(grantScope('projects:read exports:run', mobile, `${mobile} exports:run`)), ['projects:read']);
});
test('scopes are whole words, and case matters', () => {
  assert.deepEqual(grantScope('projects', mobile, mobile), { error: 'invalid_scope' }, '"projects" is part of a registered scope, not a scope');
  assert.deepEqual(grantScope('Projects:Read', mobile, mobile), { error: 'invalid_scope' });
});
test('nothing left is an error, not an empty token', () => {
  assert.deepEqual(grantScope('projects:write', mobile, 'projects:read'), { error: 'invalid_scope' });
});
```

```ts solution
function grantScope(requested: string, registered: string, policy: string): Answer {
  const mayAsk = new Set(registered.split(' '));
  const allowed = new Set(policy.split(' '));
  const scopes = requested.split(' ').filter((s) => mayAsk.has(s) && allowed.has(s));
  return scopes.length > 0 ? { scope: scopes.join(' ') } : { error: 'invalid_scope' };
}
```

```ts wrong | Looks for the text inside the list, so half a scope matches
function grantScope(requested: string, registered: string, policy: string): Answer {
  const scopes = requested.split(' ').filter((s) => registered.includes(s) && policy.includes(s));
  return scopes.length > 0 ? { scope: scopes.join(' ') } : { error: 'invalid_scope' };
}
```

```ts wrong | Grants everything the client is registered for, asked or not
function grantScope(requested: string, registered: string, policy: string): Answer {
  const scopes = registered.split(' ').filter((s) => policy.split(' ').includes(s));
  return scopes.length > 0 ? { scope: scopes.join(' ') } : { error: 'invalid_scope' };
}
```

hint: Split each string at the spaces, and compare whole words.
hint: Start from the request. A client that asks for less than it may have should get less.
why: The scope is a ceiling that is fixed when the token is made. If the server narrows it and says nothing, the app shows an Edit button that always fails, and nobody can see why.

## code | resource | Answer at the resource server
see: scopes

You are the API. `readToken(authorization, now)` has already checked the token: it returns `'missing'`, `'invalid'` or the claims. `access(sub, projectId)` is Part II's decision: `'edit'`, `'view'`, or `null` when the project does not exist for this user.

Write `respond`, for `GET` (needs scope `projects:read` and at least `'view'`) and `PATCH` (needs scope `projects:write` and `'edit'`). Return `{ status, challenge }`. Check in this order:

- No token: `401` with the challenge `Bearer realm="api"`.
- Invalid token: `401`, and the challenge also has `error="invalid_token"`.
- The token lacks the scope: `403`, and the challenge has `error="insufficient_scope"` and names the needed scope in `scope="…"`.
- The project does not exist for this user: `404`. The user may see it but not do this: `403`. Neither has a challenge.
- Otherwise `200`.

```ts setup
interface Claims { sub: string; client_id: string; scope: string; exp: number }
interface Reply { status: number; challenge?: string }
type Method = 'GET' | 'PATCH';
const NOW = 1000;
function readToken(authorization: string | undefined, now: number): 'missing' | 'invalid' | Claims {
  if (!authorization) return 'missing';
  try {
    const claims: Claims = JSON.parse(authorization.replace(/^Bearer /, '')); // stand-in for the JWT checks of the last chapter
    return now < claims.exp ? claims : 'invalid';
  } catch { return 'invalid'; }
}
const ACCESS: Record<string, 'edit' | 'view'> = { 'u_42 p_19': 'edit', 'u_42 p_12': 'view', 'u_88 p_31': 'view', 'u_7 p_12': 'edit' };
const access = (sub: string, projectId: string): 'edit' | 'view' | null => ACCESS[`${sub} ${projectId}`] ?? null;
```

```ts starter
function respond(method: Method, projectId: string, authorization: string | undefined, now: number): Reply {
  const token = readToken(authorization, now);
  if (typeof token === 'string') return { status: 401, challenge: 'Bearer realm="api"' };
  // The scope says projects:write, so the edit is fine. Or is it?
  return token.scope.includes('projects:') ? { status: 200 } : { status: 403 };
}
```

```ts tests
const bearer = (sub: string, scope: string, exp = 1900) => `Bearer ${JSON.stringify({ sub, client_id: 'ws-mobile', scope, exp })}`;
const both = 'projects:read projects:write';
test('Dana edits a project of Studio North', () => {
  assert.deepEqual(respond('PATCH', 'p_19', bearer('u_42', both), NOW), { status: 200 });
});
test('no token and a bad token get different challenges', () => {
  const none = respond('GET', 'p_19', undefined, NOW);
  assert.equal(none.status, 401);
  assert.ok(!/error=/.test(none.challenge ?? 'error='), 'a client that sent nothing made no error: it only learns that Bearer is expected');
  const old = respond('GET', 'p_19', bearer('u_42', both, 999), NOW);
  assert.equal(old.status, 401);
  assert.match(old.challenge, /^Bearer .*error="invalid_token"/, 'this tells the client to get a new token');
});
test('a read-only token cannot write, and the client learns which scope it needs', () => {
  const r = respond('PATCH', 'p_19', bearer('u_42', 'projects:read'), NOW);
  assert.equal(r.status, 403);
  assert.match(r.challenge, /error="insufficient_scope"/);
  assert.match(r.challenge, /scope="projects:write"/);
});
test('a token without the scope learns nothing about which projects exist', () => {
  for (const id of ['p_31', 'p_999']) {
    const r = respond('PATCH', id, bearer('u_88', 'projects:read'), NOW);
    assert.equal(r.status, 403, `${id}: the scope is checked before the project is looked up`);
    assert.match(r.challenge, /error="insufficient_scope"/);
  }
});
test('the right scope does not open somebody else\'s project', () => {
  assert.deepEqual(respond('PATCH', 'p_12', bearer('u_88', both), NOW), { status: 404 }, 'Omar has no access to p_12 at Acme');
  assert.deepEqual(respond('GET', 'p_999', bearer('u_88', both), NOW), { status: 404 }, 'a project that does not exist looks the same');
});
test('a viewer with a write scope is still a viewer', () => {
  assert.deepEqual(respond('PATCH', 'p_31', bearer('u_88', both), NOW), { status: 403 }, 'asking for another token would not help, so there is no Bearer error');
  assert.deepEqual(respond('GET', 'p_31', bearer('u_88', both), NOW), { status: 200 });
});
test('scopes are compared as whole words', () => {
  assert.equal(respond('GET', 'p_19', bearer('u_42', 'projects:read-titles'), NOW).status, 403);
  assert.equal(respond('GET', 'p_19', bearer('u_42', 'projects:write'), NOW).status, 403, 'write does not include read here');
});
```

```ts solution
function respond(method: Method, projectId: string, authorization: string | undefined, now: number): Reply {
  const realm = 'Bearer realm="api"';
  const token = readToken(authorization, now);
  if (token === 'missing') return { status: 401, challenge: realm };
  if (token === 'invalid') return { status: 401, challenge: `${realm}, error="invalid_token"` };
  const needed = method === 'GET' ? 'projects:read' : 'projects:write';
  if (!token.scope.split(' ').includes(needed)) {
    return { status: 403, challenge: `${realm}, error="insufficient_scope", scope="${needed}"` };
  }
  const may = access(token.sub, projectId);
  if (!may) return { status: 404 };
  if (method === 'PATCH' && may !== 'edit') return { status: 403 };
  return { status: 200 };
}
```

```ts wrong | Lets the scope decide alone, so any project can be edited
function respond(method: Method, projectId: string, authorization: string | undefined, now: number): Reply {
  const realm = 'Bearer realm="api"';
  const token = readToken(authorization, now);
  if (token === 'missing') return { status: 401, challenge: realm };
  if (token === 'invalid') return { status: 401, challenge: `${realm}, error="invalid_token"` };
  const needed = method === 'GET' ? 'projects:read' : 'projects:write';
  if (!token.scope.split(' ').includes(needed)) return { status: 403, challenge: `${realm}, error="insufficient_scope", scope="${needed}"` };
  return { status: 200 };
}
```

```ts wrong | Looks the project up before the scope, so any token can probe for project IDs
function respond(method: Method, projectId: string, authorization: string | undefined, now: number): Reply {
  const token = readToken(authorization, now);
  if (token === 'missing') return { status: 401, challenge: 'Bearer realm="api"' };
  if (token === 'invalid') return { status: 401, challenge: 'Bearer realm="api", error="invalid_token"' };
  const needed = method === 'GET' ? 'projects:read' : 'projects:write';
  const level = access(token.sub, projectId);
  if (!level) return { status: 404 };
  if (!token.scope.split(' ').includes(needed)) return { status: 403, challenge: `Bearer realm="api", error="insufficient_scope", scope="${needed}"` };
  return { status: method === 'PATCH' && level === 'view' ? 403 : 200 };
}
```

```ts wrong | Reports every refusal after the token check as insufficient_scope
function respond(method: Method, projectId: string, authorization: string | undefined, now: number): Reply {
  const realm = 'Bearer realm="api"';
  const token = readToken(authorization, now);
  if (token === 'missing') return { status: 401, challenge: realm };
  if (token === 'invalid') return { status: 401, challenge: `${realm}, error="invalid_token"` };
  const needed = method === 'GET' ? 'projects:read' : 'projects:write';
  const may = access(token.sub, projectId);
  const ok = token.scope.split(' ').includes(needed) && (may === 'edit' || (method === 'GET' && may === 'view'));
  return ok ? { status: 200 } : { status: 403, challenge: `${realm}, error="insufficient_scope", scope="${needed}"` };
}
```

hint: `token.scope.split(' ').includes(needed)` compares whole words. `token.scope.includes(needed)` does not.
hint: The Bearer errors are for problems that another token could solve.
why: Scope and membership are two separate gates, and a request has to pass both. The replies keep them apart for the client too: `invalid_token` means refresh, `insufficient_scope` means ask the user for more, and a plain 403 or 404 means stop asking.

## code | login | Take the login button away from Eve
see: not-auth

You run `planner.example`, a third site with a "Sign in with WorkSphere" button. `signIn` accepts whatever `userinfo` answers to. Eve's app "Free Kanban" has a genuine access token for Dana, and Eve has just pasted it into your login.

Fix `signIn(credential, session, idp)`. It returns the user's `sub`, or `null`. Accept only an ID token that `idp.readIdToken` recognizes, that is addressed to `CLIENT_ID`, and whose nonce equals `session.nonce`. A nonce is good for one login, so set `session.nonce` to `null` when it is used.

```ts setup
const CLIENT_ID = 'planner';
interface Session { nonce: string | null }
interface IdClaims { sub: string; aud: string; nonce?: string }
class Idp {
  private issued = new Map<string, { kind: 'access' | 'id' } & IdClaims>(); private n = 0;
  private put(row: { kind: 'access' | 'id' } & IdClaims) { this.n += 1; const token = `EXAMPLE-${row.kind}-${this.n}`; this.issued.set(token, row); return token; }
  accessToken(sub: string) { return this.put({ kind: 'access', sub, aud: 'https://api.worksphere.example' }); }
  idToken(sub: string, aud: string, nonce?: string) { return this.put({ kind: 'id', sub, aud, nonce }); }
  // Answers for any valid access token, whoever sends it.
  userinfo(token: string): { sub: string } | null { const row = this.issued.get(token); return row?.kind === 'access' ? { sub: row.sub } : null; }
  // Checks signature, issuer and expiry. Whom the token is for is your question, not its.
  readIdToken(token: string): IdClaims | null {
    const row = this.issued.get(token);
    return row?.kind === 'id' ? { sub: row.sub, aud: row.aud, nonce: row.nonce } : null;
  }
}
```

```ts starter
function signIn(credential: string, session: Session, idp: Idp): string | null {
  return idp.userinfo(credential)?.sub ?? null;
}
```

```ts tests
test('Dana signs in with an ID token made for this site and this login', () => {
  const idp = new Idp();
  assert.equal(signIn(idp.idToken('u_42', CLIENT_ID, 'n-1'), { nonce: 'n-1' }, idp), 'u_42');
});
test('Eve cannot sign in with the access token her app holds', () => {
  const idp = new Idp();
  assert.equal(signIn(idp.accessToken('u_42'), { nonce: 'n-1' }, idp), null, 'an access token proves that a client may call the API');
});
test('an ID token that Dana got for another app is refused', () => {
  const idp = new Idp();
  assert.equal(signIn(idp.idToken('u_42', 'free-kanban', 'n-1'), { nonce: 'n-1' }, idp), null, 'its audience is Free Kanban');
});
test('an ID token from another login is refused', () => {
  const idp = new Idp();
  assert.equal(signIn(idp.idToken('u_42', CLIENT_ID, 'n-0'), { nonce: 'n-1' }, idp), null, 'the nonce belongs to another login');
  assert.equal(signIn(idp.idToken('u_42', CLIENT_ID), { nonce: 'n-1' }, idp), null, 'a token without a nonce');
  assert.equal(signIn(idp.idToken('u_42', CLIENT_ID), {} as Session, idp), null, 'this browser never started a login: two missing nonces are not a match');
});
test('the same ID token does not work twice', () => {
  const idp = new Idp();
  const session: Session = { nonce: 'n-1' };
  const token = idp.idToken('u_42', CLIENT_ID, 'n-1');
  assert.equal(signIn(token, session, idp), 'u_42');
  assert.equal(signIn(token, session, idp), null, 'the second time');
});
```

```ts solution
function signIn(credential: string, session: Session, idp: Idp): string | null {
  const expected = session.nonce;
  session.nonce = null;
  const claims = idp.readIdToken(credential);
  if (!claims || !expected) return null;
  if (claims.aud !== CLIENT_ID || claims.nonce !== expected) return null;
  return claims.sub;
}
```

```ts wrong | Takes any genuine ID token, also one made for Eve's app
function signIn(credential: string, session: Session, idp: Idp): string | null {
  const claims = idp.readIdToken(credential);
  if (!claims || !session.nonce || claims.nonce !== session.nonce) return null;
  session.nonce = null;
  return claims.sub;
}
```

```ts wrong | Keeps userinfo as a fallback "for older clients"
function signIn(credential: string, session: Session, idp: Idp): string | null {
  const claims = idp.readIdToken(credential);
  if (!claims) return idp.userinfo(credential)?.sub ?? null;
  if (!session.nonce || claims.aud !== CLIENT_ID || claims.nonce !== session.nonce) return null;
  session.nonce = null;
  return claims.sub;
}
```

hint: `userinfo` tells you whose token it is. It cannot tell you who is sitting in front of the browser.
hint: Two values that are both missing are equal. Check that the session has a nonce before you compare.
why: Nothing about Eve's token was false. It was valid, it was Dana's, and it was never a statement to you. The first version passes every demo, which is why this bug ships, and why the next chapter gives the login its own token.
