/**
 * Exercise 43.1 Solution: Tenant Quota Enforcer
 */

export interface QuotaCheckResult {
  allowed: boolean;
  remaining: number;
}

export function checkQuota(
  usedTokens: number,
  requestedTokens: number,
  quota: number,
): QuotaCheckResult {
  if (usedTokens + requestedTokens > quota) {
    return {
      allowed: false,
      remaining: Math.max(0, quota - usedTokens),
    };
  }
  return {
    allowed: true,
    remaining: quota - (usedTokens + requestedTokens),
  };
}
