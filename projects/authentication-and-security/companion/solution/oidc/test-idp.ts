// Checkpoint 5: a tiny OpenID Provider for local testing, standing in for Acme's identity provider.
// It implements the authorization code flow with PKCE (S256 only), client_secret_basic, single-use codes
// that last 60 seconds, ES256 ID tokens, discovery and a JWKS. It has no passwords: its sign-in page
// lets you pick a test user. It is for tests and local runs only, never for a real login.
import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Clock } from '../context.ts';
import { esc, readForm, redirect, send, sendJson } from '../http.ts';
import { randomToken } from '../util.ts';
import { generateSigningKey, signJwt, type Claims, type Jwk } from './jwt.ts';

export interface IdpClient { clientId: string; clientSecret: string; redirectUris: string[] }
export interface IdpUser { sub: string; email: string; name: string; amr?: string[] }

/** Ways to make the IdP misbehave, so tests can prove the client refuses each one. */
export type Tamper = 'none' | 'wrong-nonce' | 'wrong-aud' | 'extra-aud' | 'wrong-iss' | 'expired' | 'old-iat'
  | 'alg-none' | 'alg-hs256' | 'wrong-key' | 'unknown-kid' | 'no-nonce' | 'wrong-iss-param' | 'no-iss-param';

interface Code { clientId: string; redirectUri: string; challenge: string; nonce?: string; sub: string; scope: string; expiresAt: number; used: boolean; authTime: number }

export interface TestIdp {
  issuer: string;
  tamper: Tamper;
  /** Requests the IdP received, for assertions in tests (path and form, never logged secrets). */
  calls: { path: string; params: Record<string, string> }[];
  /** Starts signing with a new key under a new kid, as a scheduled rotation would. */
  rotate(): void;
  close(): Promise<void>;
}

export async function startTestIdp(opts: { clients: IdpClient[]; users: IdpUser[]; clock: Clock; port?: number }): Promise<TestIdp> {
  let key = generateSigningKey('acme-2026-12');
  const stranger = generateSigningKey('acme-2026-12');      // same kid, different key: a forged token
  const codes = new Map<string, Code>();
  const idp: TestIdp = { issuer: '', tamper: 'none', calls: [], rotate: () => { key = generateSigningKey('acme-2027-01'); }, close: async () => {} };
  const now = () => opts.clock.now();
  const client = (id: string | undefined) => opts.clients.find((c) => c.clientId === id);

  const server: Server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', idp.issuer);
      const path = url.pathname;
      if (req.method === 'GET' && path === '/.well-known/openid-configuration') {
        return sendJson(res, 200, {
          issuer: idp.issuer,
          authorization_endpoint: `${idp.issuer}/authorize`,
          token_endpoint: `${idp.issuer}/token`,
          jwks_uri: `${idp.issuer}/jwks`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['ES256'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['client_secret_basic'],
          authorization_response_iss_parameter_supported: true,
          scopes_supported: ['openid', 'email', 'profile'],
        });
      }
      if (req.method === 'GET' && path === '/jwks') {
        return sendJson(res, 200, { keys: [key.publicJwk] });
      }
      if (path === '/authorize') {
        const p = req.method === 'POST' ? await readForm(req) : Object.fromEntries(url.searchParams);
        idp.calls.push({ path, params: { ...p } });
        const c = client(p.client_id);
        // An unknown client or redirect URI gets an error page, never a redirect: that would be an open redirector.
        if (!c || !c.redirectUris.includes(p.redirect_uri ?? '')) return send(res, 400, 'unknown client or redirect_uri', { 'Content-Type': 'text/plain' });
        const back = new URL(p.redirect_uri);
        const fail = (error: string) => {
          back.searchParams.set('error', error);
          if (p.state) back.searchParams.set('state', p.state);
          back.searchParams.set('iss', idp.issuer);
          return redirect(res, 302, back.href);
        };
        if (p.response_type !== 'code') return fail('unsupported_response_type');
        if (!String(p.scope ?? '').split(' ').includes('openid')) return fail('invalid_scope');
        if (p.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(p.code_challenge ?? '')) return fail('invalid_request');
        if (req.method === 'GET') {
          const hidden = Object.entries(p).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
          const buttons = opts.users.map((u) => `<button name="sub" value="${esc(u.sub)}">${esc(u.name)} (${esc(u.email)})</button>`).join(' ');
          return send(res, 200, `<!doctype html><meta charset="utf-8"><title>Acme test IdP</title>
            <h1>Acme test identity provider</h1><p>Test only: pick a user. No password is asked for.</p>
            <form method="post" action="/authorize">${hidden}${buttons}</form>`, { 'Content-Type': 'text/html; charset=utf-8' });
        }
        const user = opts.users.find((u) => u.sub === p.sub);
        if (!user) return fail('access_denied');
        const code = randomToken(32);
        codes.set(code, { clientId: c.clientId, redirectUri: p.redirect_uri, challenge: p.code_challenge, nonce: p.nonce,
          sub: user.sub, scope: p.scope, expiresAt: now() + 60_000, used: false, authTime: Math.floor(now() / 1000) });
        back.searchParams.set('code', code);
        if (p.state) back.searchParams.set('state', p.state);
        if (idp.tamper !== 'no-iss-param') back.searchParams.set('iss', idp.tamper === 'wrong-iss-param' ? 'https://evil.example' : idp.issuer); // RFC 9207
        return redirect(res, 302, back.href);
      }
      if (req.method === 'POST' && path === '/token') {
        const p = await readForm(req);
        idp.calls.push({ path, params: { ...p, code_verifier: p.code_verifier ? '(present)' : '' } });
        const bad = (error: string, status = 400) => sendJson(res, status, { error });
        const auth = String(req.headers.authorization ?? '');
        const [id, secret] = auth.startsWith('Basic ') ? Buffer.from(auth.slice(6), 'base64').toString().split(':').map(decodeURIComponent) : [];
        const c = client(id);
        if (!c || !secret || secret.length !== c.clientSecret.length || !timingSafeEqual(Buffer.from(secret), Buffer.from(c.clientSecret))) return bad('invalid_client', 401);
        if (p.grant_type !== 'authorization_code') return bad('unsupported_grant_type');
        const entry = codes.get(p.code ?? '');
        if (!entry || entry.clientId !== c.clientId || entry.expiresAt <= now()) return bad('invalid_grant');
        if (entry.used) { codes.delete(p.code); return bad('invalid_grant'); }            // a second use: refuse
        if (entry.redirectUri !== p.redirect_uri) return bad('invalid_grant');
        const computed = createHash('sha256').update(p.code_verifier ?? '').digest('base64url');
        if (computed !== entry.challenge) return bad('invalid_grant');                     // ✓ PKCE
        entry.used = true;                                                                 // ✓ only after every check: a bad guess must not use it up
        return sendJson(res, 200, { access_token: randomToken(32), token_type: 'Bearer', expires_in: 300, id_token: idToken(entry, c), scope: entry.scope });
      }
      send(res, 404, 'not found', { 'Content-Type': 'text/plain' });
    } catch (err) {
      send(res, 500, String((err as Error).message), { 'Content-Type': 'text/plain' });
    }
  });

  function idToken(entry: Code, c: IdpClient): string {
    const user = opts.users.find((u) => u.sub === entry.sub) as IdpUser;
    const t = Math.floor(now() / 1000);
    const claims: Claims = {
      iss: idp.issuer, sub: user.sub, aud: c.clientId, iat: t, exp: t + 300, auth_time: entry.authTime,
      nonce: entry.nonce, amr: user.amr ?? ['pwd'], email: user.email, email_verified: true, name: user.name,
    };
    const header: { alg: string; kid?: string; typ: string } = { alg: 'ES256', kid: key.publicJwk.kid, typ: 'JWT' };
    switch (idp.tamper) {
      case 'wrong-nonce': claims.nonce = 'EXAMPLE-someone-elses-nonce'; break;
      case 'no-nonce': delete claims.nonce; break;
      case 'wrong-aud': claims.aud = 'ws-mobile'; break;
      case 'extra-aud': claims.aud = [c.clientId, 'reports-tool']; break;
      case 'wrong-iss': claims.iss = `${idp.issuer}/`; break;                              // a trailing slash is a different issuer
      case 'expired': claims.iat = t - 400; claims.exp = t - 31; break;
      case 'old-iat': claims.iat = t - 11 * 60; claims.exp = t + 300; break;
      case 'unknown-kid': header.kid = 'never-published'; break;
      default: break;
    }
    if (idp.tamper === 'alg-none') {
      const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
      return `${enc({ alg: 'none', typ: 'JWT' })}.${enc(claims)}.`;
    }
    if (idp.tamper === 'alg-hs256') {
      // The classic confusion: an HMAC "signed" with the public key's bytes as the secret.
      const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
      return `${enc({ alg: 'HS256', kid: key.publicJwk.kid })}.${enc(claims)}.${Buffer.from('EXAMPLE-hmac').toString('base64url')}`;
    }
    return signJwt(header, claims, idp.tamper === 'wrong-key' ? stranger.privateKey : key.privateKey);
  }

  await new Promise<void>((resolve) => server.listen(opts.port ?? 0, '127.0.0.1', resolve));
  idp.issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  idp.close = () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); });
  return idp;
}

export type { Jwk };
