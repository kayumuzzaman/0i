"""Exercise 41.3 Solution: Metric Drift Detector & Alerting."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class DriftStatus:
    has_drift: bool
    baseline: float
    current_mean: float
    drift_percent: float
    severity: str


class MetricDriftDetector:
    def __init__(self, baseline: float, window_size: int = 50) -> None:
        self.baseline = baseline
        # How many of the latest values count.
        self.window_size = window_size
        self.values: list[float] = []

    def record(self, value: float) -> None:
        # Keep the window only: old good values would hide a new problem.
        self.values = [*self.values, value][-self.window_size :]

    def evaluate_drift(self, threshold_percent: float = 15.0) -> DriftStatus:
        if not self.values:
            return DriftStatus(
                has_drift=False,
                baseline=self.baseline,
                current_mean=self.baseline,
                drift_percent=0.0,
                severity="NONE",
            )

        current_mean = sum(self.values) / len(self.values)
        # Higher is better, so only a fall is drift. The sign stays: a metric that
        # got better has a negative drift.
        delta = self.baseline - current_mean
        drift_percent = (delta / self.baseline) * 100.0 if self.baseline > 0 else 0.0
        has_drift = drift_percent >= threshold_percent

        severity = "NONE"
        if has_drift:
            severity = "CRITICAL" if drift_percent >= 20.0 else "WARNING"

        return DriftStatus(
            has_drift=has_drift,
            baseline=self.baseline,
            current_mean=current_mean,
            drift_percent=drift_percent,
            severity=severity,
        )
