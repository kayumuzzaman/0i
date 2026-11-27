import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 30.1: pass@k vs pass^k Reliability Metrics", () => {
  it("calculates pass@k and pass^k for high consistency runs", () => {
    const runs = [true, true, true, true, true]; // 100% pass rate
    const res = exMod.calculatePassReliability(runs, 5);

    expect(res.p).toBe(1.0);
    expect(res.passAtK).toBe(1.0);
    expect(res.passPowerK).toBe(1.0);
    expect(res.isDeceptivelyReliable).toBe(false);
  });

  it("identifies deceptive reliability where pass@k is high but pass^k is fragile", () => {
    // 70% pass rate: Best of 5 is 99.7%, but pass^5 is only 16.8%
    const runs = [
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      false,
      false,
      false,
    ];
    const res = exMod.calculatePassReliability(runs, 5);

    expect(res.p).toBe(0.7);
    expect(res.passAtK).toBeGreaterThanOrEqual(0.95);
    expect(res.passPowerK).toBeLessThan(0.25);
    expect(res.isDeceptivelyReliable).toBe(true);
  });

  it("handles empty or degenerate runs gracefully", () => {
    const res = exMod.calculatePassReliability([], 5);
    expect(res.p).toBe(0.0);
    expect(res.passAtK).toBe(0.0);
    expect(res.passPowerK).toBe(0.0);
  });
});
