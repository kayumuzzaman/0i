// Checkpoint 6: the server side of WebAuthn registration and authentication (Chapter 30).
// Teaching code that follows the verification procedures of Web Authentication Level 3 (sections 7.1 and 7.2),
// for ES256 credentials and "none" attestation only. In production use a maintained library, such as
// @simplewebauthn/server, which the book's chapter shows.
import { createHash, createPublicKey, verify } from 'node:crypto';
import type { Ctx } from '../context.ts';
import { sendEmail } from '../outbox.ts';
import { findUser } from '../accounts.ts';
import type { Session } from '../sessions.ts';
import { mayChangeSignInMethods } from '../workspaces.ts';
import { randomToken, sameText, sha256hex } from '../util.ts';
import * as cbor from './cbor.ts';
import type { Cbor } from './cbor.ts';

export type EcJwk = { kty: 'EC'; crv: 'P-256'; x: string; y: string };   // a type, not an interface, so it fits node's JsonWebKey
export class WebAuthnError extends Error {}

const fromB64url = (s: unknown, what: string): Buffer => {
  if (typeof s !== 'string' || !/^[\w-]*$/.test(s)) throw new WebAuthnError(`${what}: not base64url`);
  return Buffer.from(s, 'base64url');
};
// The bytes come from the client, so CBOR that cannot be read is a refused ceremony, not a server fault.
const orRefuse = <T>(decode: () => T): T => {
  try { return decode(); } catch (err) { throw new WebAuthnError(err instanceof Error ? err.message : 'CBOR'); }
};
const decodeCbor = (bytes: Uint8Array, offset = 0) => orRefuse(() => cbor.decodeCbor(bytes, offset));
const decodeCborAll = (bytes: Uint8Array) => orRefuse(() => cbor.decodeCborAll(bytes));
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest();

export const FLAGS = { UP: 0x01, UV: 0x04, BE: 0x08, BS: 0x10, AT: 0x40, ED: 0x80 } as const;

export interface AuthData {
  rpIdHash: Buffer; flags: number; signCount: number;
  attested?: { aaguid: Buffer; credentialId: Buffer; publicKey: Map<Cbor, Cbor> };
}

/** The authenticator data layout: rpIdHash (32) | flags (1) | signCount (4, big-endian) | attested data | extensions. */
export function parseAuthData(buf: Buffer): AuthData {
  if (buf.length < 37) throw new WebAuthnError('authenticatorData: too short');
  const out: AuthData = { rpIdHash: buf.subarray(0, 32), flags: buf[32], signCount: buf.readUInt32BE(33) };
  let pos = 37;
  if (out.flags & FLAGS.AT) {
    if (buf.length < pos + 18) throw new WebAuthnError('authenticatorData: truncated attested data');
    const aaguid = buf.subarray(pos, pos + 16); pos += 16;
    const idLen = buf.readUInt16BE(pos); pos += 2;
    if (idLen > 1023 || buf.length < pos + idLen) throw new WebAuthnError('authenticatorData: bad credential ID length');
    const credentialId = buf.subarray(pos, pos + idLen); pos += idLen;
    const key = decodeCbor(buf, pos);
    if (!(key.value instanceof Map)) throw new WebAuthnError('authenticatorData: public key is not a COSE map');
    pos = key.end;
    out.attested = { aaguid, credentialId, publicKey: key.value };
  }
  if (out.flags & FLAGS.ED) pos = decodeCbor(buf, pos).end;                // extensions: parsed past, not used
  if (pos !== buf.length) throw new WebAuthnError('authenticatorData: trailing bytes');
  return out;
}

/** COSE_Key (RFC 9052/9053) for ES256: kty 2 (EC2), alg -7, crv 1 (P-256), x and y of 32 bytes each. */
export function coseToJwk(key: Map<Cbor, Cbor>): EcJwk {
  const x = key.get(-2);
  const y = key.get(-3);
  if (key.get(1) !== 2 || key.get(3) !== -7 || key.get(-1) !== 1) throw new WebAuthnError('public key: only ES256 on P-256 is allowed');
  if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) throw new WebAuthnError('public key: bad coordinates');
  const jwk: EcJwk = { kty: 'EC', crv: 'P-256', x: Buffer.from(x).toString('base64url'), y: Buffer.from(y).toString('base64url') };
  try { createPublicKey({ key: jwk, format: 'jwk' }); } catch { throw new WebAuthnError('public key: not a point on P-256'); }
  return jwk;
}

interface ClientData { type: string; challenge: string; origin: string; crossOrigin?: boolean; topOrigin?: string }

function checkClientData(raw: Buffer, type: 'webauthn.create' | 'webauthn.get', challenge: string, origin: string): void {
  let c: ClientData;
  try { c = JSON.parse(raw.toString('utf8')) as ClientData; } catch { throw new WebAuthnError('clientDataJSON: not JSON'); }
  if (typeof c !== 'object' || c === null) throw new WebAuthnError('clientDataJSON: not an object');
  if (c.type !== type) throw new WebAuthnError(`clientDataJSON: type is ${c.type}`);
  if (typeof c.challenge !== 'string' || !sameText(c.challenge, challenge)) throw new WebAuthnError('clientDataJSON: challenge');
  if (c.origin !== origin) throw new WebAuthnError(`clientDataJSON: origin is ${c.origin}`);   // ✓ the browser wrote this, not the page
  if (c.crossOrigin === true || c.topOrigin !== undefined) throw new WebAuthnError('clientDataJSON: cross-origin ceremony');
}

function checkFlags(a: AuthData, rpId: string): void {
  if (!a.rpIdHash.equals(sha256(Buffer.from(rpId)))) throw new WebAuthnError('authenticatorData: rpIdHash');    // ✓ scoped to our RP ID
  if (!(a.flags & FLAGS.UP)) throw new WebAuthnError('authenticatorData: user not present');
  if (!(a.flags & FLAGS.UV)) throw new WebAuthnError('authenticatorData: user not verified');                     // ✓ UV required
  if (a.flags & FLAGS.BS && !(a.flags & FLAGS.BE)) throw new WebAuthnError('authenticatorData: BS without BE');
}

export interface RegistrationResponseJSON {
  id: string; rawId: string; type: string;
  response: { clientDataJSON: string; attestationObject: string };
}
export interface VerifiedRegistration {
  credentialId: string; publicKeyJwk: EcJwk; counter: number; backupEligible: boolean; backedUp: boolean; aaguid: string;
}

export function verifyRegistrationResponse(r: RegistrationResponseJSON, expected: { challenge: string; origin: string; rpId: string }): VerifiedRegistration {
  if (r.type !== 'public-key') throw new WebAuthnError('type');
  checkClientData(fromB64url(r.response?.clientDataJSON, 'clientDataJSON'), 'webauthn.create', expected.challenge, expected.origin);
  const att = decodeCborAll(fromB64url(r.response.attestationObject, 'attestationObject'));
  if (!(att instanceof Map)) throw new WebAuthnError('attestationObject: not a map');
  if (att.get('fmt') !== 'none') throw new WebAuthnError(`attestation format ${String(att.get('fmt'))} is not accepted`);
  const stmt = att.get('attStmt');
  if (!(stmt instanceof Map) || stmt.size !== 0) throw new WebAuthnError('attestation: none must have an empty statement');
  const authData = att.get('authData');
  if (!(authData instanceof Uint8Array)) throw new WebAuthnError('attestationObject: no authData');
  const a = parseAuthData(Buffer.from(authData));
  checkFlags(a, expected.rpId);
  if (!a.attested) throw new WebAuthnError('authenticatorData: no attested credential data');
  const credentialId = a.attested.credentialId.toString('base64url');
  if (credentialId !== r.rawId || r.id !== r.rawId) throw new WebAuthnError('credential ID does not match');
  return {
    credentialId, publicKeyJwk: coseToJwk(a.attested.publicKey), counter: a.signCount,
    backupEligible: (a.flags & FLAGS.BE) !== 0, backedUp: (a.flags & FLAGS.BS) !== 0, aaguid: a.attested.aaguid.toString('hex'),
  };
}

export interface AuthenticationResponseJSON {
  id: string; rawId: string; type: string;
  response: { clientDataJSON: string; authenticatorData: string; signature: string; userHandle?: string | null };
}
export interface StoredCredential { id: string; publicKeyJwk: EcJwk; counter: number; backupEligible: boolean }
export interface VerifiedAuthentication { newCounter: number; backedUp: boolean; possibleClone: boolean; userHandle: string | null }

export function verifyAuthenticationResponse(r: AuthenticationResponseJSON, expected: { challenge: string; origin: string; rpId: string }, cred: StoredCredential): VerifiedAuthentication {
  if (r.type !== 'public-key' || r.id !== cred.id || r.rawId !== cred.id) throw new WebAuthnError('credential');
  const clientDataJSON = fromB64url(r.response?.clientDataJSON, 'clientDataJSON');
  checkClientData(clientDataJSON, 'webauthn.get', expected.challenge, expected.origin);
  const authData = fromB64url(r.response.authenticatorData, 'authenticatorData');
  const a = parseAuthData(authData);
  checkFlags(a, expected.rpId);
  if (((a.flags & FLAGS.BE) !== 0) !== cred.backupEligible) throw new WebAuthnError('authenticatorData: BE changed');
  const signed = Buffer.concat([authData, sha256(clientDataJSON)]);                                             // ✓ what the authenticator signed
  const key = createPublicKey({ key: cred.publicKeyJwk, format: 'jwk' });
  if (!verify('sha256', signed, key, fromB64url(r.response.signature, 'signature'))) throw new WebAuthnError('signature');  // DER-encoded ECDSA
  const possibleClone = (cred.counter > 0 || a.signCount > 0) && a.signCount <= cred.counter;
  return { newCounter: Math.max(cred.counter, a.signCount), backedUp: (a.flags & FLAGS.BS) !== 0, possibleClone, userHandle: r.response.userHandle ?? null };
}

// ---------------------------------------------------------------- ceremonies with the database

export const CHALLENGE_TTL_MS = 5 * 60_000;
export const RECENT_AUTH_MS = 5 * 60_000;   // adding or removing an authenticator needs a sign-in in the last five minutes

/** A passkey is a way to sign in to every workspace, so the rule for sign-in methods (checkpoint 4) applies to it. */
function requireOwnRecentSignIn(ctx: Ctx, session: Session): void {
  if (!mayChangeSignInMethods(session)) throw new WebAuthnError('sign in to WorkSphere itself first');   // ✓ a customer's identity provider cannot leave a key behind
  if (ctx.clock.now() - (session.localAuthTime ?? 0) > RECENT_AUTH_MS) throw new WebAuthnError('sign in again before changing passkeys');
}

function takeChallenge(ctx: Ctx, key: string, purpose: string): { challenge: string; user_id: string | null } | null {
  const row = ctx.db.prepare('DELETE FROM webauthn_challenges WHERE key = ? AND purpose = ? RETURNING challenge, user_id, expires_at')
    .get(key, purpose) as { challenge: string; user_id: string | null; expires_at: number } | undefined;
  return row && row.expires_at > ctx.clock.now() ? row : null;             // ✓ single use and short-lived
}

function putChallenge(ctx: Ctx, key: string, purpose: string, userId: string | null): string {
  const challenge = randomToken(32);
  ctx.db.prepare('DELETE FROM webauthn_challenges WHERE expires_at <= ?').run(ctx.clock.now());        // ✓ ceremonies that nobody finished
  ctx.db.prepare('INSERT OR REPLACE INTO webauthn_challenges (key, purpose, challenge, user_id, expires_at) VALUES (?,?,?,?,?)')
    .run(key, purpose, challenge, userId, ctx.clock.now() + CHALLENGE_TTL_MS);
  return challenge;
}

export function registrationOptions(ctx: Ctx, session: Session) {
  requireOwnRecentSignIn(ctx, session);
  const user = findUser(ctx, session.userId);
  if (!user) throw new WebAuthnError('no user');
  if (!user.email_verified) throw new WebAuthnError('confirm your email address before adding a passkey');  // ✓ or a stranger signs up with your address and keeps a key to it
  let handle = user.webauthn_handle;
  if (!handle) {
    handle = randomToken(32);                                              // ✓ random, not the email or the user ID
    ctx.db.prepare('UPDATE users SET webauthn_handle = ? WHERE id = ?').run(handle, user.id);
  }
  const existing = ctx.db.prepare('SELECT id FROM webauthn_credentials WHERE user_id = ?').all(user.id) as { id: string }[];
  return {
    challenge: putChallenge(ctx, session.idHash, 'register', user.id),
    rp: { id: ctx.rpId, name: 'WorkSphere' },
    user: { id: handle, name: user.email, displayName: user.email },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    timeout: CHALLENGE_TTL_MS,
    attestation: 'none',
    excludeCredentials: existing.map((c) => ({ type: 'public-key', id: c.id })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  };
}

export function finishRegistration(ctx: Ctx, session: Session, response: RegistrationResponseJSON): VerifiedRegistration {
  const pending = takeChallenge(ctx, session.idHash, 'register');
  if (!pending || pending.user_id !== session.userId) throw new WebAuthnError('no pending registration');
  const v = verifyRegistrationResponse(response, { challenge: pending.challenge, origin: ctx.origin, rpId: ctx.rpId });
  const taken = ctx.db.prepare('SELECT 1 FROM webauthn_credentials WHERE id = ?').get(v.credentialId);
  if (taken) throw new WebAuthnError('credential already registered');
  ctx.db.prepare('INSERT INTO webauthn_credentials (id, user_id, public_key_jwk, counter, backup_eligible, backed_up, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(v.credentialId, session.userId, JSON.stringify(v.publicKeyJwk), v.counter, v.backupEligible ? 1 : 0, v.backedUp ? 1 : 0, ctx.clock.now());
  const user = findUser(ctx, session.userId);
  if (user) sendEmail(ctx, { to: user.email, subject: 'A passkey was added to your WorkSphere account', text: `If this was not you, remove it at ${ctx.origin}/passkeys and reset your password. A reset alone does not remove a passkey.` });
  return v;
}

export function listPasskeys(ctx: Ctx, userId: string): { id: string; createdAt: number }[] {
  return ctx.db.prepare('SELECT id, created_at AS createdAt FROM webauthn_credentials WHERE user_id = ? ORDER BY created_at').all(userId) as { id: string; createdAt: number }[];
}

/** Removes one of the user's own passkeys and tells them. False when it is not theirs. */
export function removePasskey(ctx: Ctx, session: Session, credentialId: string): boolean {
  requireOwnRecentSignIn(ctx, session);
  const { changes } = ctx.db.prepare('DELETE FROM webauthn_credentials WHERE id = ? AND user_id = ?').run(credentialId, session.userId);
  const user = findUser(ctx, session.userId);
  if (changes && user) sendEmail(ctx, { to: user.email, subject: 'A passkey was removed from your WorkSphere account', text: 'It no longer signs in. If this was not you, reset your password.' });
  return Number(changes) > 0;
}

export function authenticationOptions(ctx: Ctx): { txnId: string; options: { challenge: string; rpId: string; userVerification: string; timeout: number } } {
  const txnId = randomToken(32);
  const challenge = putChallenge(ctx, sha256hex(txnId), 'authenticate', null);
  return { txnId, options: { challenge, rpId: ctx.rpId, userVerification: 'required', timeout: CHALLENGE_TTL_MS } };
}

/** Returns the user who signed in. Every failure looks the same to the caller. */
export function finishAuthentication(ctx: Ctx, txnId: string | undefined, response: AuthenticationResponseJSON): { userId: string; possibleClone: boolean } {
  const pending = txnId ? takeChallenge(ctx, sha256hex(txnId), 'authenticate') : null;
  const row = ctx.db.prepare('SELECT c.*, u.webauthn_handle, u.status FROM webauthn_credentials c JOIN users u ON u.id = c.user_id WHERE c.id = ?')
    .get(String(response?.id)) as { id: string; user_id: string; public_key_jwk: string; counter: number; backup_eligible: number; webauthn_handle: string; status: string } | undefined;
  if (!pending || !row || row.status !== 'active') throw new WebAuthnError('sign-in failed');
  const v = verifyAuthenticationResponse(response, { challenge: pending.challenge, origin: ctx.origin, rpId: ctx.rpId },
    { id: row.id, publicKeyJwk: JSON.parse(row.public_key_jwk) as EcJwk, counter: row.counter, backupEligible: row.backup_eligible === 1 });
  if (v.userHandle !== row.webauthn_handle) throw new WebAuthnError('sign-in failed');                   // ✓ required: nobody was named before the ceremony
  if (v.possibleClone && row.backup_eligible === 0) throw new WebAuthnError('sign-in failed');           // device-bound: refuse, ask for another factor
  ctx.db.prepare('UPDATE webauthn_credentials SET counter = ?, backed_up = ? WHERE id = ?').run(v.newCounter, v.backedUp ? 1 : 0, row.id);
  return { userId: row.user_id, possibleClone: v.possibleClone };
}
