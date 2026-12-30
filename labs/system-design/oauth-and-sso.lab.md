---
title: Let Printly in, and nobody else
minutes: 40
goal: Write the code exchange with PKCE, check what a token allows, and accept a sign-in from another provider without handing accounts to strangers.
---
Printly wants to print Ana's photos, and Ben wants to sign in with the account he already has. In both cases your service is trusting something that traveled through a browser. You write the checks that make that safe.

## code | exchange | Exchange the code for a token
see: oauth

Write `exchange(codes, request, now)` for the authorization server. `codes` holds what was recorded when each code was issued. Return `true` only when all of these hold:

- the code exists and has not been used
- `now` is before its `expiresAt`
- `clientId` and `redirectUri` are exactly those recorded
- `hash(verifier)` equals the recorded challenge

A successful exchange uses the code up. A failed one must not.

```ts setup
function hash(text: string): string {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}
type Issued = { clientId: string; redirectUri: string; challenge: string; expiresAt: number; used: boolean };
type Request = { code: string; clientId: string; redirectUri: string; verifier: string };
```

```ts starter
function exchange(codes: Map<string, Issued>, request: Request, now: number): boolean {
  return codes.has(request.code);
}
```

```ts tests
const fresh = () => new Map<string, Issued>([['c1', {
  clientId: 'printly', redirectUri: 'https://printly.example/cb', challenge: hash('the-secret'), expiresAt: 100, used: false,
}]]);
const good: Request = { code: 'c1', clientId: 'printly', redirectUri: 'https://printly.example/cb', verifier: 'the-secret' };

test('the real client gets its token, once', () => {
  const codes = fresh();
  assert.equal(exchange(codes, good, 50), true);
  assert.equal(exchange(codes, good, 51), false, 'a code works once');
});
test('an app that intercepted the code has no verifier', () => {
  assert.equal(exchange(fresh(), { ...good, verifier: 'guess' }, 50), false);
});
test('presenting the challenge itself does not work', () => {
  assert.equal(exchange(fresh(), { ...good, verifier: hash('the-secret') }, 50), false);
});
test('redirect addresses are compared exactly', () => {
  for (const redirectUri of ['https://printly.example/cb/evil', 'https://printly.example/cb?next=x', 'https://printly.example/']) {
    assert.equal(exchange(fresh(), { ...good, redirectUri }, 50), false, redirectUri);
  }
});
test('another client and an expired code are refused', () => {
  assert.equal(exchange(fresh(), { ...good, clientId: 'other' }, 50), false);
  assert.equal(exchange(fresh(), good, 100), false);
});
test('a failed attempt does not use the code up', () => {
  const codes = fresh();
  assert.equal(exchange(codes, { ...good, verifier: 'guess' }, 50), false);
  assert.equal(exchange(codes, good, 51), true, 'the real client must still get its token');
});
```

```ts solution
function exchange(codes: Map<string, Issued>, request: Request, now: number): boolean {
  const issued = codes.get(request.code);
  if (!issued || issued.used || now >= issued.expiresAt) return false;
  if (issued.clientId !== request.clientId || issued.redirectUri !== request.redirectUri) return false;
  if (hash(request.verifier) !== issued.challenge) return false;
  issued.used = true;
  return true;
}
```

```ts wrong | Accepts any redirect address that starts with the registered origin
function exchange(codes: Map<string, Issued>, request: Request, now: number): boolean {
  const issued = codes.get(request.code);
  if (!issued || issued.used || now >= issued.expiresAt || issued.clientId !== request.clientId) return false;
  if (!request.redirectUri.startsWith(new URL(issued.redirectUri).origin)) return false;
  if (hash(request.verifier) !== issued.challenge) return false;
  issued.used = true;
  return true;
}
```

```ts wrong | Never marks the code as used
function exchange(codes: Map<string, Issued>, request: Request, now: number): boolean {
  const issued = codes.get(request.code);
  if (!issued || issued.used || now >= issued.expiresAt) return false;
  return issued.clientId === request.clientId && issued.redirectUri === request.redirectUri && hash(request.verifier) === issued.challenge;
}
```
```ts wrong | burns the code on a failed attempt, so a thief can block the real client
function exchange(codes: Map<string, Issued>, request: Request, now: number): boolean {
  const c = codes.get(request.code);
  if (!c || c.used) return false;
  c.used = true;
  if (now >= c.expiresAt || c.clientId !== request.clientId || c.redirectUri !== request.redirectUri || hash(request.verifier) !== c.challenge) return false;
  c.used = true;
  return true;
}
```
hint: Check everything first, and set `used` only as the last step before returning `true`.
why: The code travels through the browser, which leaks. It is worth nothing to a thief because it is short-lived, works once and needs a secret that never left the client.

## code | scope | What may this token do
see: scopes

This API check has two bugs that let tokens do more than the user approved. Fix `allows(claims, needed, ownerId, sharedWith)`. It is `true` only when the token carries exactly the scope `needed` **and** the user in the token may see the photo: they own it or it is shared with them.

```ts setup
type Claims = { sub: string; scope: string };
```

```ts starter
function allows(claims: Claims, needed: string, ownerId: string, sharedWith: string[]): boolean {
  return claims.scope.includes(needed);
}
```

```ts tests
const ana: Claims = { sub: 'ana', scope: 'openid photos:read' };
test('Printly may read Ana\'s own photo', () => {
  assert.equal(allows(ana, 'photos:read', 'ana', []), true);
});
test('a photo shared with Ana is fine too', () => {
  assert.equal(allows(ana, 'photos:read', 'ben', ['ana']), true);
});
test('the scope never grants more than the user has', () => {
  assert.equal(allows(ana, 'photos:read', 'ben', []), false);
});
test('a longer scope name is a different scope', () => {
  assert.equal(allows({ sub: 'ana', scope: 'photos:readonly' }, 'photos:read', 'ana', []), false);
});
test('owning the photo is not enough without the scope', () => {
  assert.equal(allows(ana, 'photos:delete', 'ana', []), false);
});
test('a photo shared with somebody else is not shared with Ana', () => {
  assert.equal(allows(ana, 'photos:read', 'ben', ['chi']), false);
});
```

```ts solution
function allows(claims: Claims, needed: string, ownerId: string, sharedWith: string[]): boolean {
  if (!claims.scope.split(' ').includes(needed)) return false;
  return claims.sub === ownerId || sharedWith.includes(claims.sub);
}
```

```ts wrong | Splits the scopes but never asks what the user may see
function allows(claims: Claims, needed: string, ownerId: string, sharedWith: string[]): boolean {
  return claims.scope.split(' ').includes(needed);
}
```
```ts wrong | treats a photo shared with anyone as shared with this user
function allows(claims: Claims, needed: string, ownerId: string, sharedWith: string[]): boolean {
  return claims.scope.split(' ').includes(needed) && (claims.sub === ownerId || sharedWith.length > 0);
}
```
hint: `'photos:readonly'.includes('photos:read')` is true. Compare whole names.
why: A scope limits the client. What the user may do is a separate check, and an API that stops after the first one lets every integration read everybody's photos.

## code | link | Find the account behind an ID token
see: oidc

The token's signature, issuer, audience and expiry are already verified. Write `signIn(accounts, token, expectedNonce)`. Return the id of the account whose `iss` **and** `sub` match. If there is none, create one with `newId()`. Refuse with `null` when the nonce is wrong. Never attach a sign-in to an existing account just because the email address matches.

```ts setup
type Account = { id: string; iss: string; sub: string; email: string };
type IdToken = { iss: string; sub: string; nonce: string; email: string };
let n = 0;
const newId = (): string => `acct-${++n}`;
```

```ts starter
function signIn(accounts: Account[], token: IdToken, expectedNonce: string): string | null {
  const found = accounts.find((a) => a.email === token.email);
  if (found) return found.id;
  const account = { id: newId(), iss: token.iss, sub: token.sub, email: token.email };
  accounts.push(account);
  return account.id;
}
```

```ts tests
const ben: Account = { id: 'ben-1', iss: 'https://accounts.example', sub: '1101', email: 'ben@example.net' };
const token: IdToken = { iss: ben.iss, sub: ben.sub, nonce: 'n1', email: ben.email };
test('the same issuer and subject is the same person, even with a new address', () => {
  assert.equal(signIn([{ ...ben }], { ...token, email: 'ben@new.example' }, 'n1'), 'ben-1');
});
test('another provider with the same subject and address is another person', () => {
  const id = signIn([{ ...ben }], { ...token, iss: 'https://other.example' }, 'n1');
  assert.ok(id !== null && id !== 'ben-1', 'neither the email address nor the subject alone decides who this is');
});
test('a token from a sign-in this browser did not start is refused', () => {
  assert.equal(signIn([{ ...ben }], token, 'n2'), null);
});
test('a refused sign-in leaves nothing behind', () => {
  const accounts: Account[] = [];
  assert.equal(signIn(accounts, token, 'n2'), null);
  assert.equal(accounts.length, 0, 'an account was created for a token that was refused');
});
test('signing in twice creates one account', () => {
  const accounts: Account[] = [];
  assert.equal(signIn(accounts, token, 'n1'), signIn(accounts, token, 'n1'));
  assert.equal(accounts.length, 1);
});
test('two people at the same provider are two accounts', () => {
  const id = signIn([{ ...ben }], { ...token, sub: '2202', email: 'chi@example.net' }, 'n1');
  assert.ok(id !== null && id !== 'ben-1', 'Chi was signed in as Ben');
});
```

```ts solution
function signIn(accounts: Account[], token: IdToken, expectedNonce: string): string | null {
  if (token.nonce !== expectedNonce) return null;
  const found = accounts.find((a) => a.iss === token.iss && a.sub === token.sub);
  if (found) return found.id;
  const account = { id: newId(), iss: token.iss, sub: token.sub, email: token.email };
  accounts.push(account);
  return account.id;
}
```

```ts wrong | Keys on the subject alone, which two providers can both issue
function signIn(accounts: Account[], token: IdToken, expectedNonce: string): string | null {
  if (token.nonce !== expectedNonce) return null;
  const found = accounts.find((a) => a.sub === token.sub);
  if (found) return found.id;
  const account = { id: newId(), iss: token.iss, sub: token.sub, email: token.email };
  accounts.push(account);
  return account.id;
}
```

```ts wrong | Creates the account first and checks the nonce afterwards
function signIn(accounts: Account[], token: IdToken, expectedNonce: string): string | null {
  let account = accounts.find((a) => a.iss === token.iss && a.sub === token.sub);
  if (!account) {
    account = { id: newId(), iss: token.iss, sub: token.sub, email: token.email };
    accounts.push(account);
  }
  return token.nonce === expectedNonce ? account.id : null;
}
```

hint: A subject is unique only within its issuer.
why: Addresses change hands and some are never verified. Keying on them hands Ben's account to whoever can register his address somewhere you trust.

## number | renewals | The price of a short token
see: lifetimes

100,000 clients are connected, each making 20 API requests a minute, with 15-minute access tokens.

field: Token refreshes per second at the issuer || 111 || 2% || per second
field: Refreshes per second if tokens last 1 minute || 1667 || 2% || per second
field: API requests served by one 15-minute token || 300 || 0 || requests

hint: Each client refreshes once in every lifetime.
why: The issuer's load is small until lifetimes get very short, and then every request soon depends on it, which is what tokens were chosen to avoid.
