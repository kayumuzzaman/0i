import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/lore_operations_canary.ts";

const labMod = await load<typeof LabModule>("lore_operations_canary");

describe("Lab 43: Lore Operations Canary", () => {
  it("Checkpoint 1: tracks tenant quota usage and computes cost attribution", () => {
    const mgr = new labMod.LoreOperationsCanary();
    mgr.configureTenant({
      tenantId: "tenant_dev",
      monthlyQuota: 4000,
      tokenRatePer1k: 0.002,
      allowedProviders: ["ollama", "mistral"],
    });

    const res1 = mgr.recordUsage("tenant_dev", 1500);
    expect(res1.allowed).toBe(true);
    expect(res1.tokensUsed).toBe(1500);
    expect(res1.remainingTokens).toBe(2500);
    expect(res1.totalCostUsd).toBe(0.003);

    const res2 = mgr.recordUsage("tenant_dev", 2000);
    expect(res2.allowed).toBe(true);
    expect(res2.tokensUsed).toBe(3500);
    expect(res2.remainingTokens).toBe(500);
    expect(res2.totalCostUsd).toBe(0.007);

    // Over-quota rejected
    const res3 = mgr.recordUsage("tenant_dev", 1000);
    expect(res3.allowed).toBe(false);
    expect(res3.remainingTokens).toBe(500);
  });

  it("Checkpoint 2: routes traffic according to canary split and checks provider whitelist", () => {
    const mgr = new labMod.LoreOperationsCanary();
    mgr.configureTenant({
      tenantId: "tenant_corp",
      monthlyQuota: 10000,
      tokenRatePer1k: 0.001,
      allowedProviders: ["local_ollama"],
    });

    mgr.configureCanary("model-v1", "model-v2-canary", 25);

    // Unapproved provider rejected
    const badProv = mgr.routeRequest("tenant_corp", 10, "unapproved_cloud");
    expect(badProv.allowed).toBe(false);
    expect(badProv.reason).toContain("not allowed");

    // Canary routing (< 25)
    const canaryTurn = mgr.routeRequest("tenant_corp", 15, "local_ollama");
    expect(canaryTurn.allowed).toBe(true);
    expect(canaryTurn.model).toBe("model-v2-canary");
    expect(canaryTurn.isCanary).toBe(true);

    // Primary routing (>= 25)
    const primaryTurn = mgr.routeRequest("tenant_corp", 35, "local_ollama");
    expect(primaryTurn.allowed).toBe(true);
    expect(primaryTurn.model).toBe("model-v1");
    expect(primaryTurn.isCanary).toBe(false);
  });

  it("Checkpoint 3: trips circuit breaker on consecutive errors and rolls back", () => {
    const mgr = new labMod.LoreOperationsCanary();
    mgr.configureTenant({
      tenantId: "tenant_beta",
      monthlyQuota: 10000,
      tokenRatePer1k: 0.001,
      allowedProviders: ["local_ollama"],
    });
    mgr.configureCanary("model-v1", "model-v2-canary", 50, 3);

    expect(mgr.isTripped()).toBe(false);

    mgr.recordCanaryOutcome(false);
    mgr.recordCanaryOutcome(false);
    expect(mgr.isTripped()).toBe(false);

    mgr.recordCanaryOutcome(false); // 3rd failure trips
    expect(mgr.isTripped()).toBe(true);

    // After rollback, even hash 10 routes to primary
    const routeAfter = mgr.routeRequest("tenant_beta", 10, "local_ollama");
    expect(routeAfter.model).toBe("model-v1");
    expect(routeAfter.isCanary).toBe(false);
  });
});
