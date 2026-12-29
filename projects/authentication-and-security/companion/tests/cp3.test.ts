// Checkpoint 3: email verification, password reset, magic links and email change.
// Run: node --test tests/cp3.test.ts   (WS_IMPL=work to test your copy)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Browser, hidden, load, makeCtx, startApp } from './helpers.ts';

const E = await load<typeof import('../solution/email-links.ts')>('email-links.ts');
const O = await load<typeof import('../solution/outbox.ts')>('outbox.ts');
const S = await load<typeof import('../solution/sessions.ts')>('sessions.ts');
const acc = await load<typeof import('../solution/accounts.ts')>('accounts.ts');
const PASS = 'EXAMPLE tidal lantern orchard';
const NEW_PASS = 'EXAMPLE quiet heron at dusk';
const tokenOf = (link: string | null) => new URL(String(link)).searchParams.get('token') as string;

async function withDana() {
  const env = await makeCtx();
  const r = await acc.signUp(env.ctx, 'dana@studio-north.example', PASS);
  if (!r.ok) throw new Error('sign-up failed');
  return { ...env, userId: r.userId };
}

test('a token is stored as a hash, works once, and expires', async () => {
  const { ctx, clock, userId, cleanup } = await withDana();
  const token = E.issueToken(ctx, userId, 'reset', 'dana@studio-north.example');
  assert.match(token, /^[\w-]{43}$/, '256 random bits as base64url');
  const rows = JSON.stringify(ctx.db.prepare('SELECT * FROM email_tokens').all());
  assert.ok(!rows.includes(token), 'the raw token is in the table');
  assert.ok(rows.includes(createHash('sha256').update(token).digest('hex')), 'the table should hold its SHA-256');
  assert.equal(E.consumeToken(ctx, token, 'verify'), null, 'a reset token is not a verification token');
  assert.ok(E.consumeToken(ctx, token, 'reset'), 'first use');
  assert.equal(E.consumeToken(ctx, token, 'reset'), null, 'second use');
  const late = E.issueToken(ctx, userId, 'reset', 'dana@studio-north.example');
  clock.tick(E.TTL_MS.reset);
  assert.equal(E.consumeToken(ctx, late, 'reset'), null, 'at the moment it expires');
  cleanup();
});

test('a newer link cancels the older one', async () => {
  const { ctx, userId, cleanup } = await withDana();
  const first = E.issueToken(ctx, userId, 'reset', 'dana@studio-north.example');
  const second = E.issueToken(ctx, userId, 'reset', 'dana@studio-north.example');
  assert.equal(E.consumeToken(ctx, first, 'reset'), null, 'the first link still works after a second was sent');
  assert.ok(E.consumeToken(ctx, second, 'reset'));
  cleanup();
});

test('reset requests answer the same for every address, and only real accounts get mail', async () => {
  const { ctx, cleanup } = await withDana();
  const known = E.requestPasswordReset(ctx, 'dana@studio-north.example');
  const unknown = E.requestPasswordReset(ctx, 'nobody@studio-north.example');
  assert.equal(known, unknown, 'the response must not reveal which addresses have accounts');
  const mail = O.readOutbox(ctx.outboxPath).filter((m) => m.subject.includes('Reset'));
  assert.deepEqual(mail.map((m) => m.to), ['dana@studio-north.example']);
  assert.ok(O.linkIn(mail[0], ctx.origin)?.startsWith(`${ctx.origin}/reset?token=`), 'the link is built from the configured origin');
  cleanup();
});

test('reset mail is rate limited per address', async () => {
  const { ctx, clock, cleanup } = await withDana();
  for (let i = 0; i < 5; i += 1) E.requestPasswordReset(ctx, 'dana@studio-north.example');
  const count = () => O.readOutbox(ctx.outboxPath).filter((m) => m.subject.includes('Reset')).length;
  assert.equal(count(), E.SENDS_PER_HOUR, 'five requests in a row');
  clock.tick(3600_000);
  E.requestPasswordReset(ctx, 'dana@studio-north.example');
  assert.equal(count(), E.SENDS_PER_HOUR + 1, 'an hour later');
  cleanup();
});

test('a reset sets the password, ends every session and tells the owner; a weak choice keeps the link alive', async () => {
  const { ctx, userId, cleanup } = await withDana();
  const live = S.createSession(ctx, userId, { amr: ['pwd'], via: ['password'] });
  E.requestPasswordReset(ctx, 'dana@studio-north.example');
  const token = tokenOf(O.linkIn(O.readOutbox(ctx.outboxPath).at(-1) as never, ctx.origin));
  const weak = await E.resetPassword(ctx, token, 'short');
  assert.equal(weak.ok, false);
  const done = await E.resetPassword(ctx, token, NEW_PASS);
  assert.equal(done.ok, true, 'the link must survive a password the policy refused');
  assert.equal((await acc.passwordLogin(ctx, 'dana@studio-north.example', NEW_PASS)).ok, true);
  assert.equal((await acc.passwordLogin(ctx, 'dana@studio-north.example', PASS)).ok, false, 'the old password');
  assert.equal(S.findSession(ctx, live.id), null, 'a reset must end existing sessions');
  assert.ok(O.readOutbox(ctx.outboxPath).some((m) => /password was changed/i.test(m.subject)), 'a notice to the owner');
  assert.equal((await E.resetPassword(ctx, token, 'EXAMPLE yet another passphrase')).ok, false, 'the link works once');
  cleanup();
});

test('over HTTP: opening a link never uses it; only the button does', async () => {
  const { ctx, cleanup } = await makeCtx();
  const app = await startApp(ctx);
  try {
    const b = new Browser();
    await b.request(`${app.origin}/signup`, { form: { email: 'omar@globex.example', password: PASS } });
    const link = O.linkIn(O.readOutbox(ctx.outboxPath).find((m) => m.subject.includes('Confirm')) as never, app.origin) as string;
    const scanner = new Browser();
    assert.equal((await scanner.request(link)).status, 200, 'a mail scanner opens the link');
    const page = await b.request(link);
    assert.equal(page.status, 200, 'the link must still work after a GET');
    assert.equal(page.headers.get('referrer-policy'), 'no-referrer', 'pages that carry a token send no Referer');
    const ok = await b.request(`${app.origin}/verify`, { form: { token: hidden(page.body, 'token') } });
    assert.equal(ok.status, 200);
    assert.equal(acc.findUserByEmail(ctx, 'omar@globex.example')?.email_verified, 1);
    assert.equal((await b.request(`${app.origin}/verify`, { form: { token: hidden(page.body, 'token') } })).status, 400, 'second use');

    await b.request(`${app.origin}/signup`, { form: { email: 'omar@globex.example', password: 'EXAMPLE someone else typing' } });
    assert.ok(O.readOutbox(ctx.outboxPath).some((m) => m.subject.includes('already have')), 'a second sign-up tells the owner instead');
  } finally { await app.close(); cleanup(); }
});

test('magic links: single use, 10 minutes, and only for confirmed addresses', async () => {
  const { ctx, clock, userId, cleanup } = await withDana();
  E.requestMagicLink(ctx, 'dana@studio-north.example');
  assert.equal(O.readOutbox(ctx.outboxPath).filter((m) => m.subject.includes('sign-in link')).length, 0, 'unconfirmed address');
  ctx.db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(userId);
  E.requestMagicLink(ctx, 'dana@studio-north.example');
  const token = tokenOf(O.linkIn(O.readOutbox(ctx.outboxPath).at(-1) as never, ctx.origin));
  const r = E.signInWithMagicLink(ctx, token);
  assert.equal(r?.userId, userId);
  assert.deepEqual(S.findSession(ctx, r?.id)?.via, ['email-link']);
  assert.equal(E.signInWithMagicLink(ctx, token), null, 'second use');
  E.requestMagicLink(ctx, 'dana@studio-north.example');
  const late = tokenOf(O.linkIn(O.readOutbox(ctx.outboxPath).at(-1) as never, ctx.origin));
  clock.tick(10 * 60_000);
  assert.equal(E.signInWithMagicLink(ctx, late), null, 'after 10 minutes');
  cleanup();
});

test('email change: confirmation goes to the new address, a notice to the old one, and old links die', async () => {
  const { ctx, userId, cleanup } = await withDana();
  const live = S.createSession(ctx, userId, { amr: ['pwd'], via: ['password'] });
  const pendingReset = E.issueToken(ctx, userId, 'reset', 'dana@studio-north.example');
  assert.equal(E.requestEmailChange(ctx, userId, 'dana@acme-freelance.example'), null);
  const box = O.readOutbox(ctx.outboxPath);
  const confirm = box.find((m) => m.to === 'dana@acme-freelance.example');
  assert.ok(confirm, 'the confirmation goes to the new address');
  assert.ok(box.some((m) => m.to === 'dana@studio-north.example' && /about to change/.test(m.subject)), 'the old address is told');
  assert.equal(acc.findUserByEmail(ctx, 'dana@studio-north.example')?.id, userId, 'nothing changes before confirmation');
  assert.equal(E.confirmEmailChange(ctx, tokenOf(O.linkIn(confirm, ctx.origin))), true);
  assert.equal(acc.findUserByEmail(ctx, 'dana@acme-freelance.example')?.id, userId);
  assert.equal(E.consumeToken(ctx, pendingReset, 'reset'), null, 'a reset link sent to the old address must stop working');
  assert.equal(S.findSession(ctx, live.id), null, 'sessions end when the sign-in address changes');
  cleanup();
});

test('a reset cancels every other link of the account, also a pending change of address', async () => {
  const { ctx, userId, cleanup } = await withDana();
  ctx.db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(userId);
  // An attacker inside Dana's session asks to move the account to their own inbox. Dana sees the notice and resets.
  assert.equal(E.requestEmailChange(ctx, userId, 'mallory@evil.example'), null);
  const change = tokenOf(O.linkIn(O.readOutbox(ctx.outboxPath).find((m) => m.to === 'mallory@evil.example') as never, ctx.origin));
  E.requestMagicLink(ctx, 'dana@studio-north.example');
  const magic = tokenOf(O.linkIn(O.readOutbox(ctx.outboxPath).at(-1) as never, ctx.origin));
  E.requestPasswordReset(ctx, 'dana@studio-north.example');
  const reset = tokenOf(O.linkIn(O.readOutbox(ctx.outboxPath).at(-1) as never, ctx.origin));
  assert.equal((await E.resetPassword(ctx, reset, NEW_PASS)).ok, true);

  assert.equal(E.confirmEmailChange(ctx, change), false, 'the link in the attacker’s inbox must be dead');
  assert.equal(acc.findUserByEmail(ctx, 'dana@studio-north.example')?.id, userId, 'the account keeps its address');
  assert.equal(E.signInWithMagicLink(ctx, magic), null, 'a sign-in link sent before the reset dies too');
  cleanup();
});
