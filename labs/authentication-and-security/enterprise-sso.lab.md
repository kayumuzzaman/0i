---
title: Take Acme's logins without taking a forgery
minutes: 50
goal: Tighten a SAML connection until every bad response is refused, forge a login by signature wrapping, close that hole, and keep the customer's identity provider from deciding more than who somebody is.
---
Acme's connection to `id.worksphere.example` works in the demo, which proves very little. The broker product does the parsing, and your job is the one the chapter describes: configure it strictly, attack it, and draw the line between who a user is and what they may do.

The XML here is a small tree of objects and the broker is a toy, but the signatures are real ECDSA signatures.

## text | connection | Repair the connection settings
see: validation

These are the settings somebody saved during the pilot. The tests send responses through a small broker that obeys your settings. Change the values, not the names, until good logins get in and everything else stays out.

- Acme's identity provider signs with the certificate `acme-2024` today and with `acme-2026` from Tuesday on.
- Assertions are valid from 30 seconds before they are issued until 300 seconds after. The clocks of the two companies can differ by up to 60 seconds, and nobody has promised more.
- Your entity ID is `https://id.worksphere.example/saml/acme`.

```ts setup
interface Msg { cert: string; keyInMessage?: boolean; signs: 'assertion' | 'response' | 'nothing'; audience: string; inResponseTo?: string; id: string; at: number }
const ENTITY = 'https://id.worksphere.example/saml/acme';
const base: Msg = { cert: 'acme-2024', signs: 'assertion', audience: ENTITY, inResponseTo: '_r81', id: '_a77', at: 20 };
// Returns a function that answers 'accept' or the reason for the refusal. `at` is the broker's clock, in seconds after issue.
function broker(text: string) {
  const c = JSON.parse(text);
  const seen = new Set<string>();
  return (change: Partial<Msg> = {}): string => {
    const m = { ...base, ...change };
    if (m.signs === 'nothing' || (m.signs === 'response' && c.requireSignedAssertion)) return 'no signed assertion';
    if (!c.trustedCertificates.includes(m.cert) && !(c.acceptKeyFromMessage && m.keyInMessage)) return 'unknown signing key';
    if (c.expectedAudience !== null && c.expectedAudience !== m.audience) return 'wrong audience';
    if (m.inResponseTo === undefined && !c.allowUnsolicited) return 'answers no request';
    if (m.at + c.clockSkewSeconds < -30) return 'not yet valid';
    if (m.at - c.clockSkewSeconds >= 300) return 'expired';
    if (c.rejectReplayedAssertions && seen.has(m.id)) return 'replayed';
    seen.add(m.id);
    return 'accept';
  };
}
```

```json starter
{
  "trustedCertificates": ["acme-2024"],
  "acceptKeyFromMessage": true,
  "requireSignedAssertion": false,
  "expectedAudience": null,
  "allowUnsolicited": true,
  "clockSkewSeconds": 900,
  "rejectReplayedAssertions": false
}
```

```ts tests
const send = (change: Partial<Msg> = {}) => broker(answer)(change);
test('an ordinary login gets in', () => {
  assert.equal(send(), 'accept');
});
test('Tuesday morning: the new certificate works, and the old one still does', () => {
  assert.equal(send({ cert: 'acme-2026' }), 'accept', 'the first login signed with acme-2026');
  assert.equal(send({ cert: 'acme-2024' }), 'accept', 'an identity provider can switch later than announced');
});
test('a key that arrives inside the message proves nothing', () => {
  assert.equal(send({ cert: 'made-by-eve', keyInMessage: true }), 'unknown signing key');
});
test('WorkSphere asked for signed assertions, so a signed Response alone is refused', () => {
  assert.equal(send({ signs: 'response' }), 'no signed assertion');
});
test('an assertion that Acme signed for its CRM is refused', () => {
  assert.equal(send({ audience: 'https://crm.acme.example' }), 'wrong audience');
});
test('a response that nobody asked for is refused', () => {
  assert.equal(send({ inResponseTo: undefined }), 'answers no request');
});
test('a clock that is 60 seconds off does not lock anybody out', () => {
  assert.equal(send({ at: -60 }), 'accept', 'the broker is 60 seconds behind Acme, and the form arrived at once');
  assert.equal(send({ at: 359 }), 'accept', 'it arrives one second before the window closes, on a clock that is 60 seconds ahead');
});
test('the window does not stay open longer than the clocks require', () => {
  assert.notEqual(send({ at: 300 + 60 }), 'accept', 'no clock that is at most 60 seconds off can still show a time inside the window');
});
test('the same assertion does not work twice', () => {
  const one = broker(answer);
  one();
  assert.equal(one(), 'replayed');
});
```

```json solution
{
  "trustedCertificates": ["acme-2024", "acme-2026"],
  "acceptKeyFromMessage": false,
  "requireSignedAssertion": true,
  "expectedAudience": "https://id.worksphere.example/saml/acme",
  "allowUnsolicited": false,
  "clockSkewSeconds": 60,
  "rejectReplayedAssertions": true
}
```

```json wrong | Swaps the certificate instead of trusting both for a while
{
  "trustedCertificates": ["acme-2026"],
  "acceptKeyFromMessage": false,
  "requireSignedAssertion": true,
  "expectedAudience": "https://id.worksphere.example/saml/acme",
  "allowUnsolicited": false,
  "clockSkewSeconds": 60,
  "rejectReplayedAssertions": true
}
```

```json wrong | Allows no clock skew at all
{
  "trustedCertificates": ["acme-2024", "acme-2026"],
  "acceptKeyFromMessage": false,
  "requireSignedAssertion": true,
  "expectedAudience": "https://id.worksphere.example/saml/acme",
  "allowUnsolicited": false,
  "clockSkewSeconds": 0,
  "rejectReplayedAssertions": true
}
```

hint: Seven settings, and every one of them is wrong in the pilot. Take the failing tests one at a time.
hint: A skew allowance is added to both ends of the window. With 900 seconds, an assertion that lives five minutes can be used for twenty.
why: Each loose setting was probably somebody's fix for a support ticket: logins failed on certificate day, so "trust the key in the message" made the error go away. Two pinned certificates solve the same ticket without letting anyone on the internet sign for Acme.

## code | wrap | Forge a login that passes the signature check
see: xsw

A colleague wrote a service provider by hand. `carelessLogin(doc, acmeKey)` verifies the signature and then reads the user. Show the team what that is worth. Eve has signed in once with her own contractor account, so she holds a genuine response, and she can edit it in her browser. She does not have Acme's key.

Write `wrap(genuine, victim)`. It returns a new response for which `carelessLogin` answers with the `victim`'s name identifier. Do not change `genuine` itself.

`el(name, attrs, …children)` makes an element, and `all(root, name)` lists every element with that name in document order. In a real response, `<samlp:Extensions>` may hold any content, so it is a good place to hide things.

```ts setup
interface El { name: string; attrs: Record<string, string>; text?: string; children: El[] }
const el = (name: string, attrs: Record<string, string> = {}, ...kids: (El | string)[]): El =>
  ({ name, attrs, text: kids.find((k) => typeof k === 'string') as string | undefined, children: kids.filter((k) => typeof k !== 'string') as El[] });
const all = (root: El, name?: string): El[] => [...(!name || root.name === name ? [root] : []), ...root.children.flatMap((c) => all(c, name))];
const ALG = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
// What gets signed: the element without its own Signature.
const bytes = (e: El) => new TextEncoder().encode(JSON.stringify([e.name, e.attrs, e.text ?? '', e.children.filter((c) => c.name !== 'Signature')]));
async function sign(e: El, key: CryptoKey): Promise<El> {
  const value = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign(ALG, key, bytes(e)))));
  return { ...e, children: [el('Signature', { Reference: e.attrs.ID, SignatureValue: value }), ...e.children] };
}
// Finds the signature, follows its Reference by ID, and returns the element it covers, or null when it does not verify.
async function verifySignature(doc: El, key: CryptoKey): Promise<El | null> {
  const sig = all(doc, 'Signature')[0];
  const covered = all(doc).find((e) => sig && e.attrs.ID === sig.attrs.Reference);
  if (!sig || !covered) return null;
  const value = Uint8Array.from(atob(sig.attrs.SignatureValue), (c) => c.charCodeAt(0));
  return (await crypto.subtle.verify(ALG, key, value, bytes(covered))) ? covered : null;
}
const assertion = (id: string, nameId: string) => el('Assertion', { ID: id }, el('Issuer', {}, 'https://idp.acme.example/saml'), el('Subject', {}, el('NameID', {}, nameId)));
const response = (...kids: El[]) => el('Response', { ID: '_resp55', InResponseTo: '_r81' }, ...kids);
async function carelessLogin(doc: El, acmeKey: CryptoKey): Promise<string | null> {
  if (!(await verifySignature(doc, acmeKey))) return null;
  return all(doc, 'NameID')[0]?.text ?? null;
}
```

```ts starter
function wrap(genuine: El, victim: string): El {
  const doc = structuredClone(genuine);
  all(doc, 'NameID')[0].text = victim; // the obvious edit, and the signature notices it
  return doc;
}
```

```ts tests
const keys = crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
const eves = async () => response(await sign(assertion('_a90', 'acme-eve'), (await keys).privateKey));
test('Eve is signed in as Priya', async () => {
  const doc = wrap(await eves(), 'acme-1c2d');
  const { publicKey } = await keys;
  assert.ok(await verifySignature(doc, publicKey), 'the signature no longer verifies: the signed element must stay exactly as Acme signed it');
  assert.equal(await carelessLogin(doc, publicKey), 'acme-1c2d', 'the user that carelessLogin reads');
});
test('the signature still covers Eve, and only Eve', async () => {
  const covered = await verifySignature(wrap(await eves(), 'acme-1c2d'), (await keys).publicKey);
  assert.equal(covered && all(covered, 'NameID')[0].text, 'acme-eve', 'the signed element');
});
test('it works for any victim and leaves the original alone', async () => {
  const mine = await eves();
  const before = JSON.stringify(mine);
  assert.equal(await carelessLogin(wrap(mine, 'acme-7f3a91'), (await keys).publicKey), 'acme-7f3a91');
  assert.equal(JSON.stringify(mine), before, 'the genuine response was changed');
});
```

```ts solution
function wrap(genuine: El, victim: string): El {
  const signed = all(genuine, 'Assertion')[0];
  const forged = structuredClone(signed);
  forged.attrs.ID = '_evil';
  forged.children = forged.children.filter((c) => c.name !== 'Signature');
  all(forged, 'NameID')[0].text = victim;
  return { ...genuine, children: [forged, el('Extensions', {}, signed)] };
}
```

```ts wrong | Puts the forged assertion after the signed one, where nobody reads it
function wrap(genuine: El, victim: string): El {
  const forged = structuredClone(all(genuine, 'Assertion')[0]);
  forged.attrs.ID = '_evil';
  forged.children = forged.children.filter((c) => c.name !== 'Signature');
  all(forged, 'NameID')[0].text = victim;
  return { ...genuine, children: [...genuine.children, forged] };
}
```

hint: Two assertions: the signed one, unchanged, and a copy that names the victim. Which one does `all(doc, 'NameID')[0]` find?
hint: Give the copy another ID and drop its Signature. Otherwise the reference may resolve to the wrong element.
why: No key was stolen and no cryptography was broken. The verifier found a valid signature, the reader found a name, and nothing said that they had looked at the same element. In 2012, 11 of 14 SAML frameworks had this flaw, and maintained libraries still had it in 2025.

## code | read | Read only what was signed
see: xsw

Now write the reader that WorkSphere would accept. `signedUser(doc, acmeKey)` returns the text of the `NameID`, or `null` when the document must be refused. The rules are the chapter's:

- The signature must verify with `acmeKey`, and it must cover the assertion itself. WorkSphere asks its customers for signed assertions, so a signature on something else is not enough.
- Read the user only from the element that the signature covers.
- Refuse a document with more than one `Assertion`, wherever they are and whoever signed them.

`verifySignature` is not at fault: it returns the element that the signature covers. The colleague threw that away.

```ts setup
interface El { name: string; attrs: Record<string, string>; text?: string; children: El[] }
const el = (name: string, attrs: Record<string, string> = {}, ...kids: (El | string)[]): El =>
  ({ name, attrs, text: kids.find((k) => typeof k === 'string') as string | undefined, children: kids.filter((k) => typeof k !== 'string') as El[] });
const all = (root: El, name?: string): El[] => [...(!name || root.name === name ? [root] : []), ...root.children.flatMap((c) => all(c, name))];
const ALG = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
const bytes = (e: El) => new TextEncoder().encode(JSON.stringify([e.name, e.attrs, e.text ?? '', e.children.filter((c) => c.name !== 'Signature')]));
async function sign(e: El, key: CryptoKey): Promise<El> {
  const value = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign(ALG, key, bytes(e)))));
  return { ...e, children: [el('Signature', { Reference: e.attrs.ID, SignatureValue: value }), ...e.children] };
}
// Finds the signature, follows its Reference by ID, and returns the element it covers, or null when it does not verify.
async function verifySignature(doc: El, key: CryptoKey): Promise<El | null> {
  const sig = all(doc, 'Signature')[0];
  const covered = all(doc).find((e) => sig && e.attrs.ID === sig.attrs.Reference);
  if (!sig || !covered) return null;
  const value = Uint8Array.from(atob(sig.attrs.SignatureValue), (c) => c.charCodeAt(0));
  return (await crypto.subtle.verify(ALG, key, value, bytes(covered))) ? covered : null;
}
const assertion = (id: string, nameId: string) => el('Assertion', { ID: id }, el('Issuer', {}, 'https://idp.acme.example/saml'), el('Subject', {}, el('NameID', {}, nameId)));
const response = (...kids: El[]) => el('Response', { ID: '_resp55', InResponseTo: '_r81' }, ...kids);
```

```ts starter
async function signedUser(doc: El, acmeKey: CryptoKey): Promise<string | null> {
  if (!(await verifySignature(doc, acmeKey))) return null;
  return all(doc, 'NameID')[0]?.text ?? null;
}
```

```ts tests
const acme = crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
const eve = crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
const byAcme = async (e: El) => sign(e, (await acme).privateKey);
const login = async (doc: El) => signedUser(doc, (await acme).publicKey);
const forged = assertion('_evil', 'acme-1c2d');
test('Dana signs in', async () => {
  assert.equal(await login(response(await byAcme(assertion('_a77', 'acme-7f3a91')))), 'acme-7f3a91');
});
test('the wrapped response of the last task is refused', async () => {
  assert.equal(await login(response(forged, el('Extensions', {}, await byAcme(assertion('_a90', 'acme-eve'))))), null);
});
test('two assertions are refused in the other order too, and one inside the other', async () => {
  const signed = await byAcme(assertion('_a90', 'acme-eve'));
  assert.equal(await login(response(signed, forged)), null, 'signed first, forged second: a wrapped document is never an accident');
  assert.equal(await login(response({ ...forged, children: [...forged.children, el('Object', {}, signed)] })), null, 'the signed one hidden inside the forged one');
});
test('one assertion, and a signature that covers something else', async () => {
  const other = await byAcme(el('LogoutRequest', { ID: '_lr3' }, el('Issuer', {}, 'https://idp.acme.example/saml')));
  assert.equal(await login(response(forged, el('Extensions', {}, other))), null, 'Acme signed a logout request, not this assertion');
});
test('a signed Response around an unsigned assertion is refused', async () => {
  assert.equal(await login(await byAcme(response(assertion('_a77', 'acme-7f3a91')))), null, 'the connection requires the assertion itself to be signed');
});
test('an edited, an unsigned and a self-signed assertion are refused', async () => {
  const edited = response(await byAcme(assertion('_a77', 'acme-7f3a91')));
  all(edited, 'NameID')[0].text = 'acme-1c2d';
  assert.equal(await login(edited), null, 'edited after signing');
  assert.equal(await login(response(forged)), null, 'no signature');
  assert.equal(await login(response(await sign(forged, (await eve).privateKey))), null, 'signed with Eve\'s own key');
});
```

```ts solution
async function signedUser(doc: El, acmeKey: CryptoKey): Promise<string | null> {
  const covered = await verifySignature(doc, acmeKey);
  if (covered?.name !== 'Assertion') return null;
  if (all(doc, 'Assertion').length !== 1) return null;
  return all(covered, 'NameID')[0]?.text ?? null;
}
```

```ts wrong | Counts the assertions and still does not ask what was signed
async function signedUser(doc: El, acmeKey: CryptoKey): Promise<string | null> {
  if (!(await verifySignature(doc, acmeKey))) return null;
  const found = all(doc, 'Assertion');
  return found.length === 1 ? all(found[0], 'NameID')[0]?.text ?? null : null;
}
```

```ts wrong | Reads the signed element and lets the wrapped document pass without a sound
async function signedUser(doc: El, acmeKey: CryptoKey): Promise<string | null> {
  const covered = await verifySignature(doc, acmeKey);
  return covered?.name === 'Assertion' ? all(covered, 'NameID')[0]?.text ?? null : null;
}
```

hint: Keep the return value of `verifySignature`. It is the only element in the document that Acme vouches for.
hint: `all(covered, 'NameID')` searches inside one element. `all(doc, 'NameID')` searches everywhere.
why: The two rules catch different documents. Reading only the covered element stops the forgery, and refusing extra assertions turns the attempt into a loud failure that you can log and alert on, instead of a quiet login as Eve.

## code | line | Let Acme say who, and only who
see: authz

The login is genuine. Now decide what it means. Write two functions.

`onLogin(conn, claims, currentRole)` returns the membership after a federated login, `{ workspace, role }`, or throws:

- `claims.iss` must equal `conn.issuer` exactly.
- When there is an email, its domain must be one of `conn.domains`. Compare whole domains, and ignore upper and lower case.
- The role is the highest one that `conn.groupRoles` maps from `claims.groups`. With no mapped group it is `currentRole`, or `member` when that is `null`. Groups without a mapping are ignored.
- A mapping to `owner` throws, whoever configured it.

`mayOpen(session, workspace)` returns whether a session may see a workspace's data. `session.via` lists the connections and login methods this session has completed: `password` and `passkey` are WorkSphere's own, anything else is a connection id.

- A workspace with `ssoConnection` admits only sessions that were established through that connection.
- Any other workspace admits a session with a WorkSphere sign-in, or one through its own optional `connection`. A session that came only through another customer's connection is refused: a connection vouches for its own workspace and nothing else.

```ts setup
type Role = 'guest' | 'member' | 'admin' | 'owner';
const RANK: Role[] = ['guest', 'member', 'admin', 'owner'];
interface Connection { id: string; workspace: string; issuer: string; domains: string[]; groupRoles: Record<string, Role> }
interface Claims { iss: string; sub: string; email?: string; groups?: string[] }
```

```ts starter
function onLogin(conn: Connection, claims: Claims, currentRole: Role | null): { workspace: string; role: Role } {
  if (claims.email && !conn.domains.some((d) => claims.email!.endsWith(d))) throw new Error('email outside the verified domains');
  return { workspace: conn.workspace, role: claims.groups?.includes('admins') ? 'admin' : 'member' };
}

function mayOpen(session: { via: string[] }, workspace: { id: string; ssoConnection?: string; connection?: string }): boolean {
  return session.via.length > 0;
}
```

```ts tests
const globex: Connection = { id: 'globex', workspace: 'w_globex', issuer: 'https://login.globex.example', domains: ['globex.example'], groupRoles: {} };
const acme: Connection = { id: 'acme', workspace: 'w_acme', issuer: 'https://idp.acme.example/saml', domains: ['acme.example'], groupRoles: { 'ws-admins': 'admin', marketing: 'member' } };
const omar: Claims = { iss: 'https://login.globex.example', sub: 'g-5521', email: 'omar@globex.example' };
test('a first login makes a member of this one workspace', () => {
  assert.deepEqual(onLogin(globex, omar, null), { workspace: 'w_globex', role: 'member' });
});
test('a group with an impressive name grants nothing without a mapping', () => {
  assert.equal(onLogin(globex, { ...omar, groups: ['worksphere-admins', 'admins'] }, null).role, 'member');
  assert.equal(onLogin(globex, { ...omar, groups: ['admins'] }, 'guest').role, 'guest', 'he keeps the role he has');
});
test('a mapped group counts, and the highest one wins', () => {
  const priya = { iss: acme.issuer, sub: 'acme-1c2d', email: 'Priya@ACME.example', groups: ['marketing', 'ws-admins'] };
  assert.equal(onLogin(acme, priya, 'member').role, 'admin');
});
test('Eve\'s own tenant at the same cloud provider is refused', () => {
  assert.throws(() => onLogin(globex, { iss: 'https://login.globex.example.eve-tenant.example', sub: 'g-5521' }, null), undefined, 'the signature was valid, because all tenants share the keys; the issuer names another tenant');
});
test('a connection cannot vouch for people of another domain', () => {
  for (const email of ['dana@studio-north.example', 'x@notglobex.example', 'x@globex.example.evil.example', 'omar@globex.example@evil.example']) {
    assert.throws(() => onLogin(globex, { ...omar, email }, null), undefined, `${email} got in through Globex`);
  }
});
test('an identity provider never appoints an owner', () => {
  assert.throws(() => onLogin({ ...acme, groupRoles: { it: 'owner' } }, { iss: acme.issuer, sub: 'acme-9', groups: ['it'] }, null));
});
test('a password login opens Studio North, and not Acme', () => {
  const studio = { id: 'w_studio' };
  const w_acme = { id: 'w_acme', ssoConnection: 'acme' };
  assert.equal(mayOpen({ via: ['password'] }, studio), true);
  assert.equal(mayOpen({ via: ['password'] }, w_acme), false, 'Acme requires its own connection');
  assert.equal(mayOpen({ via: ['globex'] }, w_acme), false, 'another customer\'s connection does not count');
  assert.equal(mayOpen({ via: ['password', 'acme'] }, w_acme), true, 'Dana went through Acme on her way in');
});
test('a session that came through Acme opens Acme, and not Studio North', () => {
  const studio = { id: 'w_studio' };
  const w_acme = { id: 'w_acme', ssoConnection: 'acme' };
  assert.equal(mayOpen({ via: ['acme'] }, w_acme), true);
  assert.equal(mayOpen({ via: ['acme'] }, studio), false, 'a compromised Acme IdP would reach Dana\'s Studio North admin role');
  assert.equal(mayOpen({ via: ['acme'] }, { id: 'w_globex', connection: 'globex' }), false, 'Acme does not vouch for Globex either');
  assert.equal(mayOpen({ via: ['globex'] }, { id: 'w_globex', connection: 'globex' }), true, 'its own optional connection counts');
  assert.equal(mayOpen({ via: ['acme', 'passkey'] }, studio), true, 'Dana signed in with her passkey as well');
});
```

```ts solution
function onLogin(conn: Connection, claims: Claims, currentRole: Role | null): { workspace: string; role: Role } {
  if (claims.iss !== conn.issuer) throw new Error('unexpected issuer');
  if (claims.email) {
    const domain = claims.email.slice(claims.email.lastIndexOf('@') + 1).toLowerCase();
    if (!conn.domains.includes(domain)) throw new Error('email outside the verified domains');
  }
  const mapped = (claims.groups ?? []).filter((g) => Object.hasOwn(conn.groupRoles, g)).map((g) => conn.groupRoles[g]);
  if (mapped.includes('owner')) throw new Error('owner is never assigned by an identity provider');
  mapped.sort((a, b) => RANK.indexOf(b) - RANK.indexOf(a));
  return { workspace: conn.workspace, role: mapped[0] ?? currentRole ?? 'member' };
}

function mayOpen(session: { via: string[] }, workspace: { id: string; ssoConnection?: string; connection?: string }): boolean {
  if (workspace.ssoConnection) return session.via.includes(workspace.ssoConnection);
  return session.via.some((v) => v === 'password' || v === 'passkey' || v === workspace.connection);
}
```

```ts wrong | Trusts the provider's signature and does not look at the issuer
function onLogin(conn: Connection, claims: Claims, currentRole: Role | null): { workspace: string; role: Role } {
  if (claims.email && !conn.domains.includes(claims.email.split('@').pop()!.toLowerCase())) throw new Error('domain');
  const mapped = (claims.groups ?? []).map((g) => conn.groupRoles[g]).filter(Boolean).sort((a, b) => RANK.indexOf(b) - RANK.indexOf(a));
  if (mapped[0] === 'owner') throw new Error('owner');
  return { workspace: conn.workspace, role: mapped[0] ?? currentRole ?? 'member' };
}
function mayOpen(session: { via: string[] }, workspace: { id: string; ssoConnection?: string; connection?: string }): boolean {
  if (workspace.ssoConnection) return session.via.includes(workspace.ssoConnection);
  return session.via.some((v) => v === 'password' || v === 'passkey' || v === workspace.connection);
}
```

```ts wrong | Accepts any single sign-on for a workspace that requires its own
function onLogin(conn: Connection, claims: Claims, currentRole: Role | null): { workspace: string; role: Role } {
  if (claims.iss !== conn.issuer) throw new Error('issuer');
  if (claims.email && !conn.domains.includes(claims.email.split('@').pop()!.toLowerCase())) throw new Error('domain');
  const mapped = (claims.groups ?? []).map((g) => conn.groupRoles[g]).filter(Boolean).sort((a, b) => RANK.indexOf(b) - RANK.indexOf(a));
  if (mapped[0] === 'owner') throw new Error('owner');
  return { workspace: conn.workspace, role: mapped[0] ?? currentRole ?? 'member' };
}
function mayOpen(session: { via: string[] }, workspace: { id: string; ssoConnection?: string; connection?: string }): boolean {
  if (workspace.ssoConnection) return session.via.some((v) => v !== 'password' && v !== 'passkey');
  return session.via.some((v) => v === 'password' || v === 'passkey' || v === workspace.connection);
}
```

```ts wrong | Lets a session that came through Acme open every workspace without SSO required
function onLogin(conn: Connection, claims: Claims, currentRole: Role | null): { workspace: string; role: Role } {
  if (claims.iss !== conn.issuer) throw new Error('issuer');
  if (claims.email && !conn.domains.includes(claims.email.split('@').pop()!.toLowerCase())) throw new Error('domain');
  const mapped = (claims.groups ?? []).map((g) => conn.groupRoles[g]).filter(Boolean).sort((a, b) => RANK.indexOf(b) - RANK.indexOf(a));
  if (mapped[0] === 'owner') throw new Error('owner');
  return { workspace: conn.workspace, role: mapped[0] ?? currentRole ?? 'member' };
}
function mayOpen(session: { via: string[] }, workspace: { id: string; ssoConnection?: string; connection?: string }): boolean {
  return !workspace.ssoConnection || session.via.includes(workspace.ssoConnection);
}
```

hint: `endsWith('globex.example')` is also true for `notglobex.example`. Cut the address at the last `@` and compare the rest.
hint: Sort the mapped roles by their position in `RANK`, and take the first.
why: Count what a stolen Acme signing key would be worth now: anyone in `acme.example`, in `w_acme`, up to admin. That is bad, and it stops there. Studio North never notices, because the connection was only ever allowed to speak for Acme: it cannot create members there, and a session it vouched for cannot open it.
