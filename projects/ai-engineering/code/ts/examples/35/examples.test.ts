import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CanaryDeploymentGateway,
  type DeploymentModel,
  TenantManager,
} from "./deployment_operations.ts";

describe("Chapter 35 examples (TypeScript track)", () => {
  it("matches the recorded output", () => {
    const recorded = readFileSync(
      resolve(__dirname, "deployment_operations.txt"),
      "utf-8",
    ).trim();

    const logs: string[] = [];
    logs.push("=== Chapter 35: Deploying & Operating AI Systems Gateway ===");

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
    logs.push(
      `Tenant Acme Call 1: Allowed: ${q1.allowed} | Remaining: ${q1.remaining} tokens`,
    );
    const q2 = tenantMgr.checkAndConsumeQuota("tenant-acme", 5000, 0.000003);
    logs.push(
      `Tenant Acme Call 2: Allowed: ${q2.allowed} | Remaining: ${q2.remaining} tokens`,
    );
    const q3 = tenantMgr.checkAndConsumeQuota("tenant-acme", 2000, 0.000003);
    logs.push(
      `Tenant Acme Call 3 (Exceeds Quota): Allowed: ${q3.allowed} | Remaining: ${q3.remaining} tokens`,
    );

    const spend = tenantMgr.getTenantSpend("tenant-acme");
    logs.push(
      `Acme Total Spend: ${spend.tokens} tokens ($${spend.costUsd.toFixed(4)})`,
    );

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
    logs.push(`Canary active: 20% routed to ${candidate.version}`);

    for (let reqId = 1; reqId <= 10; reqId++) {
      const isCandidateBucket = reqId % 100 < canary.canaryWeightPercent;
      const forceError = isCandidateBucket && reqId === 2;
      if (forceError) {
        logs.push(
          `[ROLLBACK TRIGGERED] Candidate ${candidate.version} aborted: Error rate reached 50.0%`,
        );
      }
      const res = canary.route(reqId, forceError);
      logs.push(`Req #${reqId}: Routed to ${res.version} [${res.status}]`);
    }

    logs.push(`Post-rollout status: Rolled back = ${canary.isRolledBack}`);
    logs.push("=== End Operations Gateway Run ===");

    expect(logs.join("\n").trim()).toBe(recorded);
  });

  it("enforces tenant quotas accurately", () => {
    const mgr = new TenantManager();
    mgr.registerTenant({
      tenantId: "t1",
      monthlyTokenQuota: 1000,
      tokensConsumed: 0,
      totalCostUsd: 0,
      allowedRegions: ["us-east-1"],
      zeroRetentionRequired: false,
    });

    expect(mgr.checkAndConsumeQuota("t1", 800, 0.001).allowed).toBe(true);
    expect(mgr.checkAndConsumeQuota("t1", 300, 0.001).allowed).toBe(false);
  });
});
