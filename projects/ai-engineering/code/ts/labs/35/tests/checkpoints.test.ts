import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/deployment_gateway.ts";

const labMod = await load<typeof LabModule>("deployment_gateway");

const baseline: LabModule.ModelRelease = {
  version: "v1.0.0",
  endpoint: "https://api.example.test/v1",
  costPerToken: 0.000005,
  expectedLatencyMs: 400,
  zeroDataRetention: true,
};
const candidate: LabModule.ModelRelease = {
  version: "v1.1.0-rc1",
  endpoint: "https://api.example.test/v2-preview",
  costPerToken: 0.000004,
  expectedLatencyMs: 320,
  zeroDataRetention: true,
};

function manager(): LabModule.TenantPolicyManager {
  const mgr = new labMod.TenantPolicyManager();
  mgr.registerTenant({
    tenantId: "tenant-saas",
    monthlyTokenQuota: 100_000,
    tokensConsumed: 0,
    totalCostUsd: 0,
    allowedRegions: ["us-east-1"],
    zeroDataRetention: false,
  });
  return mgr;
}

function request(userId: string, prompt: string): LabModule.DeploymentRequest {
  return {
    requestId: `${userId}-${prompt}`,
    userId,
    tenantId: "tenant-saas",
    prompt,
    tokens: 100,
    targetRegion: "us-east-1",
  };
}

function output(
  text: string,
  latencyMs = 120,
  tokens = 40,
): LabModule.ProviderOutput {
  return { text, latencyMs, tokens };
}

function config(
  canaryPercent: number,
  flags: Record<string, boolean> = {},
  rollbackPolicy: LabModule.RollbackPolicy = {
    minSamples: 2,
    maxErrorRate: 0.25,
    maxP95LatencyMs: 500,
  },
): LabModule.DeploymentConfig {
  return { flags, canaryPercent, rollbackPolicy };
}

describe("Lab 35: multi-tenant deployment gateway & canary rollouts", () => {
  it("Checkpoint 1: validates tenant compliance and enforces quotas", () => {
    const mgr = new labMod.TenantPolicyManager();
    mgr.registerTenant({
      tenantId: "tenant-bank",
      monthlyTokenQuota: 5000,
      tokensConsumed: 0,
      totalCostUsd: 0,
      allowedRegions: ["eu-central-1"],
      zeroDataRetention: true,
    });
    expect(
      mgr.validateDataCompliance("tenant-bank", "eu-central-1", true).compliant,
    ).toBe(true);
    expect(
      mgr.validateDataCompliance("tenant-bank", "us-east-1", true).reason,
    ).toContain("not allowed");
    expect(
      mgr.validateDataCompliance("tenant-bank", "eu-central-1", false).reason,
    ).toContain("zero data retention");
    expect(mgr.consumeTokens("tenant-bank", 3000, 0.00001).allowed).toBe(true);
    expect(mgr.consumeTokens("tenant-bank", 2500, 0.00001).allowed).toBe(false);
  });

  it("Checkpoint 2: flags force versions; canary assignment is sticky", () => {
    const providers = {
      [baseline.version]: new labMod.ScriptedReleaseProvider({
        Hello: output("BASELINE hello"),
      }),
      [candidate.version]: new labMod.ScriptedReleaseProvider({
        Hello: output("CANDIDATE hello"),
      }),
    };
    const gateway = new labMod.DeploymentGateway(
      baseline,
      candidate,
      manager(),
      config(50),
      providers,
    );
    const users = Array.from({ length: 100 }, (_, i) => `user-${i}`);
    const canaryUser = users.find(
      (u) => labMod.DeploymentGateway.hashUser(u) < 50,
    ) as string;
    const baselineUser = users.find(
      (u) => labMod.DeploymentGateway.hashUser(u) >= 50,
    ) as string;

    const first = gateway.route(request(canaryUser, "Hello"));
    const second = gateway.route(request(canaryUser, "Hello"));
    expect(first.status).toBe("OK");
    expect(first.servedByVersion).toBe(second.servedByVersion);
    expect(first.servedByVersion).toBe(candidate.version);
    expect(gateway.route(request(baselineUser, "Hello")).servedByVersion).toBe(
      baseline.version,
    );

    const forced = new labMod.DeploymentGateway(
      baseline,
      candidate,
      manager(),
      config(0, { [`force_candidate:${baselineUser}`]: true }),
      providers,
    );
    const forcedRes = forced.route(request(baselineUser, "Hello"));
    expect(forcedRes.servedByVersion).toBe(candidate.version);
    expect(forcedRes.flagApplied).toBe(`force_candidate:${baselineUser}`);

    const killed = new labMod.DeploymentGateway(
      baseline,
      candidate,
      manager(),
      config(100, { kill_switch: true }),
      providers,
    );
    expect(killed.route(request(canaryUser, "Hello")).status).toBe(
      "DISABLED_BY_FLAG",
    );
  });

  it("Checkpoint 3: observed errors and latency trigger a real rollback", () => {
    const candidateProvider = new labMod.ScriptedReleaseProvider(
      {
        Crash: output("should not be returned"),
        Again: output("should not be returned"),
      },
      [1, 2],
    );
    const providers = {
      [baseline.version]: new labMod.ScriptedReleaseProvider({
        Normal: output("BASELINE ok"),
      }),
      [candidate.version]: candidateProvider,
    };
    const gateway = new labMod.DeploymentGateway(
      baseline,
      candidate,
      manager(),
      config(
        100,
        {},
        { minSamples: 2, maxErrorRate: 0.25, maxP95LatencyMs: 500 },
      ),
      providers,
    );
    expect(gateway.route(request("u1", "Crash")).status).toBe("ERROR_UPSTREAM");
    expect(gateway.isRolledBack).toBe(false); // one sample is below minSamples
    expect(gateway.route(request("u2", "Again")).status).toBe("ERROR_UPSTREAM");
    expect(gateway.isRolledBack).toBe(true);
    expect(gateway.canaryPercent).toBe(0);
    expect(gateway.rollbackReason).toContain("Error rate");
    expect(gateway.route(request("u3", "Normal")).servedByVersion).toBe(
      baseline.version,
    );
    // A rolled-back candidate serves nobody, not even a user a flag put on it.
    gateway.config.flags["force_candidate:u4"] = true;
    const forced = gateway.route(request("u4", "Normal"));
    expect(forced.servedByVersion).toBe(baseline.version);
    expect(forced.flagApplied).toBeNull();

    const slow = new labMod.DeploymentGateway(
      baseline,
      candidate,
      manager(),
      config(
        100,
        {},
        { minSamples: 2, maxErrorRate: 0.5, maxP95LatencyMs: 400 },
      ),
      {
        [baseline.version]: new labMod.ScriptedReleaseProvider({
          Slow: output("BASELINE ok"),
        }),
        [candidate.version]: new labMod.ScriptedReleaseProvider({
          Slow1: output("slow one", 900),
          Slow2: output("slow two", 880),
        }),
      },
    );
    slow.route(request("s1", "Slow1"));
    expect(slow.isRolledBack).toBe(false);
    slow.route(request("s2", "Slow2"));
    expect(slow.isRolledBack).toBe(true);
    expect(slow.rollbackReason).toContain("p95");
  });

  it("Mutation: a missing provider fails closed without a fabricated success", () => {
    const tenants = manager();
    const gateway = new labMod.DeploymentGateway(
      baseline,
      candidate,
      tenants,
      config(100),
      {
        [baseline.version]: new labMod.ScriptedReleaseProvider({
          Hello: output("BASELINE hello"),
        }),
      },
    );
    const res = gateway.route(request("u", "Hello"));
    expect(res.status).toBe("ERROR_UPSTREAM");
    expect(res.response).not.toContain("Success");
    expect(tenants.getTenant("tenant-saas")?.tokensConsumed).toBe(0);
  });

  it("Checkpoint 1: a failed call gives the quota back", () => {
    const tenants = manager();
    const provider = new labMod.ScriptedReleaseProvider(
      { Hello: output("hello") },
      [1],
    );
    const gateway = new labMod.DeploymentGateway(
      baseline,
      candidate,
      tenants,
      config(0),
      { [baseline.version]: provider },
    );
    const used = () => tenants.getTenant("tenant-saas");
    expect(gateway.route(request("u1", "Hello")).status).toBe("ERROR_UPSTREAM");
    expect(used()).toMatchObject({ tokensConsumed: 0, totalCostUsd: 0 });
    expect(gateway.route(request("u1", "Hello")).status).toBe("OK");
    expect(used()?.tokensConsumed).toBe(100);
  });

  const zdrManager = () => {
    const mgr = new labMod.TenantPolicyManager();
    mgr.registerTenant({
      tenantId: "tenant-saas",
      monthlyTokenQuota: 100_000,
      tokensConsumed: 0,
      totalCostUsd: 0,
      allowedRegions: ["us-east-1"],
      zeroDataRetention: true,
    });
    return mgr;
  };

  it("Checkpoint 1: a ZDR tenant never reaches a release without it", () => {
    const mgr = zdrManager();
    const provider = new labMod.ScriptedReleaseProvider({
      Hello: output("hello"),
    });
    const gateway = new labMod.DeploymentGateway(
      { ...baseline, zeroDataRetention: false },
      { ...candidate, zeroDataRetention: false },
      mgr,
      config(100),
      { [baseline.version]: provider, [candidate.version]: provider },
    );
    const res = gateway.route(request("u1", "Hello"));
    expect(res.status).toBe("REJECTED_COMPLIANCE");
    expect(res.response).toContain("zero data retention");
    expect(provider.calls).toBe(0);
    expect(mgr.getTenant("tenant-saas")?.tokensConsumed).toBe(0);
  });

  it("Checkpoint 2: a tenant the canary may not serve stays on the baseline", () => {
    const retaining = { ...candidate, zeroDataRetention: false };
    const canary = new labMod.ScriptedReleaseProvider({
      Hello: output("CANDIDATE hello"),
    });
    const providers = {
      [baseline.version]: new labMod.ScriptedReleaseProvider({
        Hello: output("BASELINE hello"),
      }),
      [retaining.version]: canary,
    };
    // The policy decides which releases may serve the tenant, before the canary or a flag chooses.
    const cases: Record<string, boolean>[] = [
      {},
      { "force_candidate:u1": true },
    ];
    for (const flags of cases) {
      const gateway = new labMod.DeploymentGateway(
        baseline,
        retaining,
        zdrManager(),
        config(100, flags),
        providers,
      );
      const res = gateway.route(request("u1", "Hello"));
      expect(res.status).toBe("OK");
      expect(res.servedByVersion).toBe(baseline.version);
      expect(res.flagApplied).toBeNull();
    }
    expect(canary.calls).toBe(0);
  });
});
