// A software authenticator and browser in one, for tests: it builds clientDataJSON as a browser would and
// authenticator data and signatures as an authenticator would. It is not a real authenticator, has no
// secure hardware and no user, and exists only to produce responses the server can verify.
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { encodeCbor, type Cbor } from '../solution/webauthn/cbor.ts';

const b64u = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest();

export interface SoftCredential { id: Buffer; privateKey: KeyObject; userHandle: string; counter: number; flags: number }

export interface CeremonyOptions { origin: string; rpId: string; challenge: string; flags?: number; counter?: number; type?: string }

function authData(rpId: string, flags: number, counter: number, attested?: Buffer): Buffer {
  const head = Buffer.alloc(37);
  sha256(rpId).copy(head, 0);
  head[32] = flags;
  head.writeUInt32BE(counter, 33);
  return attested ? Buffer.concat([head, attested]) : head;
}

const clientData = (type: string, challenge: string, origin: string) =>
  Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

/** navigator.credentials.create() with attestation "none". Default flags: UP, UV, BE, BS, AT (a synced passkey). */
export function create(o: CeremonyOptions & { userHandle: string }): { credential: SoftCredential; response: Record<string, unknown> } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const id = randomBytes(16);
  const cose = encodeCbor(new Map<Cbor, Cbor>([
    [1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')],
  ]));
  const idLen = Buffer.alloc(2); idLen.writeUInt16BE(id.length);
  const attested = Buffer.concat([Buffer.alloc(16), idLen, id, Buffer.from(cose)]);   // AAGUID of zeros, as "none" usually reports
  const flags = o.flags ?? 0x5d;
  const ad = authData(o.rpId, flags, o.counter ?? 0, attested);
  const att = encodeCbor(new Map<Cbor, Cbor>([['fmt', 'none'], ['attStmt', new Map<Cbor, Cbor>()], ['authData', ad]]));
  const cdj = clientData(o.type ?? 'webauthn.create', o.challenge, o.origin);
  return {
    credential: { id, privateKey, userHandle: o.userHandle, counter: o.counter ?? 0, flags: flags & ~0x40 },
    response: { id: b64u(id), rawId: b64u(id), type: 'public-key', response: { clientDataJSON: b64u(cdj), attestationObject: b64u(att) } },
  };
}

/** navigator.credentials.get(). The signature covers authenticatorData || SHA-256(clientDataJSON), DER-encoded. */
export function get(cred: SoftCredential, o: CeremonyOptions): Record<string, unknown> {
  if (o.counter !== undefined) cred.counter = o.counter;
  const ad = authData(o.rpId, o.flags ?? cred.flags, cred.counter);
  const cdj = clientData(o.type ?? 'webauthn.get', o.challenge, o.origin);
  const sig = sign('sha256', Buffer.concat([ad, sha256(cdj)]), cred.privateKey);
  return {
    id: b64u(cred.id), rawId: b64u(cred.id), type: 'public-key',
    response: { clientDataJSON: b64u(cdj), authenticatorData: b64u(ad), signature: b64u(sig), userHandle: cred.userHandle },
  };
}
