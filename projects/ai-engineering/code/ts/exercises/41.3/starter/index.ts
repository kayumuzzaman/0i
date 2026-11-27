/**
 * Exercise 41.3 Starter: Metric Drift Detector & Alerting
 */

export interface DriftStatus {
  hasDrift: boolean;
  baseline: number;
  currentMean: number;
  driftPercent: number;
  severity: "NONE" | "WARNING" | "CRITICAL";
}

export class MetricDriftDetector {
  constructor(baseline: number) {
    void baseline; // Part of the exercise API; drift math is a TODO.
  }

  record(_value: number): void {
    // TODO: Record observation
  }

  evaluateDrift(_thresholdPercent = 15.0): DriftStatus {
    // TODO: Calculate current mean, drift percentage relative to baseline, and severity
    return {
      hasDrift: false,
      baseline: 0,
      currentMean: 0,
      driftPercent: 0,
      severity: "NONE",
    };
  }
}
