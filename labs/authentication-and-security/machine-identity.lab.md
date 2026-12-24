---
title: Give each machine only its own job
minutes: 45
goal: Pin a workload trust rule, verify a private_key_jwt assertion like the identity provider does, make the office TV poll politely, and check the job behind the scope.
---
WorkSphere's workers and the Wall on Studio North's TV need credentials of their own. Maya's first draft was one client with every scope and one secret in every environment. You will write the pieces that replace it.

The keys and signatures are real P-256 keys made in your browser. Times are in seconds.

## text | trust-rule | Pin the trust rule
see: workload-identity

The identity provider exchanges a Kubernetes service account token for a WorkSphere token when a trust rule accepts it. The rule below was written to "get the exports pod working". Fix it, so that it accepts the exports worker's token and nothing else, and gives it only its own job.

The identity provider compares `issuer`, `audience` and `subject` with the token's claims. A value that ends in `*` matches anything that starts the same way.

The cluster's issuer is `https://k8s.worksphere.example`, the identity provider is `https://id.worksphere.example`, and the exports worker runs as service account `exports` in the namespace `workers`.

```json starter
{
  "issuer": "https://k8s.worksphere.example",
  "audience": "*",
  "subject": "system:serviceaccount:*",
  "client_id": "ws-workers",
  "scopes": ["*"]
}
```

```ts tests
const rule = JSON.parse(answer);
const fits = (pattern: string, value: string) => (pattern.endsWith('*') ? value.startsWith(pattern.slice(0, -1)) : pattern === value);
const good = { iss: 'https://k8s.worksphere.example', aud: 'https://id.worksphere.example', sub: 'system:serviceaccount:workers:exports' };
const accepts = (c: typeof good) => fits(rule.issuer, c.iss) && fits(rule.audience, c.aud) && fits(rule.subject, c.sub);
test('the exports worker is accepted', () => {
  assert.ok(accepts(good), 'the rule refuses the real exports worker');
});
test('a test pod elsewhere in the cluster is not the exports worker', () => {
  assert.ok(!accepts({ ...good, sub: 'system:serviceaccount:staging:exports' }), 'another namespace was accepted');
  assert.ok(!accepts({ ...good, sub: 'system:serviceaccount:workers:cleanup' }), 'the cleanup worker was accepted');
  assert.ok(!accepts({ ...good, sub: 'system:serviceaccount:workers:exports-test' }), 'an account that only starts with the same name was accepted');
});
test('a token minted for another service cannot be replayed here', () => {
  assert.ok(!accepts({ ...good, aud: 'https://kubernetes.default.svc' }), 'any audience is accepted');
});
test('no other issuer is trusted', () => {
  assert.ok(!accepts({ ...good, iss: 'https://k8s.worksphere.example.evil.example' }), 'another issuer was accepted');
});
test('nothing in the rule is a pattern', () => {
  assert.ok(![rule.issuer, rule.audience, rule.subject].some((v) => String(v).includes('*')), 'every value in this rule can be written out in full');
});
test('the rule leads to the exports client and its one scope', () => {
  assert.equal(rule.client_id, 'ws-exports');
  assert.deepEqual(rule.scopes, ['exports:run']);
});
```

```json solution
{
  "issuer": "https://k8s.worksphere.example",
  "audience": "https://id.worksphere.example",
  "subject": "system:serviceaccount:workers:exports",
  "client_id": "ws-exports",
  "scopes": ["exports:run"]
}
```

```json wrong | Trusts every service account in the workers namespace
{
  "issuer": "https://k8s.worksphere.example",
  "audience": "https://id.worksphere.example",
  "subject": "system:serviceaccount:workers:*",
  "client_id": "ws-exports",
  "scopes": ["exports:run"]
}
```

```json wrong | Pins the subject but takes a token meant for anyone
{
  "issuer": "https://k8s.worksphere.example",
  "audience": "*",
  "subject": "system:serviceaccount:workers:exports",
  "client_id": "ws-exports",
  "scopes": ["exports:run"]
}
```

hint: A service account's `sub` is `system:serviceaccount:<namespace>:<name>`.
hint: There is no `*` anywhere in a correct rule.
why: With federation the secret is gone, and the trust rule is what stands in its place. A prefix in it quietly turns every pod that matches, including one created next year, into the exports worker.

## code | assertion | Check a client assertion
see: client-credentials

Off the cluster, a worker proves who it is with `private_key_jwt`. Write `token(form, now)` for the token endpoint. WorkSphere's transition window is over: the only audience accepted is the issuer.

Return `{ status: 401, error: 'invalid_client' }` unless **all** of this holds:

- `verify(assertion, key)` succeeds with the key registered for the assertion's `iss`;
- the header `typ` is `client-authentication+jwt`;
- `iss` and `sub` are the same, and equal `form.client_id` when that is sent;
- `aud` is exactly the string `ISSUER`;
- `exp` is in the future, and no more than 65 seconds ahead;
- `jti` is a non-empty string that this client has not used before.

Then, if `form.scope` asks for anything outside the client's `scopes`, return `{ status: 400, error: 'invalid_scope' }`. Otherwise return `{ status: 200, sub, scope }`. Without a `scope`, grant the client's whole list.

```ts setup
interface Form { grant_type: 'client_credentials'; scope?: string; client_id?: string; client_assertion: string }
type Answer = { status: 200; sub: string; scope: string } | { status: 400; error: 'invalid_scope' } | { status: 401; error: 'invalid_client' };
interface Header { alg?: string; typ?: string }
interface Claims { iss?: string; sub?: string; aud?: unknown; exp?: number; jti?: string }

const ISSUER = 'https://id.worksphere.example';
const P256 = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };
const bytes = (t: string) => new TextEncoder().encode(t);
const b64url = (b: ArrayBuffer | Uint8Array<ArrayBuffer>) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
// Reads a JWT without checking anything. null when it is not one.
function decode(jwt: string): { header: Header; claims: Claims } | null {
  try {
    const [h, p] = jwt.split('.');
    return { header: JSON.parse(unb64(h)), claims: JSON.parse(unb64(p)) };
  } catch { return null; }
}
// true only for a good ES256 signature made by this key.
async function verify(jwt: string, key: CryptoKey): Promise<boolean> {
  try {
    const [h, p, s] = jwt.split('.');
    return decode(jwt)?.header.alg === 'ES256' && await crypto.subtle.verify(P256, key, Uint8Array.from(unb64(s), (c) => c.charCodeAt(0)), bytes(`${h}.${p}`));
  } catch { return false; }
}
const clients = new Map<string, { key: CryptoKey; scopes: string[] }>();
const usedIds = new Set<string>(); // for the ids you have accepted
const newPair = () => crypto.subtle.generateKey(P256, false, ['sign', 'verify']);
const world = (async () => {
  const [exportsPair, cleanupPair, eve] = [await newPair(), await newPair(), await newPair()];
  clients.set('ws-exports', { key: exportsPair.publicKey, scopes: ['exports:run'] });
  clients.set('ws-cleanup', { key: cleanupPair.publicKey, scopes: ['cleanup:expired'] });
  return { exportsPair, cleanupPair, eve };
})();
let serial = 0;
async function assertion(pair: CryptoKeyPair, claims: object = {}, header: object = {}, now = 1_793_080_800): Promise<string> {
  const h = b64url(bytes(JSON.stringify({ alg: 'ES256', typ: 'client-authentication+jwt', ...header })));
  const p = b64url(bytes(JSON.stringify({ iss: 'ws-exports', sub: 'ws-exports', aud: ISSUER, exp: now + 60, jti: `id-${++serial}`, ...claims })));
  return `${h}.${p}.${b64url(await crypto.subtle.sign(P256, pair.privateKey, bytes(`${h}.${p}`)))}`;
}
```

```ts starter
async function token(form: Form, now: number): Promise<Answer> {
  const jwt = decode(form.client_assertion); // decoding is not verifying
  if (!jwt?.claims.sub) return { status: 401, error: 'invalid_client' };
  return { status: 200, sub: jwt.claims.sub, scope: form.scope ?? '*' };
}
```

```ts tests
const NOW = 1_793_080_800;
const send = (client_assertion: string, extra: Partial<Form> = {}) => token({ grant_type: 'client_credentials', client_assertion, ...extra }, NOW);
const refused = async (jwt: string, what: string, extra: Partial<Form> = {}) => assert.equal((await send(jwt, extra)).status, 401, what);

test('the exports worker gets exactly its scope', async () => {
  const { exportsPair } = await world;
  assert.deepEqual(await send(await assertion(exportsPair)), { status: 200, sub: 'ws-exports', scope: 'exports:run' });
});
test('only the registered key of that client will do', async () => {
  const { eve, cleanupPair } = await world;
  await refused(await assertion(eve), 'signed with a key that was never registered');
  await refused(await assertion(cleanupPair), 'the cleanup worker signed as the exports worker');
  await refused(await assertion(eve, { iss: 'ws-nobody', sub: 'ws-nobody' }), 'unknown client');
});
test('iss, sub and client_id name one client', async () => {
  const { exportsPair, cleanupPair } = await world;
  await refused(await assertion(cleanupPair, { iss: 'ws-cleanup' }), 'cleanup signed an assertion whose sub is ws-exports');
  await refused(await assertion(exportsPair), 'client_id says one client, the assertion another', { client_id: 'ws-cleanup' });
});
test('an assertion meant for someone else is refused', async () => {
  const { exportsPair } = await world;
  await refused(await assertion(exportsPair, { aud: 'https://other-idp.example' }), 'wrong audience');
  await refused(await assertion(exportsPair, { aud: [ISSUER, 'https://other-idp.example'] }), 'the issuer must be the only audience');
  await refused(await assertion(exportsPair, {}, { typ: 'JWT' }), 'wrong typ');
});
test('it lives for about a minute', async () => {
  const { exportsPair } = await world;
  await refused(await assertion(exportsPair, { exp: NOW - 1 }), 'expired');
  await refused(await assertion(exportsPair, { exp: NOW + 86_400 }), 'good for a whole day');
  await refused(await assertion(exportsPair, { exp: undefined }), 'no exp at all');
});
test('a recorded request is worthless', async () => {
  const { exportsPair } = await world;
  const jwt = await assertion(exportsPair);
  assert.equal((await send(jwt)).status, 200);
  await refused(jwt, 'the same assertion was accepted twice');
  await refused(await assertion(exportsPair, { jti: undefined }), 'no jti');
});
test('two copies arriving together get one token', async () => {
  const { exportsPair } = await world;
  const jwt = await assertion(exportsPair);
  const both = await Promise.all([send(jwt), send(jwt)]);
  assert.deepEqual(both.map((a) => a.status).sort(), [200, 401], 'check and record the jti with no await between them');
});
test('a forgery cannot use up the real worker’s jti', async () => {
  const { exportsPair, eve } = await world;
  await send(await assertion(eve, { jti: 'nightly-1' }));
  assert.equal((await send(await assertion(exportsPair, { jti: 'nightly-1' }))).status, 200, 'record a jti only after everything else passed');
});
test('two clients may use the same jti', async () => {
  const { exportsPair, cleanupPair } = await world;
  assert.equal((await send(await assertion(cleanupPair, { iss: 'ws-cleanup', sub: 'ws-cleanup', jti: 'run-1' }))).status, 200);
  assert.equal((await send(await assertion(exportsPair, { jti: 'run-1' }))).status, 200, 'an id is used up for the client that used it, or one worker could block another');
});
test('a client is never given more than its list', async () => {
  const { exportsPair } = await world;
  assert.deepEqual(await send(await assertion(exportsPair), { scope: '*' }), { status: 400, error: 'invalid_scope' });
  assert.deepEqual(await send(await assertion(exportsPair), { scope: 'exports:run cleanup:expired' }), { status: 400, error: 'invalid_scope' });
});
test('a jti that is empty or not a string is refused, and a matching client_id is fine', async () => {
  const { exportsPair } = await world;
  await refused(await assertion(exportsPair, { jti: '' }), 'an empty jti');
  await refused(await assertion(exportsPair, { jti: 7 }), 'a number as jti');
  assert.equal((await send(await assertion(exportsPair), { client_id: 'ws-exports' })).status, 200);
});
```

```ts solution
async function token(form: Form, now: number): Promise<Answer> {
  const no: Answer = { status: 401, error: 'invalid_client' };
  const jwt = decode(form.client_assertion);
  if (!jwt) return no;
  const { iss, sub, aud, exp, jti } = jwt.claims;
  const client = clients.get(iss ?? '');
  if (!iss || !client || !(await verify(form.client_assertion, client.key))) return no;
  if (jwt.header.typ !== 'client-authentication+jwt' || sub !== iss) return no;
  if (form.client_id !== undefined && form.client_id !== iss) return no;
  if (aud !== ISSUER || typeof exp !== 'number' || exp <= now || exp > now + 65) return no;
  const id = JSON.stringify([iss, jti]);
  if (typeof jti !== 'string' || !jti || usedIds.has(id)) return no;
  usedIds.add(id);
  const wanted = form.scope === undefined ? client.scopes : form.scope.split(' ');
  if (!wanted.every((s) => client.scopes.includes(s))) return { status: 400, error: 'invalid_scope' };
  return { status: 200, sub: iss, scope: wanted.join(' ') };
}
```

```ts wrong | Looks up the used ids before the slow signature check and records after it
async function token(form: Form, now: number): Promise<Answer> {
  const no: Answer = { status: 401, error: 'invalid_client' };
  const jwt = decode(form.client_assertion);
  if (!jwt) return no;
  const { iss, sub, aud, exp, jti } = jwt.claims;
  const client = clients.get(iss ?? '');
  const id = JSON.stringify([iss, jti]);
  if (typeof jti !== 'string' || !jti || usedIds.has(id)) return no;
  if (!iss || !client || !(await verify(form.client_assertion, client.key))) return no;
  if (jwt.header.typ !== 'client-authentication+jwt' || sub !== iss) return no;
  if (form.client_id !== undefined && form.client_id !== iss) return no;
  if (aud !== ISSUER || typeof exp !== 'number' || exp <= now || exp > now + 65) return no;
  usedIds.add(id);
  const wanted = form.scope === undefined ? client.scopes : form.scope.split(' ');
  if (!wanted.every((s) => client.scopes.includes(s))) return { status: 400, error: 'invalid_scope' };
  return { status: 200, sub: iss, scope: wanted.join(' ') };
}
```

```ts wrong | Remembers the ids of all clients in one heap
async function token(form: Form, now: number): Promise<Answer> {
  const no: Answer = { status: 401, error: 'invalid_client' };
  const jwt = decode(form.client_assertion);
  if (!jwt) return no;
  const { iss, sub, aud, exp, jti } = jwt.claims;
  const client = clients.get(iss ?? '');
  if (!iss || !client || !(await verify(form.client_assertion, client.key))) return no;
  if (jwt.header.typ !== 'client-authentication+jwt' || sub !== iss) return no;
  if (form.client_id !== undefined && form.client_id !== iss) return no;
  if (aud !== ISSUER || typeof exp !== 'number' || exp <= now || exp > now + 65) return no;
  const id = String(jti);
  if (typeof jti !== 'string' || !jti || usedIds.has(id)) return no;
  usedIds.add(id);
  const wanted = form.scope === undefined ? client.scopes : form.scope.split(' ');
  if (!wanted.every((s) => client.scopes.includes(s))) return { status: 400, error: 'invalid_scope' };
  return { status: 200, sub: iss, scope: wanted.join(' ') };
}
```

```ts wrong | Records the jti as soon as it sees it
async function token(form: Form, now: number): Promise<Answer> {
  const no: Answer = { status: 401, error: 'invalid_client' };
  const jwt = decode(form.client_assertion);
  if (!jwt) return no;
  const { iss, sub, aud, exp, jti } = jwt.claims;
  const id = JSON.stringify([iss, jti]);
  if (typeof jti !== 'string' || !jti || usedIds.has(id)) return no;
  usedIds.add(id);
  const client = clients.get(iss ?? '');
  if (!iss || !client || !(await verify(form.client_assertion, client.key))) return no;
  if (jwt.header.typ !== 'client-authentication+jwt' || sub !== iss) return no;
  if (form.client_id !== undefined && form.client_id !== iss) return no;
  if (aud !== ISSUER || typeof exp !== 'number' || exp <= now || exp > now + 65) return no;
  const wanted = form.scope === undefined ? client.scopes : form.scope.split(' ');
  if (!wanted.every((s) => client.scopes.includes(s))) return { status: 400, error: 'invalid_scope' };
  return { status: 200, sub: iss, scope: wanted.join(' ') };
}
```

hint: Look the key up by `iss`, but believe nothing in the claims until `verify` has returned true.
hint: `usedIds.has(id)` and `usedIds.add(id)` belong together, after the last `await`, so that a second copy of the request cannot slip between them.
hint: `aud !== ISSUER` also refuses an array, because an array is never equal to a string.
why: A recorded `client_secret_basic` request is the credential itself. A recorded assertion is dead: it has been used, it expires within a minute, and it names one server. Each of those is a check you had to write.

## code | poll | Poll like a well-behaved TV
see: device-grant

The Wall shows its user code and waits. Write `waitForApproval(codes, post, sleep)`.

- Wait `codes.interval` seconds before every poll, or 5 when the server sent none.
- `authorization_pending`: carry on.
- `slow_down`: add 5 seconds to the interval, for this and every later wait.
- Tokens: return `'approved'`. `access_denied` or `expired_token`: return that error at once.
- Never poll after `codes.expires_in` seconds of waiting have passed: return `'expired_token'`.

```ts setup
interface Codes { device_code: string; user_code: string; expires_in: number; interval?: number }
type Reply = { access_token: string } | { error: 'authorization_pending' | 'slow_down' | 'access_denied' | 'expired_token' };
type Outcome = 'approved' | 'access_denied' | 'expired_token';

// A pretend server and clock. `script` says what it answers, poll by poll; the last answer repeats.
function server(script: Reply[]) {
  const waits: number[] = [];
  let clock = 0;
  let polls = 0;
  const polledAt: number[] = [];
  return {
    waits, polledAt,
    sleep: async (seconds: number) => { waits.push(seconds); clock += seconds; },
    post: async (deviceCode: string): Promise<Reply> => {
      polls += 1;
      if (polls > 300) throw new Error('300 polls: this loop never stops');
      polledAt.push(clock);
      return script[Math.min(polls, script.length) - 1];
    },
  };
}
const pending: Reply = { error: 'authorization_pending' };
const codes: Codes = { device_code: 'EXAMPLE-device-code', user_code: 'BKDW-QTZM', expires_in: 600 };
```

```ts starter
async function waitForApproval(codes: Codes, post: (deviceCode: string) => Promise<Reply>, sleep: (seconds: number) => Promise<void>): Promise<Outcome> {
  while (true) {
    const reply = await post(codes.device_code);
    if ('access_token' in reply) return 'approved';
    await sleep(1);
  }
}
```

```ts tests
test('it waits 5 seconds when the server names no interval', async () => {
  const s = server([pending, pending, { access_token: 'EXAMPLE' }]);
  assert.equal(await waitForApproval(codes, s.post, s.sleep), 'approved');
  assert.deepEqual(s.waits, [5, 5, 5]);
});
test('slow_down lasts', async () => {
  const s = server([pending, { error: 'slow_down' }, pending, { error: 'slow_down' }, { access_token: 'EXAMPLE' }]);
  await waitForApproval({ ...codes, interval: 3 }, s.post, s.sleep);
  assert.deepEqual(s.waits, [3, 3, 8, 8, 13], 'each slow_down adds 5 seconds to every later wait');
});
test('a refusal ends the polling', async () => {
  const s = server([pending, { error: 'access_denied' }, { access_token: 'EXAMPLE' }]);
  assert.equal(await waitForApproval(codes, s.post, s.sleep), 'access_denied');
  assert.equal(s.polledAt.length, 2, 'polls');
});
test('an expired code ends the polling', async () => {
  const s = server([{ error: 'expired_token' }]);
  assert.equal(await waitForApproval(codes, s.post, s.sleep), 'expired_token');
  assert.equal(s.polledAt.length, 1, 'polls');
});
test('it gives up by itself when the code must have expired', async () => {
  const s = server([pending]);
  assert.equal(await waitForApproval(codes, s.post, s.sleep), 'expired_token');
  assert.ok(Math.max(...s.polledAt) <= 600, 'it polled after expires_in had passed');
  assert.ok(Math.max(...s.polledAt) >= 590, 'it gave up long before the code expired');
});
```

```ts solution
async function waitForApproval(codes: Codes, post: (deviceCode: string) => Promise<Reply>, sleep: (seconds: number) => Promise<void>): Promise<Outcome> {
  let interval = codes.interval ?? 5;
  for (let waited = interval; waited <= codes.expires_in; waited += interval) {
    await sleep(interval);
    const reply = await post(codes.device_code);
    if ('access_token' in reply) return 'approved';
    if (reply.error === 'slow_down') interval += 5;
    else if (reply.error !== 'authorization_pending') return reply.error;
  }
  return 'expired_token';
}
```

```ts wrong | Waits longer once after slow_down and then goes back
async function waitForApproval(codes: Codes, post: (deviceCode: string) => Promise<Reply>, sleep: (seconds: number) => Promise<void>): Promise<Outcome> {
  const interval = codes.interval ?? 5;
  let extra = 0;
  for (let waited = 0; waited + interval + extra <= codes.expires_in; ) {
    await sleep(interval + extra);
    waited += interval + extra;
    extra = 0;
    const reply = await post(codes.device_code);
    if ('access_token' in reply) return 'approved';
    if (reply.error === 'slow_down') extra = 5;
    else if (reply.error !== 'authorization_pending') return reply.error;
  }
  return 'expired_token';
}
```

```ts wrong | Treats a refusal like a pending answer
async function waitForApproval(codes: Codes, post: (deviceCode: string) => Promise<Reply>, sleep: (seconds: number) => Promise<void>): Promise<Outcome> {
  let interval = codes.interval ?? 5;
  for (let waited = interval; waited <= codes.expires_in; waited += interval) {
    await sleep(interval);
    const reply = await post(codes.device_code);
    if ('access_token' in reply) return 'approved';
    if (reply.error === 'slow_down') interval += 5;
  }
  return 'expired_token';
}
```

hint: Keep `interval` in a variable that you change, not in `codes`.
hint: Count the seconds you have waited, and stop before the next wait would take you past `expires_in`.
why: A TV that ignores `slow_down` or keeps polling a denied code is a load problem for the identity provider today, and a client that nobody can tell apart from an attack.

## code | job | The scope does not choose the workspace
see: least-privilege

`ws-exports` calls `POST /v1/workspaces/{workspaceId}/exports/{jobId}/run`. The token is already validated. Write `runExport(token, workspaceId, jobId)`:

- `403` when the token's scope does not include `exports:run`;
- `404` when there is no such job **in that workspace**;
- `409` when the job is not `pending`;
- otherwise mark it `running` and return `202`.

```ts setup
interface Token { sub: string; scope: string }
interface Job { id: string; workspaceId: string; status: 'pending' | 'running' | 'done' }
const jobs = new Map<string, Job>();
function reset() {
  jobs.clear();
  jobs.set('x_88', { id: 'x_88', workspaceId: 'w_acme', status: 'pending' });
  jobs.set('x_89', { id: 'x_89', workspaceId: 'w_acme', status: 'done' });
}
const worker: Token = { sub: 'ws-exports', scope: 'exports:run' };
```

```ts starter
function runExport(token: Token, workspaceId: string, jobId: string): 202 | 403 | 404 | 409 {
  if (!token.scope.includes('exports:run')) return 403;
  return 202; // "it has the scope"
}
```

```ts tests
test('the queued job of that workspace runs once', () => {
  reset();
  assert.equal(runExport(worker, 'w_acme', 'x_88'), 202);
  assert.equal(jobs.get('x_88')?.status, 'running');
  assert.equal(runExport(worker, 'w_acme', 'x_88'), 409, 'the same job was started twice');
});
test('nobody asked for an export of Globex', () => {
  reset();
  assert.equal(runExport(worker, 'w_globex', 'x_88'), 404, 'a job of one workspace ran under the URL of another');
  assert.equal(jobs.get('x_88')?.status, 'pending');
});
test('a job that does not exist cannot be run', () => {
  reset();
  assert.equal(runExport(worker, 'w_acme', 'x_404'), 404);
});
test('a finished job stays finished', () => {
  reset();
  assert.equal(runExport(worker, 'w_acme', 'x_89'), 409);
});
test('another worker’s scope opens nothing', () => {
  reset();
  assert.equal(runExport({ sub: 'ws-cleanup', scope: 'cleanup:expired' }, 'w_acme', 'x_88'), 403);
  assert.equal(runExport({ sub: 'ws-other', scope: 'exports:run-report' }, 'w_acme', 'x_88'), 403, 'compare whole scope names');
});
```

```ts solution
function runExport(token: Token, workspaceId: string, jobId: string): 202 | 403 | 404 | 409 {
  if (!token.scope.split(' ').includes('exports:run')) return 403;
  const job = jobs.get(jobId);
  if (!job || job.workspaceId !== workspaceId) return 404;
  if (job.status !== 'pending') return 409;
  job.status = 'running';
  return 202;
}
```

```ts wrong | Finds the job by id and never compares the workspace
function runExport(token: Token, workspaceId: string, jobId: string): 202 | 403 | 404 | 409 {
  if (!token.scope.split(' ').includes('exports:run')) return 403;
  const job = jobs.get(jobId);
  if (!job) return 404;
  if (job.status !== 'pending') return 409;
  job.status = 'running';
  return 202;
}
```

```ts wrong | Looks for the scope as a piece of text
function runExport(token: Token, workspaceId: string, jobId: string): 202 | 403 | 404 | 409 {
  if (!token.scope.includes('exports:run')) return 403;
  const job = jobs.get(jobId);
  if (!job || job.workspaceId !== workspaceId) return 404;
  if (job.status !== 'pending') return 409;
  job.status = 'running';
  return 202;
}
```

hint: Compare `job.workspaceId` with the workspace in the URL before you say anything else about the job.
hint: `token.scope.split(' ').includes('exports:run')`
why: A Client Credentials token says "this is the exports worker" and nothing about whose data it may touch. The job record that an admin's request created is what says that.
