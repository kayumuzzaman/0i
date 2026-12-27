// STARTER for checkpoint 4. The functions marked TODO are yours; the rest is the finished code.
// Checkpoint 4: two tenants and the cross-workspace rule (Chapter 20, "Verified domains and the SSO
// required policy"). A session established through connection X admits only workspace X. Every other
// workspace asks for the sign-in it accepts before it serves anything, and the check runs at access time.
import type { Ctx } from './context.ts';
import type { Session, Via } from './sessions.ts';

/** WorkSphere's own sign-ins. The book's Stage 9 list is password and passkey; this project adds the email link. */
export const LOCAL: Via[] = ['password', 'passkey', 'email-link'];

export interface Workspace { id: string; name: string; ssoRequired: boolean; connectionId: string | null }

export function getWorkspace(ctx: Ctx, id: string): Workspace | null {
  const r = ctx.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(id) as
    { id: string; name: string; sso_required: number; connection_id: string | null } | undefined;
  return r ? { id: r.id, name: r.name, ssoRequired: r.sso_required === 1, connectionId: r.connection_id } : null;
}

export type Admission = { admitted: true } | { admitted: false; reason: 'sso-required' | 'local-sign-in' };

/** The rule, as a pure function of what the session has completed and what the workspace accepts. */
export function admits(via: Via[], ws: Workspace): Admission {
  // ownIdp: the workspace has a connection and via includes it. local: via includes a LOCAL sign-in.
  // SSO required: only ownIdp admits. Otherwise ownIdp or local. Another customer's connection never counts.
  // Refusals: reason "sso-required" or "local-sign-in".
  throw new Error('TODO checkpoint 4: admits');
}

export function roleIn(ctx: Ctx, userId: string, workspaceId: string): string | null {
  const r = ctx.db.prepare('SELECT role FROM memberships WHERE user_id = ? AND workspace_id = ?').get(userId, workspaceId) as { role: string } | undefined;
  return r?.role ?? null;
}

export type Access =
  | { status: 200; workspace: Workspace; role: string }
  | { status: 404 }                                                        // not a member: do not reveal it exists
  | { status: 401; workspace: Workspace; reason: 'sso-required' | 'local-sign-in' }; // a member, but this session cannot open it

/** What every route under /w/:id runs first. Membership answers "may this user"; admits answers "through this session". */
export function accessWorkspace(ctx: Ctx, session: Session, workspaceId: string): Access {
  // No such workspace, or the user has no membership: { status: 404 } (the same for both).
  // A member whose session is not admitted: { status: 401, workspace, reason }. Otherwise 200 with the role.
  throw new Error('TODO checkpoint 4: accessWorkspace');
}

/** Account settings follow the same rule: a session that lists only connections cannot change how the user signs in. */
export function mayChangeSignInMethods(session: Session): boolean {
  return session.via.some((v) => LOCAL.includes(v));
}

export function addMembership(ctx: Ctx, userId: string, workspaceId: string, role: string): void {
  ctx.db.prepare('INSERT OR IGNORE INTO memberships (user_id, workspace_id, role) VALUES (?, ?, ?)').run(userId, workspaceId, role);
}

export function workspacesOf(ctx: Ctx, userId: string): { id: string; name: string; role: string }[] {
  return ctx.db.prepare(`SELECT w.id, w.name, m.role FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
                         WHERE m.user_id = ? ORDER BY w.name`).all(userId) as { id: string; name: string; role: string }[];
}
