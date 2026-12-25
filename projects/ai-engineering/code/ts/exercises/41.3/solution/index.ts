/**
 * Exercise 41.3 Solution: Metric Drift Detector & Alerting
 */

export interface DriftStatus {
  hasDrift: boolean;
  baseline: number;
  currentMean: number;
  driftPercent: number;
  severity: "NONE" | "WARNING" | "CRITICAL";
}

export class MetricDriftDetector {
  private values: number[] = [];

  /** `windowSize`: how many of the latest values count. */
  constructor(
    private baseline: number,
    private windowSize = 50,
  ) {}

  record(value: number): void {
    // Keep the window only: old good values would hide a new problem.
    this.values = [...this.values, value].slice(-this.windowSize);
  }

  evaluateDrift(thresholdPercent = 15.0): DriftStatus {
    if (this.values.length === 0) {
      return {
        hasDrift: false,
        baseline: this.baseline,
        currentMean: this.baseline,
        driftPercent: 0,
        severity: "NONE",
      };
    }

    const currentMean =
      this.values.reduce((sum, v) => sum + v, 0) / this.values.length;
    // Higher is better, so only a fall is drift. The sign stays: a metric that
    // got better has a negative drift.
    const delta = this.baseline - currentMean;
    const driftPercent = this.baseline > 0 ? (delta / this.baseline) * 100 : 0;
    const hasDrift = driftPercent >= thresholdPercent;

    let severity: "NONE" | "WARNING" | "CRITICAL" = "NONE";
    if (hasDrift) {
      severity = driftPercent >= 20.0 ? "CRITICAL" : "WARNING";
    }

    return {
      hasDrift,
      baseline: this.baseline,
      currentMean,
      driftPercent,
      severity,
    };
  }
}
