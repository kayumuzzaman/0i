"""Tests for Exercise 41.3: Metric Drift Detector & Alerting."""

import pytest

from bookrun.target import load

ex = load("index")


def test_tracks_metric_drift_and_triggers_alarms() -> None:
    detector = ex.MetricDriftDetector(0.90)

    # Stable readings
    for _ in range(10):
        detector.record(0.88)
    stable = detector.evaluate_drift(15.0)
    assert stable.has_drift is False
    assert stable.severity == "NONE"

    # Degraded readings triggering critical drift (>20%)
    degraded_detector = ex.MetricDriftDetector(0.90)
    for _ in range(10):
        degraded_detector.record(0.70)
    degraded = degraded_detector.evaluate_drift(15.0)
    assert degraded.has_drift is True
    assert pytest.approx(degraded.drift_percent, 0.1) == 22.22
    assert degraded.severity == "CRITICAL"
