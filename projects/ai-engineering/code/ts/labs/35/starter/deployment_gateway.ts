/**
 * Lab 35 Starter: multi-tenant deployment gateway with real config.
 * Complete the TODO sections to pass all checkpoints.
 */

export interface TenantDataPolicy {
  tenantId: string;
  monthlyTokenQuota: number;
  tokensConsumed: number;
  totalCostUsd: number;
  allowedRegions: string[];
  zeroDataRetention: boolean;
  byokEndpoint?: string;
}

export interface ComplianceResult {
  compliant: boolean;
  reason?: string;
}

export interface QuotaResult {
  allowed: boolean;
  remaining: number;
}

export class TenantPolicyManager {
  readonly tenants = new Map<string, TenantDataPolicy>();

  registerTenant(policy: TenantDataPolicy): void {
    // TODO: register a copy of the policy.
    void policy;
  }

  getTenant(tenantId: string): TenantDataPolicy | null {
    // TODO: return the registered policy.
    void tenantId;
    return null;
  }

  validateDataCompliance(
    tenantId: string,
    targetRegion: string,
    isZeroRetentionModel: boolean,
  ): ComplianceResult {
    // TODO: check region allow-list and zero-retention requirement.
    void tenantId;
    void targetRegion;
    void isZeroRetentionModel;
    return { compliant: false };
  }

  consumeTokens(
    tenantId: string,
    tokens: number,
    costPerToken: number,
  ): QuotaResult {
    // TODO: enforce the monthly quota and attribute cost. Add a method that
    // gives both back, for a call that failed.
    void tenantId;
    void tokens;
    void costPerToken;
    return { allowed: false, remaining: 0 };
  }
}

export interface ModelRelease {
  version: string;
  endpoint: string;
  costPerToken: number;
  expectedLatencyMs: number;
  zeroDataRetention: boolean;
}

export interface ProviderOutput {
  text: string;
  tokens: number;
  latencyMs: number;
}

export interface ReleaseProvider {
  generate(prompt: string): ProviderOutput;
}

/** Recorded release behaviour keyed by prompt, with scripted failures. Given. */
export class ScriptedReleaseProvider implements ReleaseProvider {
  public calls = 0;
  private readonly failureCalls: Set<number>;

  constructor(
    private readonly responses: Record<string, ProviderOutput>,
    failureCalls: readonly number[] = [],
  ) {
    this.failureCalls = new Set(failureCalls);
  }

  generate(prompt: string): ProviderOutput {
    this.calls++;
    if (this.failureCalls.has(this.calls)) {
      throw new Error(`release provider outage on call ${this.calls}`);
    }
    const recorded = this.responses[prompt];
    if (!recorded) throw new Error(`no recorded output for prompt: ${prompt}`);
    return recorded;
  }
}

export interface RollbackPolicy {
  minSamples: number;
  maxErrorRate: number;
  maxP95LatencyMs: number;
}

export interface DeploymentConfig {
  flags: Record<string, boolean>;
  canaryPercent: number;
  rollbackPolicy: RollbackPolicy;
}

export interface DeploymentRequest {
  requestId: string;
  userId: string;
  tenantId: string;
  prompt: string;
  tokens: number;
  targetRegion: string;
}

export type DeploymentStatus =
  | "OK"
  | "REJECTED_COMPLIANCE"
  | "REJECTED_QUOTA"
  | "ERROR_UPSTREAM"
  | "DISABLED_BY_FLAG";

export interface DeploymentResponse {
  requestId: string;
  servedByVersion: string;
  response: string;
  status: DeploymentStatus;
  costUsd: number;
  latencyMs: number;
  bucket: number;
  flagApplied: string | null;
}

export class DeploymentGateway {
  canaryPercent: number;
  isRolledBack = false;
  rollbackReason: string | null = null;

  constructor(
    readonly baseline: ModelRelease,
    readonly candidate: ModelRelease,
    readonly tenantManager: TenantPolicyManager,
    readonly config: DeploymentConfig,
    readonly providers: Record<string, ReleaseProvider>,
  ) {
    this.canaryPercent = config.canaryPercent;
  }

  static hashUser(userId: string): number {
    // TODO: stable bucket in [0, 100).
    void userId;
    return 0;
  }

  route(_req: DeploymentRequest): DeploymentResponse {
    // TODO: flags, compliance, sticky canary, quota, provider call, rollback.
    throw new Error("not implemented");
  }
}
