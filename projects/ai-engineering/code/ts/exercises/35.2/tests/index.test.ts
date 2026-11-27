import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 35.2: Canary Traffic Splitter with Automated Rollback", () => {
  it("determines deterministic user routing based on hash and canary percent", () => {
    const splitter = new exMod.CanaryTrafficSplitter(
      "v1.0",
      "v2.0-rc",
      25,
      0.2,
      5,
    );

    const v1 = splitter.resolveVersion("alice");
    const v2 = splitter.resolveVersion("alice");
    expect(v1).toBe(v2);

    // Baseline fallback if canary is 0
    splitter.canaryPercent = 0;
    expect(splitter.resolveVersion("alice")).toBe("v1.0");
  });

  it("triggers automated rollback when candidate breaches error rate after min calls", () => {
    const splitter = new exMod.CanaryTrafficSplitter(
      "v1.0",
      "v2.0-rc",
      100,
      0.3,
      5,
    );

    // Record 3 successes and 2 failures -> 2/5 = 40% >= 30% threshold
    splitter.recordResult("v2.0-rc", true);
    splitter.recordResult("v2.0-rc", true);
    splitter.recordResult("v2.0-rc", true);
    splitter.recordResult("v2.0-rc", false);
    expect(splitter.isRolledBack).toBe(false); // Only 4 calls, min is 5

    splitter.recordResult("v2.0-rc", false); // 5th call: 2/5 = 40%
    expect(splitter.isRolledBack).toBe(true);
    expect(splitter.canaryPercent).toBe(0);
    expect(splitter.rollbackReason).toContain("Candidate error rate 40.0%");

    // Immediately diverts all requests to baseline
    expect(splitter.resolveVersion("any-user")).toBe("v1.0");
  });

  it("retains candidate release when error rate remains below threshold", () => {
    const splitter = new exMod.CanaryTrafficSplitter(
      "v1.0",
      "v2.0-rc",
      100,
      0.25,
      5,
    );

    for (let i = 0; i < 9; i++) {
      splitter.recordResult("v2.0-rc", true);
    }
    splitter.recordResult("v2.0-rc", false); // 1 error out of 10 = 10% < 25%

    expect(splitter.isRolledBack).toBe(false);
    expect(splitter.canaryPercent).toBe(100);
    const stats = splitter.getStats("v2.0-rc");
    expect(stats.calls).toBe(10);
    expect(stats.errors).toBe(1);
    expect(stats.errorRate).toBeCloseTo(0.1);
  });
});
