// Checkpoint 4: two tenants, and a session made through a connection admits only its workspace.
// Run: node --test tests/cp4.test.ts   (WS_IMPL=work to test your copy)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Browser, load, makeCtx, startApp } from './helpers.ts';

const W = await load<typeof import('../solution/workspaces.ts')>('workspaces.ts');
const S = await load<typeof import('../solution/sessions.ts')>('sessions.ts');
const acc = await load<typeof import('../solution/accounts.ts')>('accounts.ts');
const PASS = 'EXAMPLE tidal lantern orchard';

const studio = { id: 'w_studio', name: 'Studio North', ssoRequired: false, connectionId: null };
const acme = { id: 'w_acme', name: 'Acme', ssoRequired: true, connectionId: 'conn_acme' };
const globex = { id: 'w_globex', name: 'Globex', ssoRequired: true, connectionId: 'conn_globex' };
const optional = { id: 'w_orbit', name: 'Orbit Studio', ssoRequired: false, connectionId: 'conn_orbit' };

test('the book’s test: a session through Acme opens Acme only', () => {
  assert.deepEqual(W.admits(['conn_acme'], acme), { admitted: true });
  assert.deepEqual(W.admits(['conn_acme'], studio), { admitted: false, reason: 'local-sign-in' }, 'Studio North must ask for a WorkSphere sign-in');
  assert.deepEqual(W.admits(['conn_acme'], globex), { admitted: false, reason: 'sso-required' }, "another customer's connection never counts");
});

test('adding a password sign-in admits Studio North and still refuses Globex', () => {
  assert.equal(W.admits(['conn_acme', 'password'], studio).admitted, true);
  assert.equal(W.admits(['conn_acme', 'password'], globex).admitted, false);
  assert.equal(W.admits(['password', 'passkey'], acme).admitted, false, 'SSO required: a password is not enough');
});

test('a workspace with an optional connection accepts its own connection or a WorkSphere sign-in', () => {
  assert.equal(W.admits(['conn_orbit'], optional).admitted, true);
  assert.equal(W.admits(['passkey'], optional).admitted, true);
  assert.equal(W.admits(['conn_acme'], optional).admitted, false);
  assert.equal(W.admits([], studio).admitted, false, 'an empty via list admits nothing');
});

test('membership decides "may", admission decides "through this session"', async () => {
  const { ctx, cleanup } = await makeCtx();
  ctx.db.prepare("INSERT INTO users (id, email, created_at) VALUES ('u_42', 'dana@studio-north.example', 0), ('u_91', 'eve@mallory.example', 0)").run();
  W.addMembership(ctx, 'u_42', 'w_studio', 'admin');
  W.addMembership(ctx, 'u_42', 'w_acme', 'member');
  const viaAcme = S.createSession(ctx, 'u_42', { amr: [], via: ['conn_acme'] }).session;
  assert.equal(W.accessWorkspace(ctx, viaAcme, 'w_acme').status, 200);
  assert.deepEqual(W.accessWorkspace(ctx, viaAcme, 'w_studio'), { status: 401, workspace: W.getWorkspace(ctx, 'w_studio'), reason: 'local-sign-in' });
  const eve = S.createSession(ctx, 'u_91', { amr: ['pwd'], via: ['password'] }).session;
  assert.deepEqual(W.accessWorkspace(ctx, eve, 'w_studio'), { status: 404 }, 'not a member: 404, and no hint that it exists');
  assert.deepEqual(W.accessWorkspace(ctx, eve, 'w_nope'), { status: 404 }, 'the same answer for a workspace that does not exist');
  assert.equal(W.mayChangeSignInMethods(viaAcme), false, 'a connection-only session cannot add a password or change the email');
  cleanup();
});

test('over HTTP: a password session opens Studio North and is sent to Acme’s IdP for Acme', async () => {
  const { ctx, cleanup } = await makeCtx();
  const app = await startApp(ctx);
  try {
    const r = await acc.signUp(ctx, 'dana@studio-north.example', PASS);
    if (!r.ok) throw new Error('sign-up');
    W.addMembership(ctx, r.userId, 'w_studio', 'admin');
    W.addMembership(ctx, r.userId, 'w_acme', 'member');
    const b = new Browser();
    await b.request(`${app.origin}/login`, { form: { email: 'dana@studio-north.example', password: PASS } });
    assert.equal((await b.request(`${app.origin}/w/w_studio`)).status, 200);
    const toAcme = await b.request(`${app.origin}/w/w_acme`);
    assert.equal(toAcme.status, 303);
    assert.equal(new URL(String(toAcme.location)).pathname, '/auth/start/conn_acme', 'SSO required: sign in through Acme first');
    assert.equal((await b.request(`${app.origin}/w/w_other`)).status, 404);
  } finally { await app.close(); cleanup(); }
});
