// STARTER for checkpoint 2. The functions marked TODO are yours; the rest is the finished code.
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
  // A 32-byte random identifier (randomToken). Store only sha256hex(id) as id_hash, with idle and
  // absolute expiry from POLICY (idle never past absolute) and a new csrf secret. localAuthTime is the one given,
  // or else the sign-in time when via holds a local method, or else null. Return the raw id and the Session.
  throw new Error('TODO checkpoint 2: createSession');
}

/** The check on every request: revoked, idle, absolute and account status, in one query. */
export function findSession(ctx: Ctx, rawId: string | undefined): Session | null {
  // Refuse a missing value or one longer than 64 characters before touching the database.
  // Look up by sha256hex(rawId), joined with the user's status. Refuse revoked, idle-expired, absolute-expired
  // and disabled-account sessions. Slide the idle window (at most once per POLICY.touchEveryMs, never past absolute).
  throw new Error('TODO checkpoint 2: findSession');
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
  // Revoke the old session and create a new one for the same user: add change.addVia to via if new,
  // take amr and authTime from change when given, and KEEP the old absoluteExpiresAt. localAuthTime moves
  // only when addVia is a local method.
  throw new Error('TODO checkpoint 2: rotateSession');
}

export const sessionCookie = (id: string): string => `${COOKIE}=${id}; Path=/; Secure; HttpOnly; SameSite=Lax`;
export const clearedSessionCookie = (): string => `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;
