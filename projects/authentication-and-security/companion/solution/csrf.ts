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
  if (SAFE.has(method.toUpperCase())) return null;
  const site = one(headers, 'sec-fetch-site');
  if (site !== undefined) return site === 'same-origin' ? null : `Sec-Fetch-Site is ${site}`;
  const origin = one(headers, 'origin');
  if (origin === undefined) return 'no Sec-Fetch-Site and no Origin';
  return origin === appOrigin ? null : `Origin is ${origin}`;
}

/** The form token: an HMAC of a fixed label under the session's own secret, so it dies with the session. */
export function formToken(csrfSecret: string): string {
  return createHmac('sha256', csrfSecret).update('ws-form-v1').digest('base64url');
}

export function formTokenOk(csrfSecret: string, token: unknown): boolean {
  return typeof token === 'string' && sameText(token, formToken(csrfSecret));
}
