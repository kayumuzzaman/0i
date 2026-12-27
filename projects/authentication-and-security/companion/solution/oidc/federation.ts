// Checkpoint 5: turning a verified ID token from a workspace's connection into a WorkSphere user (Chapters 20 and 21).
import type { Ctx } from '../context.ts';
import { findUserByEmail } from '../accounts.ts';
import { addMembership } from '../workspaces.ts';
import { domainOf, newId, normalizeEmail } from '../util.ts';
import type { Claims } from './jwt.ts';
import type { Connection } from './client.ts';

export class FederationError extends Error {}

/**
 * Keys the external identity on (connection, sub), never on email. Creates a member on first sign-in
 * (JIT provisioning, default role), and only in the connection's own workspace.
 * An existing local account with the same email is NOT linked automatically: Chapter 21 requires an
 * explicit link confirmation, which this project leaves out, so it refuses instead.
 */
export function onFederatedLogin(ctx: Ctx, conn: Connection, claims: Claims): string {
  const sub = String(claims.sub);
  const email = typeof claims.email === 'string' ? normalizeEmail(claims.email) : null;
  if (email && !conn.verifiedDomains.includes(domainOf(email))) {
    throw new FederationError('email outside the connection’s verified domains');                // ✓ no vouching for other companies
  }
  const linked = ctx.db.prepare('SELECT user_id FROM identities WHERE connection_id = ? AND subject = ?').get(conn.id, sub) as { user_id: string } | undefined;
  let userId = linked?.user_id;
  if (!userId) {
    if (!email) throw new FederationError('first sign-in needs an email claim');
    if (findUserByEmail(ctx, email)) throw new FederationError('an account with this email exists: link it from settings first');
    userId = newId('u');
    ctx.db.prepare('INSERT INTO users (id, email, email_verified, password_hash, created_at) VALUES (?, ?, 1, NULL, ?)')
      .run(userId, email, ctx.clock.now());
    ctx.db.prepare('INSERT INTO identities (connection_id, subject, user_id) VALUES (?, ?, ?)').run(conn.id, sub, userId);
  }
  if (conn.defaultRole === 'owner') throw new FederationError('owner is never assigned by an IdP');
  addMembership(ctx, userId, conn.workspaceId, conn.defaultRole);                                  // ✓ this connection's workspace only
  return userId;
}
