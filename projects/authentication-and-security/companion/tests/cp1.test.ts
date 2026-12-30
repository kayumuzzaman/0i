// Checkpoint 1: sign-up and password login with the book's hashing parameters.
// Run: node --test tests/cp1.test.ts   (WS_IMPL=work to test your copy)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Browser, load, makeCtx, startApp } from './helpers.ts';

const pw = await load<typeof import('../solution/passwords.ts')>('passwords.ts');
const acc = await load<typeof import('../solution/accounts.ts')>('accounts.ts');
const PASS = 'EXAMPLE tidal lantern orchard';

test('a hash is a PHC string with scrypt N=2^17, r=8, p=1 and its own 16-byte salt', async () => {
  const a = await pw.hashPassword(PASS);
  const b = await pw.hashPassword(PASS);
  const m = /^\$scrypt\$ln=17,r=8,p=1\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(a);
  assert.ok(m, `expected $scrypt$ln=17,r=8,p=1$<salt>$<hash>, got ${a}`);
  assert.equal(Buffer.from(m[1], 'base64').length, 16, 'salt bytes');
  assert.notEqual(a, b, 'two hashes of the same password must differ (random salt)');
});

test('verification accepts the password and nothing else', async () => {
  const h = await pw.hashPassword(PASS);
  assert.equal(await pw.verifyPassword(h, PASS), true);
  assert.equal(await pw.verifyPassword(h, `${PASS} `), false, 'one extra space');
  assert.equal(await pw.verifyPassword('not-a-hash', PASS), false, 'a malformed stored value');
});

test('verification uses the parameters stored in the row, and weaker rows need a rehash', async () => {
  const old = await pw.hashPassword(PASS, { ln: 14, r: 8, p: 1 });
  assert.equal(await pw.verifyPassword(old, PASS), true, 'an old row must still verify with its own parameters');
  assert.equal(pw.needsRehash(old), true, 'ln=14 is below the current setting');
  assert.equal(pw.needsRehash(await pw.hashPassword(PASS)), false);
});

test('Unicode is normalized and long passwords are refused, never cut', async () => {
  const composed = 'EXAMPLE café terrace window'.normalize('NFC');
  const h = await pw.hashPassword(composed);
  assert.equal(await pw.verifyPassword(h, composed.normalize('NFD')), true, 'NFD form of the same text');
  const long = 'x'.repeat(pw.MAX_LENGTH + 1);
  await assert.rejects(pw.hashPassword(long), /too long/, 'a password over the maximum must be refused');
  assert.equal(await pw.verifyPassword(h, long), false);
});

test('the policy follows SP 800-63B-4: length and a blocklist, no composition rules', () => {
  assert.match(pw.policyProblem('fourteen chars') ?? '', /15/, '14 characters');
  assert.equal(pw.policyProblem('fifteen letters'), null, '15 lowercase letters and a space are fine');
  assert.ok(pw.policyProblem('passwordpassword'), 'a blocklisted password');
  assert.ok(pw.policyProblem('worksphere12345', ['worksphere']), 'built around the service name');
  assert.ok(pw.policyProblem('dana.kessler.2026!', ['dana.kessler']), 'built around the email');
});

test('sign-up stores a hash, and a second sign-up for the same address changes nothing', async () => {
  const { ctx, cleanup } = await makeCtx();
  const r = await acc.signUp(ctx, 'Dana@Studio-North.example', PASS);
  assert.ok(r.ok && r.created);
  const row = acc.findUserByEmail(ctx, 'dana@studio-north.example');
  assert.ok(row?.password_hash?.startsWith('$scrypt$'), 'the stored value is a hash');
  assert.ok(!JSON.stringify(row).includes(PASS), 'the password itself is not stored');
  const again = await acc.signUp(ctx, 'dana@studio-north.example', 'EXAMPLE another long passphrase');
  assert.ok(again.ok && !again.created, 'reported as existing, so the caller can send "you already have an account"');
  assert.equal(acc.findUserByEmail(ctx, 'dana@studio-north.example')?.password_hash, row?.password_hash, 'the password must not change');
  assert.equal((await acc.signUp(ctx, 'omar@globex.example', 'short')).ok, false, 'a short password is refused');
  cleanup();
});

test('sign-up takes as long for a known address as for a new one', async () => {
  const { ctx, cleanup } = await makeCtx();
  const time = async (email: string) => { const t = performance.now(); await acc.signUp(ctx, email, PASS); return performance.now() - t; };
  const fresh = await time('dana@studio-north.example');
  const known = await time('dana@studio-north.example');
  // The page is the same for both, so the time must not tell them apart either. Hashing is nearly all of it.
  assert.ok(known > fresh / 3, `new address ${fresh.toFixed(0)} ms, known address ${known.toFixed(0)} ms`);
  cleanup();
});

test('login: right password, wrong password and unknown email', async () => {
  const { ctx, cleanup } = await makeCtx();
  await acc.signUp(ctx, 'dana@studio-north.example', PASS);
  assert.equal((await acc.passwordLogin(ctx, 'DANA@studio-north.example ', PASS)).ok, true, 'email is normalized');
  assert.deepEqual(await acc.passwordLogin(ctx, 'dana@studio-north.example', 'EXAMPLE wrong passphrase here'), { ok: false, reason: 'invalid' });
  assert.deepEqual(await acc.passwordLogin(ctx, 'nobody@studio-north.example', PASS), { ok: false, reason: 'invalid' }, 'same answer for an unknown email');
  cleanup();
});

test('an unknown email costs a real hash, so timing does not reveal which accounts exist', async () => {
  const { ctx, cleanup } = await makeCtx();
  await acc.signUp(ctx, 'dana@studio-north.example', PASS);
  await acc.passwordLogin(ctx, 'warmup@studio-north.example', PASS);       // the dummy hash is made once
  let t = performance.now();
  await acc.passwordLogin(ctx, 'dana@studio-north.example', 'EXAMPLE wrong passphrase here');
  const known = performance.now() - t;
  t = performance.now();
  await acc.passwordLogin(ctx, 'nobody@studio-north.example', 'EXAMPLE wrong passphrase here');
  const unknown = performance.now() - t;
  assert.ok(unknown > known * 0.5, `unknown email answered in ${unknown.toFixed(0)} ms, known in ${known.toFixed(0)} ms`);
  cleanup();
});

test('login upgrades a row hashed with weaker parameters', async () => {
  const { ctx, cleanup } = await makeCtx();
  await acc.signUp(ctx, 'omar@globex.example', PASS);
  ctx.db.prepare('UPDATE users SET password_hash = ? WHERE email = ?').run(await pw.hashPassword(PASS, { ln: 14, r: 8, p: 1 }), 'omar@globex.example');
  assert.equal((await acc.passwordLogin(ctx, 'omar@globex.example', PASS)).ok, true);
  assert.match(acc.findUserByEmail(ctx, 'omar@globex.example')?.password_hash ?? '', /^\$scrypt\$ln=17,/, 'rehashed at login');
  cleanup();
});

test('the 100th consecutive failure stops password login, before any hashing; success resets the count', async () => {
  const { ctx, cleanup } = await makeCtx();
  await acc.signUp(ctx, 'priya@acme.example', PASS);
  await acc.passwordLogin(ctx, 'priya@acme.example', 'EXAMPLE wrong passphrase here');
  assert.equal(acc.findUserByEmail(ctx, 'priya@acme.example')?.failed_logins, 1, 'a failure is counted');
  await acc.passwordLogin(ctx, 'priya@acme.example', PASS);
  assert.equal(acc.findUserByEmail(ctx, 'priya@acme.example')?.failed_logins, 0, 'success resets the count');
  ctx.db.prepare('UPDATE users SET failed_logins = 99 WHERE email = ?').run('priya@acme.example');
  await acc.passwordLogin(ctx, 'priya@acme.example', 'EXAMPLE wrong passphrase here');
  const t = performance.now();
  assert.deepEqual(await acc.passwordLogin(ctx, 'priya@acme.example', PASS), { ok: false, reason: 'locked' }, 'even the right password');
  assert.ok(performance.now() - t < 100, 'a locked account is refused without computing a hash');
  cleanup();
});

test('a paused account and an address without an account get the same answer', async () => {
  const { ctx, cleanup } = await makeCtx();
  await acc.signUp(ctx, 'priya@acme.example', PASS);
  ctx.db.prepare('UPDATE users SET failed_logins = 100').run();
  const app = await startApp(ctx);
  try {
    const answer = async (email: string) => {
      const r = await new Browser().request(`${app.origin}/login`, { form: { email, password: 'EXAMPLE wrong passphrase here' } });
      return [r.status, r.body.replace(/nonce="[^"]*"/g, '')];
    };
    assert.deepEqual(await answer('priya@acme.example'), await answer('nobody@acme.example'), 'the page must not say which address has an account');
  } finally { await app.close(); cleanup(); }
});
