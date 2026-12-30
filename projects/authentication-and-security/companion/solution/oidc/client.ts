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
  const tol = o.clockToleranceSec ?? 30;
  const maxAge = o.maxAgeSec ?? 600;
  let t;
  try { t = decodeJwt(idToken); } catch { throw new LoginFailed('id_token: malformed'); }
  if (t.header.alg !== 'ES256') throw new LoginFailed(`id_token: alg ${t.header.alg} not allowed`); // ✓ pinned, never read from the token
  if (!t.header.kid) throw new LoginFailed('id_token: no kid');
  const key = await o.getKey(t.header.kid);
  if (!key) throw new LoginFailed('id_token: unknown kid');
  if (!verifyEs256(t.signingInput, t.signature, key)) throw new LoginFailed('id_token: bad signature');
  const c = t.payload;
  if (c.iss !== o.issuer) throw new LoginFailed('id_token: iss');                                  // ✓ exact string match
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(o.clientId)) throw new LoginFailed('id_token: aud');
  if (aud.length !== 1) throw new LoginFailed('id_token: untrusted extra audience');
  if (c.azp !== undefined && c.azp !== o.clientId) throw new LoginFailed('id_token: azp');
  const now = Math.floor(o.nowMs / 1000);
  if (typeof c.exp !== 'number' || now >= c.exp + tol) throw new LoginFailed('id_token: expired');
  if (typeof c.iat !== 'number' || c.iat > now + tol || now - c.iat > maxAge) throw new LoginFailed('id_token: iat');
  if (typeof c.nonce !== 'string' || !sameText(c.nonce, o.nonce)) throw new LoginFailed('id_token: nonce'); // ✓ bound to this login
  if (typeof c.sub !== 'string' || c.sub.length === 0 || c.sub.length > 255) throw new LoginFailed('id_token: sub');
  return c;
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
  const txn = takeTxn(ctx, txnId);
  if (!txn || txn.connection_id !== conn.id) throw new LoginFailed('no pending login for this connection');
  const state = query.get('state');
  if (!state || !sameText(state, txn.state)) throw new LoginFailed('state');                      // ✓ this browser started it
  const meta = await discover(conn.issuer);
  const iss = query.get('iss');
  const missing = iss === null && meta.authorization_response_iss_parameter_supported === true;   // it always sends one
  if (missing || (iss !== null && iss !== conn.issuer)) throw new LoginFailed('iss parameter (mix-up)'); // ✓ RFC 9207
  if (query.get('error')) throw new LoginFailed(`provider error: ${query.get('error')}`);
  const code = query.get('code');
  if (!code) throw new LoginFailed('no code');
  const { ok, status, body } = await askProvider<{ id_token: string; error: string }>('token endpoint', meta.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${Buffer.from(`${encodeURIComponent(conn.clientId)}:${encodeURIComponent(conn.clientSecret)}`).toString('base64')}`,
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUriFor(ctx, conn), code_verifier: txn.verifier }),
  });
  if (!ok || typeof body.id_token !== 'string') throw new LoginFailed(`token endpoint: ${body.error ?? status}`);
  const claims = await verifyIdToken(body.id_token, {
    issuer: conn.issuer, clientId: conn.clientId, nonce: txn.nonce, nowMs: ctx.clock.now(),
    getKey: (kid) => keyFor(meta.jwks_uri, kid),
  });
  return { claims, returnTo: txn.return_to };
}
