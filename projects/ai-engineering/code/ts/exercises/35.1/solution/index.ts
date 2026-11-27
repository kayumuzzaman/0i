/**
 * Exercise 35.1 Solution: Multi-Tenant Token Quota & Cost Attribution Tracker
 */

export interface TenantUsage {
  tenantId: string;
  tokenQuota: number;
  tokensUsed: number;
  remaining: number;
  costUsd: number;
  costPerToken: number;
}

export interface QuotaCheckResult {
  allowed: boolean;
  remaining: number;
  costUsd: number;
}

export class TenantQuotaTracker {
  private tenants = new Map<string, TenantUsage>();

  registerTenant(
    tenantId: string,
    tokenQuota: number,
    costPerToken: number,
  ): void {
    this.tenants.set(tenantId, {
      tenantId,
      tokenQuota,
      tokensUsed: 0,
      remaining: tokenQuota,
      costUsd: 0,
      costPerToken,
    });
  }

  consumeTokens(tenantId: string, tokens: number): QuotaCheckResult {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) {
      return { allowed: false, remaining: 0, costUsd: 0 };
    }

    if (tenant.tokensUsed + tokens > tenant.tokenQuota) {
      return {
        allowed: false,
        remaining: tenant.remaining,
        costUsd: tenant.costUsd,
      };
    }

    tenant.tokensUsed += tokens;
    tenant.remaining = tenant.tokenQuota - tenant.tokensUsed;
    const additionalCost = tokens * tenant.costPerToken;
    tenant.costUsd += additionalCost;

    return {
      allowed: true,
      remaining: tenant.remaining,
      costUsd: tenant.costUsd,
    };
  }

  getTenantUsage(tenantId: string): TenantUsage | null {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return null;
    return { ...tenant };
  }

  resetPeriod(tenantId: string): void {
    const tenant = this.tenants.get(tenantId);
    if (tenant) {
      tenant.tokensUsed = 0;
      tenant.remaining = tenant.tokenQuota;
    }
  }
}
