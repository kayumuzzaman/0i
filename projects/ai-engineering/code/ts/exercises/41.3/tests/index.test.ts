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

  it("does not report an improvement as drift", () => {
    const detector = new exMod.MetricDriftDetector(0.8);
    for (let i = 0; i < 30; i++) detector.record(0.95);
    const better = detector.evaluateDrift();
    expect(better.currentMean).toBeCloseTo(0.95, 5);
    expect(better.hasDrift).toBe(false);
    expect(better.severity).toBe("NONE");
  });

  it("evaluates a window, so a long good history hides nothing", () => {
    const detector = new exMod.MetricDriftDetector(0.92);
    for (let i = 0; i < 1000; i++) detector.record(0.92);
    for (let i = 0; i < 50; i++) detector.record(0.1);
    const status = detector.evaluateDrift();
    expect(status.currentMean).toBeCloseTo(0.1, 5);
    expect(status.severity).toBe("CRITICAL");

    const small = new exMod.MetricDriftDetector(0.9, 3);
    for (const v of [0.1, 0.9, 0.9, 0.9]) small.record(v);
    expect(small.evaluateDrift().currentMean).toBeCloseTo(0.9, 5);
  });
});
