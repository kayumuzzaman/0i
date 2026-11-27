import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 31.3: Sliding-Window Semantic Drift Detector", () => {
  const baseline = [1.0, 0.0, 0.0];

  it("detects when window distribution remains stable", () => {
    const window = [
      [0.98, 0.02, 0.0],
      [0.95, 0.05, 0.0],
    ];
    const report = exMod.detectWindowDrift(baseline, window, 0.15);
    expect(report.alert).toBe(false);
    expect(report.windowDistance).toBeLessThan(0.05);
  });

  it("detects drift and fires alert when centroid shifts significantly", () => {
    const driftedWindow = [
      [0.1, 0.9, 0.0],
      [0.2, 0.8, 0.1],
    ];
    const report = exMod.detectWindowDrift(baseline, driftedWindow, 0.2);
    expect(report.alert).toBe(true);
    expect(report.windowDistance).toBeGreaterThan(0.5);
    expect(report.message).toContain("exceeds threshold");
  });
});
