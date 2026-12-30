// Checkpoint 5: just enough JWS (ES256) to sign and check ID tokens with node:crypto.
// Teaching code. In production use a maintained library (jose, openid-client): Chapter 13 explains why
// a hand-written verifier is the classic source of alg and kid bugs, and this one exists so you can see them.
import { createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto';

export interface Jwk { kty: 'EC'; crv: 'P-256'; x: string; y: string; kid?: string; alg?: string; use?: string }
export interface JwtHeader { alg: string; kid?: string; typ?: string }
export type Claims = Record<string, unknown>;

const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

export function generateSigningKey(kid: string): { privateKey: KeyObject; publicJwk: Jwk } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  return { privateKey, publicJwk: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, kid, alg: 'ES256', use: 'sig' } };
}

/** JWS compact serialization. ES256 signatures are the raw r||s pair (64 bytes), not DER. */
export function signJwt(header: JwtHeader, payload: Claims, privateKey: KeyObject): string {
  const input = `${enc(header)}.${enc(payload)}`;
  const sig = sign('sha256', Buffer.from(input), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `${input}.${sig.toString('base64url')}`;
}

export interface Decoded { header: JwtHeader; payload: Claims; signingInput: string; signature: Buffer }

/** Splits and parses. It checks nothing: a decoded token is not a verified one. */
export function decodeJwt(token: string): Decoded {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('not a compact JWS');
  const json = (part: string): unknown => {
    const v: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    if (typeof v !== 'object' || v === null) throw new Error('not a JSON object');
    return v;
  };
  const header = json(parts[0]) as JwtHeader;
  const payload = json(parts[1]) as Claims;
  return { header, payload, signingInput: `${parts[0]}.${parts[1]}`, signature: Buffer.from(parts[2], 'base64url') };
}

export function verifyEs256(signingInput: string, signature: Buffer, jwk: Jwk): boolean {
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || signature.length !== 64) return false;
  let key: KeyObject;
  try { key = createPublicKey({ key: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, format: 'jwk' }); } catch { return false; } // not a point on the curve
  return verify('sha256', Buffer.from(signingInput), { key, dsaEncoding: 'ieee-p1363' }, signature);
}
