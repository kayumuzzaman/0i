// Checkpoint 2: server-side sessions (Chapters 5 and 6).
import type { Ctx } from './context.ts';
import { json } from './db.ts';
import { randomToken, sha256hex } from './util.ts';

export const COOKIE = '__Host-ws_sid';
export const POLICY = {
  idleMs: 7 * 24 * 3600_000,       // ADR-002: 7 days idle
  absoluteMs: 30 * 24 * 3600_000,  // ADR-002: 30 days absolute, never extended
  touchEveryMs: 60_000,            // write the idle window at most once a minute per session
};

export type Via = 'password' | 'passkey' | 'email-link' | `conn_${string}`;

export interface Session {
  idHash: string; userId: string; createdAt: number; lastSeenAt: number;
  idleExpiresAt: number; absoluteExpiresAt: number; authTime: number;
  localAuthTime: number | null;    // the last sign-in to WorkSphere itself: a customer's sign-in does not move it
  amr: string[]; via: Via[]; csrfSecret: string;
}

interface Row {
  id_hash: string; user_id: string; created_at: number; last_seen_at: number; idle_expires_at: number;
  absolute_expires_at: number; auth_time: number; local_auth_time: number | null; amr: string; via: string; csrf_secret: string;
  revoked_at: number | null; user_status: string;
}

const toSession = (r: Row): Session => ({
  idHash: r.id_hash, userId: r.user_id, createdAt: r.created_at, lastSeenAt: r.last_seen_at,
  idleExpiresAt: r.idle_expires_at, absoluteExpiresAt: r.absolute_expires_at, authTime: r.auth_time,
  localAuthTime: r.local_auth_time,
  amr: json<string[]>(r.amr), via: json<Via[]>(r.via), csrfSecret: r.csrf_secret,
});

const isLocal = (v: Via | undefined): boolean => v !== undefined && !v.startsWith('conn_');

export interface NewSession { amr: string[]; via: Via[]; authTime?: number; localAuthTime?: number | null; userAgent?: string; absoluteExpiresAt?: number }

/** Returns the raw identifier for the cookie. Only its SHA-256 is stored. */
export function createSession(ctx: Ctx, userId: string, opts: NewSession): { id: string; session: Session } {
  const id = randomToken(32);                                              // ✓ 256 bits from the OS generator
  const now = ctx.clock.now();
  const absolute = opts.absoluteExpiresAt ?? now + POLICY.absoluteMs;
  const s: Session = {
    idHash: sha256hex(id), userId, createdAt: now, lastSeenAt: now,
    idleExpiresAt: Math.min(now + POLICY.idleMs, absolute), absoluteExpiresAt: absolute,
    authTime: opts.authTime ?? now,
    localAuthTime: opts.localAuthTime !== undefined ? opts.localAuthTime : opts.via.some(isLocal) ? (opts.authTime ?? now) : null,
    amr: opts.amr, via: opts.via, csrfSecret: randomToken(32),
  };
  ctx.db.prepare(`INSERT INTO sessions (id_hash, user_id, created_at, last_seen_at, idle_expires_at, absolute_expires_at,
                  auth_time, local_auth_time, amr, via, csrf_secret, user_agent) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(s.idHash, userId, now, now, s.idleExpiresAt, s.absoluteExpiresAt, s.authTime, s.localAuthTime,
      JSON.stringify(s.amr), JSON.stringify(s.via), s.csrfSecret, (opts.userAgent ?? '').slice(0, 200));
  return { id, session: s };
}

/** The check on every request: revoked, idle, absolute and account status, in one query. */
export function findSession(ctx: Ctx, rawId: string | undefined): Session | null {
  if (!rawId || rawId.length > 64) return null;                            // cheap rejection before any I/O
  const row = ctx.db.prepare(`SELECT s.*, u.status AS user_status FROM sessions s JOIN users u ON u.id = s.user_id
                              WHERE s.id_hash = ?`).get(sha256hex(rawId)) as Row | undefined;
  const now = ctx.clock.now();
  if (!row || row.revoked_at !== null || now >= row.idle_expires_at || now >= row.absolute_expires_at
      || row.user_status !== 'active') return null;                        // ✓ a disabled account stops on the next request
  if (now - row.last_seen_at >= POLICY.touchEveryMs) {
    const idle = Math.min(now + POLICY.idleMs, row.absolute_expires_at);   // ✓ sliding, but never past the absolute cap
    ctx.db.prepare('UPDATE sessions SET last_seen_at = ?, idle_expires_at = ? WHERE id_hash = ?').run(now, idle, row.id_hash);
    row.last_seen_at = now; row.idle_expires_at = idle;
  }
  return toSession(row);
}

export function revokeSession(ctx: Ctx, idHash: string, reason: string): void {
  ctx.db.prepare('UPDATE sessions SET revoked_at = ?, revoked_reason = ? WHERE id_hash = ? AND revoked_at IS NULL')
    .run(ctx.clock.now(), reason, idHash);
}

export function revokeAllForUser(ctx: Ctx, userId: string, reason: string, exceptHash?: string): number {
  const r = ctx.db.prepare('UPDATE sessions SET revoked_at = ?, revoked_reason = ? WHERE user_id = ? AND revoked_at IS NULL AND id_hash IS NOT ?')
    .run(ctx.clock.now(), reason, userId, exceptHash ?? null);
  return Number(r.changes);
}

/**
 * A privilege change inside a session (another sign-in completed, a step-up): new identifier,
 * old one revoked, absolute expiry kept, so that rotating never extends a session's life.
 */
export function rotateSession(ctx: Ctx, old: Session, change: { addVia?: Via; amr?: string[]; authTime?: number }): { id: string; session: Session } {
  revokeSession(ctx, old.idHash, 'rotated');
  const via = change.addVia && !old.via.includes(change.addVia) ? [...old.via, change.addVia] : old.via;
  const authTime = change.authTime ?? old.authTime;
  return createSession(ctx, old.userId, {
    amr: change.amr ?? old.amr, via, authTime, absoluteExpiresAt: old.absoluteExpiresAt,
    localAuthTime: isLocal(change.addVia) ? authTime : old.localAuthTime,  // ✓ a sign-in through a connection leaves it alone
  });
}

export const sessionCookie = (id: string): string => `${COOKIE}=${id}; Path=/; Secure; HttpOnly; SameSite=Lax`;
export const clearedSessionCookie = (): string => `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;
