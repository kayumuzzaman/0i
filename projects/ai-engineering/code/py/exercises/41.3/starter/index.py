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
    def __init__(self, baseline: float, window_size: int = 50) -> None:
        self.baseline = baseline
        # How many of the latest values count.
        self.window_size = window_size

    def record(self, _value: float) -> None:
        # TODO: Record observation, and keep only the last window_size values
        pass

    def evaluate_drift(self, _threshold_percent: float = 15.0) -> DriftStatus:
        # TODO: Calculate the mean of the window, the drop below the baseline in percent (with
        # its sign: an improvement is no drift), and the severity (CRITICAL from 20%)
        return DriftStatus()
