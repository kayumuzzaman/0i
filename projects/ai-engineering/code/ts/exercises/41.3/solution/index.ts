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

  constructor(private baseline: number) {}

  record(value: number): void {
    this.values.push(value);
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
    const delta = this.baseline - currentMean;
    const driftPercent =
      this.baseline > 0 ? (Math.abs(delta) / this.baseline) * 100 : 0;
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
