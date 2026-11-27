"""Tests for Exercise 31.3: Sliding-Window Semantic Drift Detector."""

from __future__ import annotations

from bookrun.target import load

ex_mod = load("index")


def test_detects_stable_distribution() -> None:
    baseline = [1.0, 0.0, 0.0]
    window = [
        [0.98, 0.02, 0.0],
        [0.95, 0.05, 0.0],
    ]
    report = ex_mod.detect_window_drift(baseline, window, 0.15)
    assert report.alert is False
    assert report.window_distance < 0.05


def test_detects_drift_and_fires_alert() -> None:
    baseline = [1.0, 0.0, 0.0]
    drifted_window = [
        [0.1, 0.9, 0.0],
        [0.2, 0.8, 0.1],
    ]
    report = ex_mod.detect_window_drift(baseline, drifted_window, 0.2)
    assert report.alert is True
    assert report.window_distance > 0.5
    assert "exceeds threshold" in report.message
