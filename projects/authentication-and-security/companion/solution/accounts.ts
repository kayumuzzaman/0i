// Checkpoint 1: sign-up and password login.
import type { Ctx } from './context.ts';
import { hashPassword, needsRehash, policyProblem, verifyPassword } from './passwords.ts';
import { newId, normalizeEmail, randomToken } from './util.ts';

export const MAX_CONSECUTIVE_FAILURES = 100; // SP 800-63B-4: no more than 100 consecutive failures on one account

export interface UserRow {
  id: string; email: string; email_verified: number; password_hash: string | null;
  status: string; failed_logins: number; webauthn_handle: string | null; created_at: number;
}

export function findUserByEmail(ctx: Ctx, email: string): UserRow | undefined {
  return ctx.db.prepare('SELECT * FROM users WHERE email = ?').get(normalizeEmail(email)) as UserRow | undefined;
}
export function findUser(ctx: Ctx, id: string): UserRow | undefined {
  return ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}

export type SignUpResult =
  | { ok: false; problem: string }
  | { ok: true; created: true; userId: string }
  | { ok: true; created: false; userId: string };   // the address already has an account: nothing changes

/**
 * Creates an account with a hashed password. An address that already has an account is left alone,
 * and the caller shows the same "check your email" page in both cases (account enumeration, Chapter 4).
 */
export async function signUp(ctx: Ctx, emailInput: string, password: string): Promise<SignUpResult> {
  const email = normalizeEmail(emailInput);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) return { ok: false, problem: 'enter an email address' };
  const problem = policyProblem(password, [email.split('@')[0], 'worksphere']);
  if (problem) return { ok: false, problem };
  const hash = await hashPassword(password);                                 // ✓ before the lookup, so both cases take as long
  const existing = findUserByEmail(ctx, email);
  if (existing) return { ok: true, created: false, userId: existing.id };   // ✓ never overwrite an existing password
  const id = newId('u');
  ctx.db.prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)').run(id, email, hash, ctx.clock.now());
  return { ok: true, created: true, userId: id };
}

// A real hash of a random value. Unknown emails are checked against it, so that "no such account"
// takes as long as "wrong password".
let dummy: Promise<string> | null = null;
const dummyHash = () => (dummy ??= hashPassword(`dummy-${randomToken()}-not-a-password`));

export type LoginResult = { ok: true; userId: string } | { ok: false; reason: 'invalid' | 'locked' };

export async function passwordLogin(ctx: Ctx, emailInput: string, password: string): Promise<LoginResult> {
  const user = findUserByEmail(ctx, emailInput);
  if (user && user.failed_logins >= MAX_CONSECUTIVE_FAILURES) return { ok: false, reason: 'locked' }; // ✓ before any hashing
  if (!user || !user.password_hash) {
    await verifyPassword(await dummyHash(), password);                       // ✓ same cost as a real check
    return { ok: false, reason: 'invalid' };
  }
  const ok = await verifyPassword(user.password_hash, password);
  if (!ok) {
    ctx.db.prepare('UPDATE users SET failed_logins = failed_logins + 1 WHERE id = ?').run(user.id);
    return { ok: false, reason: 'invalid' };
  }
  if (user.status !== 'active') return { ok: false, reason: 'invalid' };     // same answer: no status oracle
  ctx.db.prepare('UPDATE users SET failed_logins = 0 WHERE id = ?').run(user.id);
  if (needsRehash(user.password_hash)) {                                     // ✓ upgrade while the plain text is in memory
    const fresh = await hashPassword(password);
    ctx.db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?').run(fresh, user.id, user.password_hash);
  }
  return { ok: true, userId: user.id };
}

/** Sets a new password (after a reset link, Checkpoint 3). The caller has already checked the policy. */
export async function setPassword(ctx: Ctx, userId: string, password: string): Promise<void> {
  const hash = await hashPassword(password);
  ctx.db.prepare('UPDATE users SET password_hash = ?, failed_logins = 0 WHERE id = ?').run(hash, userId);
}
