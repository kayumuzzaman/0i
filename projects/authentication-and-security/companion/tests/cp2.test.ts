// Checkpoint 2: server-side sessions with idle and absolute expiry, hashed identifiers and CSRF protection.
// Run: node --test tests/cp2.test.ts   (WS_IMPL=work to test your copy)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Browser, load, makeCtx, startApp } from './helpers.ts';

const S = await load<typeof import('../solution/sessions.ts')>('sessions.ts');
const C = await load<typeof import('../solution/csrf.ts')>('csrf.ts');
const acc = await load<typeof import('../solution/accounts.ts')>('accounts.ts');
const DAY = 24 * 3600_000;
const PASS = 'EXAMPLE tidal lantern orchard';

async function withUser() {
  const env = await makeCtx();
  env.ctx.db.prepare("INSERT INTO users (id, email, created_at) VALUES ('u_42', 'dana@studio-north.example', 0)").run();
  return env;
}

test('a new identifier is 256 random bits, and the table holds only its SHA-256', async () => {
  const { ctx, cleanup } = await withUser();
  const { id } = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['password'] });
  assert.match(id, /^[\w-]{43}$/, '32 bytes are 43 characters of base64url');
  const rows = JSON.stringify(ctx.db.prepare('SELECT * FROM sessions').all());
  assert.ok(!rows.includes(id), 'the raw identifier is in the sessions table');
  assert.ok(rows.includes(createHash('sha256').update(id).digest('hex')), 'expected the SHA-256 (hex) as the key');
  const ids = new Set(Array.from({ length: 50 }, () => S.createSession(ctx, 'u_42', { amr: [], via: ['password'] }).id));
  assert.equal(ids.size, 50, 'identifiers repeat');
  cleanup();
});

test('lookup: the cookie value works, a value copied from the table does not, revoked ones do not', async () => {
  const { ctx, cleanup } = await withUser();
  const { id, session } = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['password'] });
  assert.equal(S.findSession(ctx, id)?.userId, 'u_42');
  assert.equal(S.findSession(ctx, session.idHash), null, 'a hash from a leaked table must not work as a cookie');
  assert.equal(S.findSession(ctx, 'x'.repeat(5000)), null);
  S.revokeSession(ctx, session.idHash, 'logout');
  assert.equal(S.findSession(ctx, id), null, 'after logout');
  cleanup();
});

test('idle timeout: 7 days without a request ends the session; activity slides the window', async () => {
  const { ctx, clock, cleanup } = await withUser();
  const { id } = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['password'] });
  clock.tick(6 * DAY);
  assert.ok(S.findSession(ctx, id), 'still alive after 6 idle days');
  clock.tick(6 * DAY);
  assert.ok(S.findSession(ctx, id), 'the request at day 6 moved the idle window');
  clock.tick(7 * DAY);
  assert.equal(S.findSession(ctx, id), null, '7 idle days');
  cleanup();
});

test('absolute timeout: 30 days after login the session ends, however active', async () => {
  const { ctx, clock, cleanup } = await withUser();
  const { id } = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['password'] });
  for (let day = 1; day < 30; day += 1) { clock.tick(DAY); assert.ok(S.findSession(ctx, id), `day ${day}`); }
  clock.tick(DAY);
  assert.equal(S.findSession(ctx, id), null, 'day 30, after a request every day');
  cleanup();
});

test('disabling the account stops its sessions on the next request', async () => {
  const { ctx, cleanup } = await withUser();
  const { id } = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['password'] });
  ctx.db.prepare("UPDATE users SET status = 'disabled' WHERE id = 'u_42'").run();
  assert.equal(S.findSession(ctx, id), null);
  cleanup();
});

test('rotation gives a new identifier, kills the old one and never extends the absolute expiry', async () => {
  const { ctx, clock, cleanup } = await withUser();
  const first = S.createSession(ctx, 'u_42', { amr: ['pwd'], via: ['password'] });
  clock.tick(DAY);
  const next = S.rotateSession(ctx, first.session, { addVia: 'conn_acme' });
  assert.notEqual(next.id, first.id);
  assert.equal(S.findSession(ctx, first.id), null, 'the old identifier still works');
  const s = S.findSession(ctx, next.id);
  assert.equal(s?.absoluteExpiresAt, first.session.absoluteExpiresAt, 'absolute expiry changed');
  assert.deepEqual(s?.via, ['password', 'conn_acme']);
  cleanup();
});

test('"sign out everywhere else" keeps only the current session', async () => {
  const { ctx, cleanup } = await withUser();
  const a = S.createSession(ctx, 'u_42', { amr: [], via: ['password'] });
  const b = S.createSession(ctx, 'u_42', { amr: [], via: ['password'] });
  assert.equal(S.revokeAllForUser(ctx, 'u_42', 'test', a.session.idHash), 1);
  assert.ok(S.findSession(ctx, a.id));
  assert.equal(S.findSession(ctx, b.id), null);
  cleanup();
});

test('cross-site checks: Fetch Metadata first, Origin when it is missing, refuse when both are missing', () => {
  const origin = 'https://app.worksphere.example';
  assert.equal(C.crossSiteProblem('GET', { 'sec-fetch-site': 'cross-site' }, origin), null, 'GET changes nothing, so it passes');
  assert.equal(C.crossSiteProblem('POST', { 'sec-fetch-site': 'same-origin' }, origin), null);
  assert.ok(C.crossSiteProblem('POST', { 'sec-fetch-site': 'cross-site' }, origin), 'a form on evil.example');
  assert.ok(C.crossSiteProblem('POST', { 'sec-fetch-site': 'same-site', origin: 'https://www.worksphere.example' }, origin), 'the marketing site is same-site but not same-origin');
  assert.equal(C.crossSiteProblem('POST', { origin }, origin), null, 'an older browser that sends Origin');
  assert.ok(C.crossSiteProblem('POST', { origin: 'https://evil.example' }, origin));
  assert.ok(C.crossSiteProblem('POST', {}, origin), 'no signal at all');
});

test('form tokens are tied to the session secret', () => {
  const t = C.formToken('secret-A');
  assert.equal(C.formTokenOk('secret-A', t), true);
  assert.equal(C.formTokenOk('secret-B', t), false, "another session's token");
  assert.equal(C.formTokenOk('secret-A', undefined), false);
  assert.equal(C.formTokenOk('secret-A', `${t}x`), false);
});

test('over HTTP: the cookie, fixation at login, login CSRF and logout', async () => {
  const { ctx, cleanup } = await makeCtx();
  const app = await startApp(ctx);
  const host = new URL(app.origin).host;
  await acc.signUp(ctx, 'dana@studio-north.example', PASS);
  await acc.signUp(ctx, 'eve@mallory.example', 'EXAMPLE eve owns this passphrase');
  try {
    const eve = new Browser();
    await eve.request(`${app.origin}/login`, { form: { email: 'eve@mallory.example', password: 'EXAMPLE eve owns this passphrase' } });
    const planted = eve.cookie(host, S.COOKIE) as string;
    const dana = new Browser();
    dana.plant(host, S.COOKIE, planted);                                  // Eve plants her identifier in Dana's browser

    const r = await dana.request(`${app.origin}/login`, { form: { email: 'dana@studio-north.example', password: PASS, returnTo: '/' } });
    assert.equal(r.status, 303);
    const line = r.setCookies.find((c) => c.startsWith(`${S.COOKIE}=`)) ?? '';
    for (const attr of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Lax']) assert.ok(line.includes(attr), `Set-Cookie lacks ${attr}: ${line}`);
    assert.ok(!/domain=|max-age=|expires=/i.test(line), `no Domain and no lifetime: ${line}`);
    assert.notEqual(dana.cookie(host, S.COOKIE), planted, 'login must issue a new identifier');
    assert.equal(S.findSession(ctx, planted), null, 'the planted identifier must stop working');
    assert.equal((await dana.request(`${app.origin}/`)).status, 200);

    const csrf = await new Browser().request(`${app.origin}/login`, { form: { email: 'eve@mallory.example', password: 'EXAMPLE eve owns this passphrase' }, site: 'cross-site' });
    assert.equal(csrf.status, 403, 'a login form posted from another site (login CSRF)');
    assert.equal(csrf.setCookies.length, 0);

    const noToken = await dana.request(`${app.origin}/logout`, { form: {} });
    assert.equal(noToken.status, 403, 'logout without the form token');
    const home = await dana.request(`${app.origin}/`);
    const token = /name="csrf" value="([^"]+)"/.exec(home.body)?.[1] ?? '';
    const sid = dana.cookie(host, S.COOKIE);
    const out = await dana.request(`${app.origin}/logout`, { form: { csrf: token } });
    assert.equal(out.status, 303);
    assert.equal(S.findSession(ctx, sid), null, 'logout must end the session on the server');
  } finally { await app.close(); cleanup(); }
});
