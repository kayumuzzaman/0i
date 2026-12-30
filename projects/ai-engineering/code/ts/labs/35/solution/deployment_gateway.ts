/**
 * Lab 35 Solution: multi-tenant deployment gateway with real config.
 *
 * Flags, canary bucketing and rollback are evaluated from actual calls to a
 * typed provider seam. A ScriptedReleaseProvider injects recorded outputs and
 * real exceptions; no `simulateCandidateError` boolean decides the outcome.
 * There is no hosted deploy pipeline offline: the config object is the seam a
 * deployment system populates, and the evaluation logic is the real thing.
 */
import { type LiveProvider, liveProvider } from "../../../shared/live/index.ts";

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
  private tenants = new Map<string, TenantDataPolicy>();

  registerTenant(policy: TenantDataPolicy): void {
    this.tenants.set(policy.tenantId, { ...policy });
  }

  getTenant(tenantId: string): TenantDataPolicy | null {
    return this.tenants.get(tenantId) ?? null;
  }

  validateDataCompliance(
    tenantId: string,
    targetRegion: string,
    isZeroRetentionModel: boolean,
  ): ComplianceResult {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return { compliant: false, reason: "Tenant not registered" };
    if (!tenant.allowedRegions.includes(targetRegion)) {
      return {
        compliant: false,
        reason: `Region ${targetRegion} not allowed by tenant policy`,
      };
    }
    if (tenant.zeroDataRetention && !isZeroRetentionModel) {
      return {
        compliant: false,
        reason: "Model does not satisfy zero data retention requirement",
      };
    }
    return { compliant: true };
  }

  consumeTokens(
    tenantId: string,
    tokens: number,
    costPerToken: number,
  ): QuotaResult {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return { allowed: false, remaining: 0 };
    if (tenant.tokensConsumed + tokens > tenant.monthlyTokenQuota) {
      return {
        allowed: false,
        remaining: tenant.monthlyTokenQuota - tenant.tokensConsumed,
      };
    }
    tenant.tokensConsumed += tokens;
    tenant.totalCostUsd += tokens * costPerToken;
    return {
      allowed: true,
      remaining: tenant.monthlyTokenQuota - tenant.tokensConsumed,
    };
  }

  /** Undoes one consumeTokens: the call it paid for never answered. */
  returnTokens(tenantId: string, tokens: number, costPerToken: number): void {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return;
    tenant.tokensConsumed -= tokens;
    tenant.totalCostUsd -= tokens * costPerToken;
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

/** The typed provider seam behind each release. */
export interface ReleaseProvider {
  generate(prompt: string): ProviderOutput;
}

/** Recorded release behaviour keyed by prompt, with scripted failures. */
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

/**
 * A local model behind the same seam (`LIVE=1`, `shared/live`). A server error or
 * an unreachable model throws, so the rollback logic sees a real failure.
 */
export class LiveReleaseProvider implements ReleaseProvider {
  public calls = 0;
  constructor(private readonly live: LiveProvider) {}

  generate(prompt: string): ProviderOutput {
    this.calls++;
    const started = performance.now();
    const result = this.live.chatSync([{ role: "user", content: prompt }]);
    return {
      text: result.text,
      tokens: result.usage.inputTokens + result.usage.outputTokens,
      latencyMs: Math.round(performance.now() - started),
    };
  }
}

/** Offline: `recorded`, unchanged. With `LIVE=1`: a local model. */
export function releaseProviderFromEnv(
  recorded: ReleaseProvider,
): ReleaseProvider {
  const live = liveProvider();
  return live ? new LiveReleaseProvider(live) : recorded;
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
  private candidateCalls = 0;
  private candidateErrors = 0;
  private readonly candidateLatencies: number[] = [];

  constructor(
    public readonly baseline: ModelRelease,
    public readonly candidate: ModelRelease,
    public readonly tenantManager: TenantPolicyManager,
    public readonly config: DeploymentConfig,
    public readonly providers: Record<string, ReleaseProvider>,
  ) {
    this.canaryPercent = config.canaryPercent;
  }

  static hashUser(userId: string): number {
    let hash = 0;
    for (let i = 0; i < userId.length; i++) {
      hash = (hash << 5) - hash + userId.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash) % 100;
  }

  private evaluateRollback(): void {
    const policy = this.config.rollbackPolicy;
    if (this.candidateCalls < policy.minSamples) return;
    const sorted = [...this.candidateLatencies].sort((a, b) => a - b);
    const p95 =
      sorted[Math.min(Math.floor(sorted.length * 0.95), sorted.length - 1)] ??
      0;
    const errorRate = this.candidateErrors / this.candidateCalls;
    if (errorRate > policy.maxErrorRate) {
      this.rollback(
        `Error rate ${(errorRate * 100).toFixed(1)}% exceeded threshold`,
      );
    } else if (p95 > policy.maxP95LatencyMs) {
      this.rollback(
        `Candidate p95 ${p95}ms exceeded ${policy.maxP95LatencyMs}ms`,
      );
    }
  }

  private rollback(reason: string): void {
    this.isRolledBack = true;
    this.canaryPercent = 0;
    this.rollbackReason = reason;
  }

  route(req: DeploymentRequest): DeploymentResponse {
    const base = {
      requestId: req.requestId,
      bucket: DeploymentGateway.hashUser(req.userId),
    };

    if (this.config.flags.kill_switch === true) {
      return {
        ...base,
        servedByVersion: "none",
        response: "disabled by flag",
        status: "DISABLED_BY_FLAG",
        costUsd: 0,
        latencyMs: 0,
        flagApplied: "kill_switch",
      };
    }

    let selected = this.baseline;
    let flagApplied: string | null = null;
    const forceFlag = `force_candidate:${req.userId}`;
    // A rolled-back candidate serves nobody, whatever a flag says.
    if (!this.isRolledBack) {
      if (this.config.flags[forceFlag] === true) {
        selected = this.candidate;
        flagApplied = forceFlag;
      } else if (this.canaryPercent > 0 && base.bucket < this.canaryPercent) {
        selected = this.candidate;
      }
    }

    let compliance = this.tenantManager.validateDataCompliance(
      req.tenantId,
      req.targetRegion,
      selected.zeroDataRetention,
    );
    if (!compliance.compliant && selected === this.candidate) {
      // The policy bars the candidate for this tenant. The baseline may still serve it.
      selected = this.baseline;
      flagApplied = null;
      compliance = this.tenantManager.validateDataCompliance(
        req.tenantId,
        req.targetRegion,
        selected.zeroDataRetention,
      );
    }
    if (!compliance.compliant) {
      return {
        ...base,
        servedByVersion: "none",
        response: `Policy Violation: ${compliance.reason}`,
        status: "REJECTED_COMPLIANCE",
        costUsd: 0,
        latencyMs: 5,
        flagApplied,
      };
    }

    const quota = this.tenantManager.consumeTokens(
      req.tenantId,
      req.tokens,
      selected.costPerToken,
    );
    if (!quota.allowed) {
      return {
        ...base,
        servedByVersion: "none",
        response: "Monthly token quota exceeded",
        status: "REJECTED_QUOTA",
        costUsd: 0,
        latencyMs: 5,
        flagApplied,
      };
    }

    const giveQuotaBack = () =>
      this.tenantManager.returnTokens(
        req.tenantId,
        req.tokens,
        selected.costPerToken,
      );
    const provider = this.providers[selected.version];
    if (!provider) {
      giveQuotaBack();
      return {
        ...base,
        servedByVersion: selected.version,
        response: "no provider configured",
        status: "ERROR_UPSTREAM",
        costUsd: 0,
        latencyMs: 0,
        flagApplied,
      };
    }
    try {
      const output = provider.generate(req.prompt);
      if (selected.version === this.candidate.version) {
        this.candidateCalls++;
        this.candidateLatencies.push(output.latencyMs);
        this.evaluateRollback();
      }
      return {
        ...base,
        servedByVersion: selected.version,
        response: output.text,
        status: "OK",
        costUsd: req.tokens * selected.costPerToken,
        latencyMs: output.latencyMs,
        flagApplied,
      };
    } catch {
      giveQuotaBack();
      if (selected.version === this.candidate.version) {
        this.candidateCalls++;
        this.candidateErrors++;
        this.evaluateRollback();
      }
      return {
        ...base,
        servedByVersion: selected.version,
        response: "upstream provider failed",
        status: "ERROR_UPSTREAM",
        costUsd: 0,
        latencyMs: 0,
        flagApplied,
      };
    }
  }
}
