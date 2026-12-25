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


def test_does_not_report_an_improvement_as_drift() -> None:
    detector = ex.MetricDriftDetector(0.80)
    for _ in range(30):
        detector.record(0.95)
    better = detector.evaluate_drift()
    assert better.current_mean == pytest.approx(0.95)
    assert better.has_drift is False
    assert better.severity == "NONE"


def test_evaluates_a_window_so_a_long_good_history_hides_nothing() -> None:
    detector = ex.MetricDriftDetector(0.92)
    for _ in range(1000):
        detector.record(0.92)
    for _ in range(50):
        detector.record(0.1)
    status = detector.evaluate_drift()
    assert status.current_mean == pytest.approx(0.1)
    assert status.severity == "CRITICAL"

    small = ex.MetricDriftDetector(0.90, 3)
    for value in (0.1, 0.9, 0.9, 0.9):
        small.record(value)
    assert small.evaluate_drift().current_mean == pytest.approx(0.9)
