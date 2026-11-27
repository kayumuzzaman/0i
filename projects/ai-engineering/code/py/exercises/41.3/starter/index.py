"""Exercise 41.3 Starter: Metric Drift Detector & Alerting."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class DriftStatus:
    has_drift: bool = False
    baseline: float = 0.0
    current_mean: float = 0.0
    drift_percent: float = 0.0
    severity: str = "NONE"


class MetricDriftDetector:
    def __init__(self, baseline: float) -> None:
        self.baseline = baseline

    def record(self, _value: float) -> None:
        # TODO: Record observation
        pass

    def evaluate_drift(self, _threshold_percent: float = 15.0) -> DriftStatus:
        # TODO: Calculate current mean, drift percentage relative to baseline, and severity
        return DriftStatus()
