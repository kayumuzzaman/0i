import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 36.3: AI Design Doc Safety & Rollout Validator", () => {
  it("approves specification meeting all safety thresholds", () => {
    const auditor = new exMod.SafetyRolloutAuditor();
    const res = auditor.audit({
      featureId: "feat_kestrel_v7",
      minOfflineEvalScore: 0.91,
      canaryPercentage: 5,
      latencyCircuitBreakerMs: 2500,
      automatedRollbackTrigger: "error_rate > 0.02 over 5m window",
    });
    expect(res.passed).toBe(true);
    expect(res.violations).toHaveLength(0);
  });

  it("flags specifications failing safety guardrails", () => {
    const auditor = new exMod.SafetyRolloutAuditor();
    const res = auditor.audit({
      featureId: "feat_unsafe_agent",
      minOfflineEvalScore: 0.78, // Below 0.85
      canaryPercentage: 50, // Above 20%
      latencyCircuitBreakerMs: 8000, // Above 4000ms
      automatedRollbackTrigger: "", // Missing
    });
    expect(res.passed).toBe(false);
    expect(res.violations).toContain(
      "minOfflineEvalScore_must_be_at_least_0.85",
    );
    expect(res.violations).toContain(
      "canaryPercentage_must_be_between_1_and_20",
    );
    expect(res.violations).toContain(
      "latencyCircuitBreakerMs_must_be_under_4000ms",
    );
    expect(res.violations).toContain("automatedRollbackTrigger_required");
  });
});
