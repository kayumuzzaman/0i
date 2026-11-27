/**
 * Chapter 35: Deploying and Operating AI Systems Example
 *
 * Demonstrates:
 * 1. Multi-tenant quota enforcement and cost attribution.
 * 2. Canary traffic splitting with health monitoring.
 * 3. Automated rollback trigger on error rate threshold breach.
 * 4. Shadow mode evaluation.
 */

export interface TenantPolicy {
  tenantId: string;
  monthlyTokenQuota: number;
  tokensConsumed: number;
  totalCostUsd: number;
  allowedRegions: string[];
  zeroRetentionRequired: boolean;
}

export class TenantManager {
  private tenants = new Map<string, TenantPolicy>();

  registerTenant(policy: TenantPolicy): void {
    this.tenants.set(policy.tenantId, { ...policy });
  }

  checkAndConsumeQuota(
    tenantId: string,
    tokens: number,
    costPerToken: number,
  ): { allowed: boolean; remaining: number } {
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

  getTenantSpend(tenantId: string): { tokens: number; costUsd: number } {
    const tenant = this.tenants.get(tenantId);
    return {
      tokens: tenant?.tokensConsumed || 0,
      costUsd: tenant?.totalCostUsd || 0,
    };
  }
}

export interface DeploymentModel {
  version: string;
  name: string;
  errorRate: number;
}

export class CanaryDeploymentGateway {
  public canaryWeightPercent: number; // 0 to 100
  public isRolledBack = false;
  private candidateErrors = 0;
  private candidateCalls = 0;

  constructor(
    public readonly baseline: DeploymentModel,
    public readonly candidate: DeploymentModel,
    canaryWeightPercent: number = 10,
    public readonly maxErrorRateThreshold: number = 0.2,
  ) {
    this.canaryWeightPercent = canaryWeightPercent;
  }

  route(
    requestId: number,
    forceCandidateError: boolean = false,
  ): { servedBy: string; version: string; status: string } {
    if (this.isRolledBack) {
      return {
        servedBy: this.baseline.name,
        version: this.baseline.version,
        status: "OK",
      };
    }

    // Hash or deterministic pseudo-random modulo for traffic split
    const bucket = requestId % 100;
    const toCandidate = bucket < this.canaryWeightPercent;

    if (toCandidate) {
      this.candidateCalls++;
      if (forceCandidateError) {
        this.candidateErrors++;
        // Check health gate
        const errorRate = this.candidateErrors / this.candidateCalls;
        if (errorRate >= this.maxErrorRateThreshold) {
          this.triggerRollback(
            `Error rate reached ${(errorRate * 100).toFixed(1)}%`,
          );
        }
        return {
          servedBy: this.candidate.name,
          version: this.candidate.version,
          status: "ERROR_500",
        };
      }
      return {
        servedBy: this.candidate.name,
        version: this.candidate.version,
        status: "OK",
      };
    }

    return {
      servedBy: this.baseline.name,
      version: this.baseline.version,
      status: "OK",
    };
  }

  triggerRollback(reason: string): void {
    this.isRolledBack = true;
    this.canaryWeightPercent = 0;
    console.log(
      `[ROLLBACK TRIGGERED] Candidate ${this.candidate.version} aborted: ${reason}`,
    );
  }
}

export function runDemo(): void {
  console.log("=== Chapter 35: Deploying & Operating AI Systems Gateway ===");

  // 1. Multi-Tenant Quotas
  const tenantMgr = new TenantManager();
  tenantMgr.registerTenant({
    tenantId: "tenant-acme",
    monthlyTokenQuota: 10_000,
    tokensConsumed: 0,
    totalCostUsd: 0,
    allowedRegions: ["us-east-1", "eu-west-1"],
    zeroRetentionRequired: true,
  });

  const q1 = tenantMgr.checkAndConsumeQuota("tenant-acme", 4000, 0.000003);
  console.log(
    `Tenant Acme Call 1: Allowed: ${q1.allowed} | Remaining: ${q1.remaining} tokens`,
  );

  const q2 = tenantMgr.checkAndConsumeQuota("tenant-acme", 5000, 0.000003);
  console.log(
    `Tenant Acme Call 2: Allowed: ${q2.allowed} | Remaining: ${q2.remaining} tokens`,
  );

  const q3 = tenantMgr.checkAndConsumeQuota("tenant-acme", 2000, 0.000003);
  console.log(
    `Tenant Acme Call 3 (Exceeds Quota): Allowed: ${q3.allowed} | Remaining: ${q3.remaining} tokens`,
  );

  const spend = tenantMgr.getTenantSpend("tenant-acme");
  console.log(
    `Acme Total Spend: ${spend.tokens} tokens ($${spend.costUsd.toFixed(4)})`,
  );

  // 2. Canary Deployment and Health Gate Rollback
  const baseline: DeploymentModel = {
    version: "v1.0.0",
    name: "sonnet-pinned-20241022",
    errorRate: 0.0,
  };
  const candidate: DeploymentModel = {
    version: "v1.1.0-canary",
    name: "sonnet-next-preview",
    errorRate: 0.25,
  };

  const canary = new CanaryDeploymentGateway(baseline, candidate, 20, 0.2);
  console.log(`Canary active: 20% routed to ${candidate.version}`);

  // Simulate 10 requests with occasional candidate error
  for (let reqId = 1; reqId <= 10; reqId++) {
    const isCandidateBucket = reqId % 100 < canary.canaryWeightPercent;
    const forceError = isCandidateBucket && reqId === 2; // Inject fault into second request
    const res = canary.route(reqId, forceError);
    console.log(`Req #${reqId}: Routed to ${res.version} [${res.status}]`);
  }

  console.log(`Post-rollout status: Rolled back = ${canary.isRolledBack}`);
  console.log("=== End Operations Gateway Run ===");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runDemo();
}
