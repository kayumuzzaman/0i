// STARTER for checkpoint 5. The functions marked TODO are yours; the rest is the finished code.
// Checkpoint 5: signing in through a workspace's OpenID Provider with the authorization code flow and PKCE.
// Teaching code: Chapter 15 says to use a maintained, certified relying-party library in production
// (openid-client in Node). This file shows every check such a library makes, so you can review its settings.
import { createHash } from 'node:crypto';
import type { Ctx } from '../context.ts';
import { randomToken, sameText, sha256hex } from '../util.ts';
import { decodeJwt, verifyEs256, type Claims, type Jwk } from './jwt.ts';

export interface Connection {
  id: string; workspaceId: string; issuer: string; clientId: string; clientSecret: string;
  verifiedDomains: string[]; defaultRole: string;
}

export function getConnection(ctx: Ctx, id: string): Connection | null {
  const r = ctx.db.prepare('SELECT * FROM connections WHERE id = ?').get(id) as Record<string, string> | undefined;
  if (!r) return null;
  return { id: r.id, workspaceId: r.workspace_id, issuer: r.issuer, clientId: r.client_id, clientSecret: r.client_secret,
    verifiedDomains: JSON.parse(r.verified_domains) as string[], defaultRole: r.default_role };
}

/** The origins of every configured provider, for the pages' form-action policy. */
export function providerOrigins(ctx: Ctx): string[] {
  const rows = ctx.db.prepare('SELECT DISTINCT issuer FROM connections').all() as { issuer: string }[];
  return [...new Set(rows.map((r) => new URL(r.issuer).origin))];
}

export class LoginFailed extends Error {}

// ---------------------------------------------------------------- discovery and keys

interface Metadata {
  issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string;
  authorization_response_iss_parameter_supported?: boolean;
}
const metadataCache = new Map<string, Metadata>();
const jwksCache = new Map<string, Jwk[]>();

/** Asks a provider for a JSON object. No answer, or anything else, is a failed login and not a fault of this server. */
async function askProvider<T>(what: string, url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: Partial<T> }> {
  let status = 0;
  try {
    const res = await fetch(url, init);
    status = res.status;
    const body: unknown = await res.json();
    if (typeof body !== 'object' || body === null) throw new Error('not a JSON object');
    return { ok: res.ok, status, body: body as Partial<T> };
  } catch (err) {
    throw new LoginFailed(`${what}: ${status ? `status ${status}, ` : ''}${err instanceof Error ? err.message : 'no answer'}`);
  }
}

export async function discover(issuer: string): Promise<Metadata> {
  const hit = metadataCache.get(issuer);
  if (hit) return hit;
  const res = await askProvider<Metadata>('discovery', `${issuer}/.well-known/openid-configuration`);
  if (!res.ok) throw new LoginFailed(`discovery returned ${res.status}`);
  const meta = res.body as Metadata;
  if (meta.issuer !== issuer) throw new LoginFailed('discovery: issuer does not match configuration'); // ✓ configuration pins it
  if (![meta.authorization_endpoint, meta.token_endpoint, meta.jwks_uri].every((u) => URL.canParse(String(u)))) throw new LoginFailed('discovery: an endpoint is missing');
  metadataCache.set(issuer, meta);
  return meta;
}

/** Finds the key for a kid, fetching the JWKS again once if the kid is new (a rotation). */
export async function keyFor(jwksUri: string, kid: string): Promise<Jwk | null> {
  const find = () => (jwksCache.get(jwksUri) ?? []).find((k) => k.kid === kid) ?? null;
  if (find()) return find();
  const res = await askProvider<{ keys: Jwk[] }>('jwks', jwksUri);
  if (!res.ok || !Array.isArray(res.body.keys)) return null;
  jwksCache.set(jwksUri, res.body.keys);
  return find();
}

export function clearCaches(): void { metadataCache.clear(); jwksCache.clear(); }

// ---------------------------------------------------------------- the ID token

export interface VerifyOptions {
  issuer: string;
  clientId: string;
  nonce: string;
  nowMs: number;
  getKey: (kid: string) => Promise<Jwk | null>;
  clockToleranceSec?: number;  // 30 s, as in Chapter 15
  maxAgeSec?: number;          // 10 minutes: the lifetime of a pending login
}

/** OIDC Core 3.1.3.7, signature first. Throws LoginFailed naming the first check that failed. */
export async function verifyIdToken(idToken: string, o: VerifyOptions): Promise<Claims> {
  // Signature first: alg must be exactly ES256 (never trust the header), a kid is required,
  // getKey(kid) must find a key, verifyEs256 must pass. Then: iss exact, aud contains clientId and nothing else,
  // azp (if present) is clientId, exp with tolerance, iat present, not in the future and not older than maxAge,
  // nonce equal (sameText), sub a non-empty string of at most 255 characters. Throw LoginFailed naming the check.
  throw new Error('TODO checkpoint 5: verifyIdToken');
}

// ---------------------------------------------------------------- the flow

export const TXN_COOKIE = '__Host-ws_txn';
export const TXN_TTL_MS = 10 * 60_000;

/** The redirect URI is distinct per connection, so a response can only come back where its provider was sent. */
export const redirectUriFor = (ctx: Ctx, conn: Connection) => `${ctx.origin}/auth/callback/${conn.id}`;

export async function startLogin(ctx: Ctx, conn: Connection, returnTo: string): Promise<{ txnId: string; url: string }> {
  const meta = await discover(conn.issuer);
  const txnId = randomToken(32);
  const state = randomToken(32);
  const nonce = randomToken(32);
  const verifier = randomToken(32);                                         // 43 characters, inside RFC 7636's 43 to 128
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  ctx.db.prepare('DELETE FROM login_txns WHERE expires_at <= ?').run(ctx.clock.now());                // ✓ logins that nobody finished
  ctx.db.prepare('INSERT INTO login_txns (id_hash, connection_id, state, nonce, verifier, return_to, expires_at) VALUES (?,?,?,?,?,?,?)')
    .run(sha256hex(txnId), conn.id, state, nonce, verifier, returnTo, ctx.clock.now() + TXN_TTL_MS);
  const url = new URL(meta.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: 'code', client_id: conn.clientId, redirect_uri: redirectUriFor(ctx, conn),
    scope: 'openid email profile', state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
  }).toString();
  return { txnId, url: url.href };
}

interface Txn { connection_id: string; state: string; nonce: string; verifier: string; return_to: string; expires_at: number }

/** Single use: the row is deleted as it is read, so a replayed callback finds nothing. */
function takeTxn(ctx: Ctx, txnId: string | undefined): Txn | null {
  if (!txnId || txnId.length > 64) return null;
  const row = ctx.db.prepare('DELETE FROM login_txns WHERE id_hash = ? RETURNING *').get(sha256hex(txnId)) as Txn | undefined;
  return row && row.expires_at > ctx.clock.now() ? row : null;
}

export interface CallbackResult { claims: Claims; returnTo: string }

export async function handleCallback(ctx: Ctx, conn: Connection, txnId: string | undefined, query: URLSearchParams): Promise<CallbackResult> {
  // takeTxn (single use) and check it belongs to this connection; state must match (sameText);
  // an iss parameter must equal conn.issuer, and may be missing only when the provider's metadata does not
  // advertise it (RFC 9207); stop on an error parameter; then POST the
  // code to the token endpoint (use askProvider: a reply that is not JSON must end as LoginFailed) with
  // client_secret_basic, redirect_uri and code_verifier, check that id_token is a string, and verifyIdToken
  // with the transaction's nonce. Return { claims, returnTo }.
  throw new Error('TODO checkpoint 5: handleCallback');
}
