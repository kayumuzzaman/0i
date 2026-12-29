// Checkpoint 3: links that arrive by email (the chapter "Links that arrive by email").
// Every link carries a random token. The table stores only its SHA-256, the token expires, it works once,
// and a newer link for the same purpose cancels the older one.
import type { Ctx } from './context.ts';
import { findUser, findUserByEmail, setPassword } from './accounts.ts';
import { sendEmail } from './outbox.ts';
import { policyProblem } from './passwords.ts';
import { createSession, revokeAllForUser } from './sessions.ts';
import { normalizeEmail, randomToken, sha256hex } from './util.ts';

export type Purpose = 'verify' | 'reset' | 'magic' | 'email-change';

export const TTL_MS: Record<Purpose, number> = {
  verify: 24 * 3600_000,       // proves an inbox; low value to an attacker, and people read mail late
  reset: 30 * 60_000,          // replaces the password: short
  magic: 10 * 60_000,          // is a sign-in: shortest
  'email-change': 3600_000,    // moves the account to a new inbox
};
export const SENDS_PER_HOUR = 3; // per purpose and address

/** The same words whether or not an account exists. */
export const RESET_REQUESTED = 'If an account exists for that address, we have sent a link to reset its password.';

export interface TokenRow {
  token_hash: string; user_id: string; purpose: Purpose; sent_to: string; new_email: string | null;
  created_at: number; expires_at: number; used_at: number | null;
}

/** Creates a token, stores its hash and cancels older unused tokens for the same user and purpose. */
export function issueToken(ctx: Ctx, userId: string, purpose: Purpose, sentTo: string, newEmail: string | null = null): string {
  const token = randomToken(32);                                           // ✓ 256 bits, unguessable
  const now = ctx.clock.now();
  ctx.db.prepare('UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND purpose = ? AND used_at IS NULL')
    .run(now, userId, purpose);                                            // ✓ only the newest link works
  ctx.db.prepare(`INSERT INTO email_tokens (token_hash, user_id, purpose, sent_to, new_email, created_at, expires_at)
                  VALUES (?,?,?,?,?,?,?)`)
    .run(sha256hex(token), userId, purpose, sentTo, newEmail, now, now + TTL_MS[purpose]); // ✓ hash only
  return token;
}

/** Looks a token up without using it: for showing the form a link opens. */
export function peekToken(ctx: Ctx, token: unknown, purpose: Purpose): TokenRow | null {
  if (typeof token !== 'string' || token.length > 64) return null;
  const row = ctx.db.prepare('SELECT * FROM email_tokens WHERE token_hash = ? AND purpose = ?').get(sha256hex(token), purpose) as TokenRow | undefined;
  if (!row || row.used_at !== null || ctx.clock.now() >= row.expires_at) return null;
  return row;
}

/** Uses a token, once. The UPDATE is the check: two requests racing with the same token cannot both win. */
export function consumeToken(ctx: Ctx, token: unknown, purpose: Purpose): TokenRow | null {
  if (typeof token !== 'string' || token.length > 64) return null;
  const now = ctx.clock.now();
  const row = ctx.db.prepare(`UPDATE email_tokens SET used_at = ?
                              WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?
                              RETURNING *`).get(now, sha256hex(token), purpose, now) as TokenRow | undefined;
  return row ?? null;
}

/** At most SENDS_PER_HOUR emails per purpose and address. Records the send when it allows it. */
export function allowSend(ctx: Ctx, key: string): boolean {
  const now = ctx.clock.now();
  ctx.db.prepare('DELETE FROM send_log WHERE at <= ?').run(now - 3600_000);
  const { n } = ctx.db.prepare('SELECT COUNT(*) AS n FROM send_log WHERE key = ?').get(key) as { n: number };
  if (n >= SENDS_PER_HOUR) return false;
  ctx.db.prepare('INSERT INTO send_log (key, at) VALUES (?, ?)').run(key, now);
  return true;
}

// The link is built from configuration (ctx.origin), never from the request's Host header.
const link = (ctx: Ctx, path: string, token: string) => `${ctx.origin}${path}?token=${token}`;

// ---------------------------------------------------------------- verification

export function sendVerification(ctx: Ctx, userId: string): void {
  const user = findUser(ctx, userId);
  if (!user || user.email_verified || !allowSend(ctx, `verify:${user.email}`)) return;
  const token = issueToken(ctx, user.id, 'verify', user.email);
  sendEmail(ctx, { to: user.email, subject: 'Confirm your email address',
    text: `Open this link to confirm your address for WorkSphere:\n${link(ctx, '/verify', token)}\nIt works once, for 24 hours.` });
}

/** Sign-up for an address that already has an account: tell the owner, change nothing. */
export function sendAlreadyRegistered(ctx: Ctx, userId: string): void {
  const user = findUser(ctx, userId);
  if (!user || !allowSend(ctx, `exists:${user.email}`)) return;
  sendEmail(ctx, { to: user.email, subject: 'You already have a WorkSphere account',
    text: `Someone tried to sign up with this address. If it was you, sign in at ${ctx.origin}/login or reset your password at ${ctx.origin}/forgot.` });
}

export function confirmEmail(ctx: Ctx, token: unknown): boolean {
  const row = consumeToken(ctx, token, 'verify');
  if (!row) return false;
  const user = findUser(ctx, row.user_id);
  if (!user || user.email !== row.sent_to) return false;                   // the address changed since: the link proves nothing now
  ctx.db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(row.user_id);
  return true;
}

// ---------------------------------------------------------------- password reset

/** Always returns RESET_REQUESTED. Sends a link only when the account exists and the rate limit allows. */
export function requestPasswordReset(ctx: Ctx, emailInput: string): string {
  const email = normalizeEmail(emailInput);
  const user = findUserByEmail(ctx, email);
  if (user && user.status === 'active' && allowSend(ctx, `reset:${email}`)) {
    const token = issueToken(ctx, user.id, 'reset', email);
    sendEmail(ctx, { to: email, subject: 'Reset your WorkSphere password',
      text: `Open this link to choose a new password:\n${link(ctx, '/reset', token)}\nIt works once, for 30 minutes. If you did not ask for this, ignore this email.` });
  }
  return RESET_REQUESTED;                                                  // ✓ no account enumeration
}

export type ResetResult = { ok: true; userId: string } | { ok: false; problem: string };

/** Checks the new password before using the token, so a weak choice does not burn the link. */
export async function resetPassword(ctx: Ctx, token: unknown, newPassword: string): Promise<ResetResult> {
  const peek = peekToken(ctx, token, 'reset');
  if (!peek) return { ok: false, problem: 'This link has expired or has already been used. Ask for a new one.' };
  const problem = policyProblem(newPassword, [peek.sent_to.split('@')[0], 'worksphere']);
  if (problem) return { ok: false, problem };
  const row = consumeToken(ctx, token, 'reset');                           // ✓ single use, atomically
  if (!row) return { ok: false, problem: 'This link has expired or has already been used. Ask for a new one.' };
  await setPassword(ctx, row.user_id, newPassword);
  ctx.db.prepare('UPDATE users SET email_verified = 1 WHERE id = ? AND email = ?').run(row.user_id, row.sent_to); // the inbox was proved
  ctx.db.prepare('UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(ctx.clock.now(), row.user_id); // ✓ every other link dies: an address change an attacker asked for, a sign-in link
  revokeAllForUser(ctx, row.user_id, 'password-reset');                    // ✓ a reset ends every session (ADR-002)
  sendEmail(ctx, { to: row.sent_to, subject: 'Your WorkSphere password was changed',
    text: 'Your password was just reset and every signed-in device was signed out. If this was not you, reset it again and contact support.' });
  return { ok: true, userId: row.user_id };                                // the caller sends the user to sign in: no automatic login
}

// ---------------------------------------------------------------- magic links

export const MAGIC_REQUESTED = 'If an account exists for that address, we have sent a sign-in link.';

export function requestMagicLink(ctx: Ctx, emailInput: string): string {
  const email = normalizeEmail(emailInput);
  const user = findUserByEmail(ctx, email);
  if (user && user.status === 'active' && user.email_verified && allowSend(ctx, `magic:${email}`)) {
    const token = issueToken(ctx, user.id, 'magic', email);
    sendEmail(ctx, { to: email, subject: 'Your WorkSphere sign-in link',
      text: `Open this link to sign in:\n${link(ctx, '/magic', token)}\nIt works once, for 10 minutes, on any device.` });
  }
  return MAGIC_REQUESTED;
}

/** Uses a magic link and creates a session. Revoked or disabled accounts get nothing. */
export function signInWithMagicLink(ctx: Ctx, token: unknown, userAgent = ''): { id: string; userId: string } | null {
  const row = consumeToken(ctx, token, 'magic');
  if (!row) return null;
  const user = findUser(ctx, row.user_id);
  if (!user || user.status !== 'active' || user.email !== row.sent_to) return null;
  // No registered amr value means "email link"; the session records how it was made in via instead.
  const { id } = createSession(ctx, user.id, { amr: [], via: ['email-link'], userAgent });
  return { id, userId: user.id };
}

// ---------------------------------------------------------------- email change

/** Sends a confirmation to the NEW address and a notice to the OLD one. The caller requires a recent sign-in. */
export function requestEmailChange(ctx: Ctx, userId: string, newEmailInput: string): string | null {
  const newEmail = normalizeEmail(newEmailInput);
  const user = findUser(ctx, userId);
  if (!user) return 'no such user';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail)) return 'enter an email address';
  if (newEmail === user.email) return 'that is already your address';
  if (!allowSend(ctx, `email-change:${user.id}`)) return 'too many requests; try again later';
  // Taken addresses get the same flow: the confirmation fails later, so this form is no enumeration oracle.
  const token = issueToken(ctx, user.id, 'email-change', newEmail, newEmail);
  sendEmail(ctx, { to: newEmail, subject: 'Confirm your new WorkSphere address',
    text: `Open this link to make this your sign-in address:\n${link(ctx, '/email/confirm', token)}\nIt works once, for 1 hour.` });
  sendEmail(ctx, { to: user.email, subject: 'Your WorkSphere address is about to change',
    text: `Someone asked to change your sign-in address to ${newEmail.replace(/@.*/, '@…')}. If this was not you, reset your password now.` });
  return null;
}

export function confirmEmailChange(ctx: Ctx, token: unknown): boolean {
  const row = consumeToken(ctx, token, 'email-change');
  if (!row || !row.new_email) return false;
  const user = findUser(ctx, row.user_id);
  if (!user || findUserByEmail(ctx, row.new_email)) return false;          // the address was taken meanwhile
  ctx.db.prepare('UPDATE users SET email = ?, email_verified = 1 WHERE id = ?').run(row.new_email, row.user_id);
  ctx.db.prepare('UPDATE email_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(ctx.clock.now(), row.user_id); // ✓ links sent to the old address die
  revokeAllForUser(ctx, row.user_id, 'email-changed');
  sendEmail(ctx, { to: user.email, subject: 'Your WorkSphere address was changed',
    text: 'Your sign-in address was changed and every signed-in device was signed out. If this was not you, contact support.' });
  return true;
}
