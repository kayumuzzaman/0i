/**
 * Exercise 43.1 Starter: Tenant Quota Enforcer
 */

export interface QuotaCheckResult {
  allowed: boolean;
  remaining: number;
}

export function checkQuota(
  _usedTokens: number,
  _requestedTokens: number,
  _quota: number,
): QuotaCheckResult {
  // TODO: Check if requested tokens exceed quota
  return { allowed: false, remaining: 0 };
}
