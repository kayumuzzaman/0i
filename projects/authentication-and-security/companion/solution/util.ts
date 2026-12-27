import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** 32 random bytes from the operating system's generator, as base64url (43 characters). */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

export const sha256hex = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Constant-time comparison of two strings of possibly different length. */
export function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const newId = (prefix: string): string => `${prefix}_${randomBytes(9).toString('base64url')}`;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function domainOf(email: string): string {
  return normalizeEmail(email).split('@').pop() ?? '';
}
