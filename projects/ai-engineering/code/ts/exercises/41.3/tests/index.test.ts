import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 41.3: Metric Drift Detector & Alerting", () => {
  it("tracks metric drift and triggers appropriate severity alarms", () => {
    const detector = new exMod.MetricDriftDetector(0.9);

    // Stable readings
    for (let i = 0; i < 10; i++) {
      detector.record(0.88);
    }
    const stable = detector.evaluateDrift(15.0);
    expect(stable.hasDrift).toBe(false);
    expect(stable.severity).toBe("NONE");

    // Degraded readings triggering critical drift (>20%)
    const degradedDetector = new exMod.MetricDriftDetector(0.9);
    for (let i = 0; i < 10; i++) {
      degradedDetector.record(0.7); // drift = 0.20 / 0.90 = 22.2%
    }
    const degraded = degradedDetector.evaluateDrift(15.0);
    expect(degraded.hasDrift).toBe(true);
    expect(degraded.driftPercent).toBeCloseTo(22.22, 1);
    expect(degraded.severity).toBe("CRITICAL");
  });
});
