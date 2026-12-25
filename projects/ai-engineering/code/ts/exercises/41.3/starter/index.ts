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
  /** `windowSize`: how many of the latest values count. */
  constructor(baseline: number, windowSize = 50) {
    void baseline; // Part of the exercise API; drift math is a TODO.
    void windowSize;
  }

  record(_value: number): void {
    // TODO: Record observation, and keep only the last windowSize values
  }

  evaluateDrift(_thresholdPercent = 15.0): DriftStatus {
    // TODO: Calculate the mean of the window, the drop below the baseline in percent (with
    // its sign: an improvement is no drift), and the severity (CRITICAL from 20%)
    return {
      hasDrift: false,
      baseline: 0,
      currentMean: 0,
      driftPercent: 0,
      severity: "NONE",
    };
  }
}
