// Checkpoint 1: storing and checking passwords.
//
// The book's decision tree (Chapter 4, "Choose a password hash") says: Argon2id where a maintained
// library exists, scrypt where it does not. This project uses only Node 22's standard library, which
// has scrypt and no Argon2 (node:crypto added argon2() in Node 24.7.0). So: scrypt at the OWASP
// setting N=2^17, r=8, p=1, stored as a PHC-style string so that every row records its own parameters.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export const PARAMS = { ln: 17, r: 8, p: 1 } as const;   // N = 2^ln = 131,072; memory = 128 * N * r = 128 MiB
const KEY_BYTES = 32;
const SALT_BYTES = 16;
const MAX_MEM = 256 * 1024 * 1024;                       // Node's default maxmem (32 MiB) is too small for N=2^17

export const MIN_LENGTH = 15;   // SP 800-63B-4: at least 15 characters when the password is the only factor
export const MAX_LENGTH = 256;  // refused above this, never truncated

// A real deployment checks the 100,000 most common passwords and the Pwned Passwords range API
// (Chapter 4). This project makes no network calls, so it ships a short local list.
const BLOCKLIST = new Set([
  'passwordpassword', 'password1234567', '123456789012345', '1234567890123456', 'qwertyuiopasdfgh',
  'iloveyouiloveyou', 'letmeinletmein1', 'correcthorsebatterystaple', 'aaaaaaaaaaaaaaa', 'worksphere12345',
]);

export class InputTooLong extends Error {}

/** NFC-normalize and refuse (never cut) anything over MAX_LENGTH code points. */
export function normalize(pw: string): string {
  const nfc = pw.normalize('NFC');
  if ([...nfc].length > MAX_LENGTH) throw new InputTooLong('password too long');
  return nfc;
}

/**
 * Returns null when the password may be used, or the reason it may not.
 * contextWords are words an attacker would try first for this account: the service name, the email's local part.
 * A context word does not count toward the minimum length.
 */
export function policyProblem(pw: string, contextWords: string[] = []): string | null {
  let nfc: string;
  try { nfc = normalize(pw); } catch { return `use at most ${MAX_LENGTH} characters`; }
  const length = [...nfc].length;
  if (length < MIN_LENGTH) return `use at least ${MIN_LENGTH} characters`;
  const lower = nfc.toLowerCase();
  if (BLOCKLIST.has(lower)) return 'this password is too common';
  for (const word of contextWords.map((w) => w.toLowerCase()).filter((w) => w.length >= 4)) {
    if (lower.includes(word) && [...lower.replaceAll(word, '')].length < MIN_LENGTH) {
      return 'do not build the password around your email or the service name';
    }
  }
  return null;
}

function derive(pw: string, salt: Buffer, ln: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(pw, salt, KEY_BYTES, { N: 2 ** ln, r, p, maxmem: MAX_MEM }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

const b64 = (b: Buffer) => b.toString('base64').replace(/=+$/, '');

/** $scrypt$ln=17,r=8,p=1$<salt>$<hash>, the PHC string format with unpadded base64. */
export async function hashPassword(pw: string, params: { ln: number; r: number; p: number } = PARAMS): Promise<string> {
  const salt = randomBytes(SALT_BYTES);                                     // ✓ a new random salt for every hash
  const key = await derive(normalize(pw), salt, params.ln, params.r, params.p);
  return `$scrypt$ln=${params.ln},r=${params.r},p=${params.p}$${b64(salt)}$${b64(key)}`;
}

interface Parsed { ln: number; r: number; p: number; salt: Buffer; key: Buffer }
export function parseHash(stored: string): Parsed | null {
  const m = /^\$scrypt\$ln=(\d+),r=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(stored);
  if (!m) return null;
  return { ln: Number(m[1]), r: Number(m[2]), p: Number(m[3]), salt: Buffer.from(m[4], 'base64'), key: Buffer.from(m[5], 'base64') };
}

export async function verifyPassword(stored: string, pw: string): Promise<boolean> {
  const h = parseHash(stored);
  if (!h) return false;
  let input: string;
  try { input = normalize(pw); } catch { return false; }
  const key = await derive(input, h.salt, h.ln, h.r, h.p);                 // ✓ the row's own parameters
  return key.length === h.key.length && timingSafeEqual(key, h.key);      // ✓ constant-time comparison
}

/** True when the row was hashed with weaker settings than PARAMS, so it should be rehashed at login. */
export function needsRehash(stored: string): boolean {
  const h = parseHash(stored);
  return !h || h.ln < PARAMS.ln || h.r < PARAMS.r || h.p < PARAMS.p;
}
