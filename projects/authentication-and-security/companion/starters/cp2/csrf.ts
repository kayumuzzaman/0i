// STARTER for checkpoint 2. The functions marked TODO are yours; the rest is the finished code.
// Checkpoint 2: CSRF defenses (Chapter 3). Three layers: no state change on GET (the router's job),
// a Fetch Metadata check with an Origin fallback on every unsafe request, and a synchronizer token on forms.
import { createHmac } from 'node:crypto';
import { sameText } from './util.ts';

export type Headers = Record<string, string | string[] | undefined>;
const one = (h: Headers, name: string): string | undefined => {
  const v = h[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Returns null when the request may change state, or why it may not.
 * Sec-Fetch-Site is set by the browser and cannot be written by page scripts. Where it is missing
 * (older browsers), the Origin header must be this app's origin. Neither present: refuse.
 */
export function crossSiteProblem(method: string, headers: Headers, appOrigin: string): string | null {
  // Safe methods pass. Otherwise: if Sec-Fetch-Site is present, only "same-origin" passes.
  // If it is missing, the Origin header must equal appOrigin. If both are missing, refuse.
  // Return null to allow, or a short reason.
  throw new Error('TODO checkpoint 2: crossSiteProblem');
}

/** The form token: an HMAC of a fixed label under the session's own secret, so it dies with the session. */
export function formToken(csrfSecret: string): string {
  return createHmac('sha256', csrfSecret).update('ws-form-v1').digest('base64url');
}

export function formTokenOk(csrfSecret: string, token: unknown): boolean {
  // True only for a string equal to formToken(csrfSecret), compared in constant time (sameText).
  throw new Error('TODO checkpoint 2: formTokenOk');
}
