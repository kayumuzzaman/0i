/**
 * Lab 43 Solution: Lore Operations Canary & Quota Manager
 */

export interface TenantConfig {
  tenantId: string;
  monthlyQuota: number;
  tokenRatePer1k: number;
  allowedProviders: string[];
}

export interface UsageReport {
  allowed: boolean;
  tokensUsed: number;
  remainingTokens: number;
  totalCostUsd: number;
}

export interface RoutingDecision {
  allowed: boolean;
  model: string;
  isCanary: boolean;
  reason?: string;
}

export class LoreOperationsCanary {
  private tenants = new Map<string, TenantConfig>();
  private usage = new Map<string, number>();

  private primaryModel = "llama-3.1-8b";
  private canaryModel = "llama-3.2-canary";
  private canaryWeight = 0;
  private consecutiveErrors = 0;
  private maxErrors = 3;
  private circuitBreakerTripped = false;

  configureTenant(config: TenantConfig): void {
    this.tenants.set(config.tenantId, { ...config });
    if (!this.usage.has(config.tenantId)) {
      this.usage.set(config.tenantId, 0);
    }
  }

  recordUsage(tenantId: string, tokens: number): UsageReport {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) {
      throw new Error(`Unknown tenant: ${tenantId}`);
    }

    const current = this.usage.get(tenantId) ?? 0;
    if (current + tokens > tenant.monthlyQuota) {
      return {
        allowed: false,
        tokensUsed: current,
        remainingTokens: Math.max(0, tenant.monthlyQuota - current),
        totalCostUsd: Number(
          ((current / 1000) * tenant.tokenRatePer1k).toFixed(4),
        ),
      };
    }

    const updated = current + tokens;
    this.usage.set(tenantId, updated);
    const cost = Number(((updated / 1000) * tenant.tokenRatePer1k).toFixed(4));

    return {
      allowed: true,
      tokensUsed: updated,
      remainingTokens: tenant.monthlyQuota - updated,
      totalCostUsd: cost,
    };
  }

  configureCanary(
    primary: string,
    canary: string,
    weightPercent: number,
    maxErrors = 3,
  ): void {
    this.primaryModel = primary;
    this.canaryModel = canary;
    this.canaryWeight = weightPercent;
    this.maxErrors = maxErrors;
    this.consecutiveErrors = 0;
    this.circuitBreakerTripped = false;
  }

  routeRequest(
    tenantId: string,
    routingHash: number,
    provider: string,
  ): RoutingDecision {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) {
      return {
        allowed: false,
        model: "",
        isCanary: false,
        reason: `Unknown tenant: ${tenantId}`,
      };
    }

    if (!tenant.allowedProviders.includes(provider)) {
      return {
        allowed: false,
        model: "",
        isCanary: false,
        reason: `Provider ${provider} not allowed for tenant`,
      };
    }

    if (this.circuitBreakerTripped) {
      return { allowed: true, model: this.primaryModel, isCanary: false };
    }

    const isCanary = Math.abs(routingHash) % 100 < this.canaryWeight;
    return {
      allowed: true,
      model: isCanary ? this.canaryModel : this.primaryModel,
      isCanary,
    };
  }

  recordCanaryOutcome(success: boolean): void {
    if (success) {
      this.consecutiveErrors = 0;
    } else {
      this.consecutiveErrors++;
      if (this.consecutiveErrors >= this.maxErrors) {
        this.circuitBreakerTripped = true;
      }
    }
  }

  isTripped(): boolean {
    return this.circuitBreakerTripped;
  }
}
