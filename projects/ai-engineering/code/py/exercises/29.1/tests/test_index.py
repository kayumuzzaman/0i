"""Tests for Exercise 29.1: Behavioral Perturbation Testing."""

from __future__ import annotations

from bookrun.target import load

ex_mod = load("index")


def robust_classifier(text: str) -> str:
    t = text.lower()
    if "database" in t or "crash" in t or "timeout" in t:
        return "incident"
    if "add" in t or "feature" in t or "please support" in t:
        return "feature_request"
    return "general_inquiry"


def fragile_classifier(text: str) -> str:
    if text == "Database connection timeout in production":
        return "incident"
    return "general_inquiry"


def test_generates_multiple_perturbations() -> None:
    base = "Database connection timeout in the production cluster"
    variants = ex_mod.generate_perturbations(base)
    assert len(variants) >= 3
    assert any(v == base.upper() for v in variants)


def test_reports_robust_classification() -> None:
    base = "Database connection timeout in the production cluster"
    result = ex_mod.measure_robustness(base, robust_classifier)
    assert result.original_label == "incident"
    assert result.flip_rate == 0.0
    assert result.is_robust is True


def test_detects_fragile_classification() -> None:
    base = "Database connection timeout in production"
    result = ex_mod.measure_robustness(base, fragile_classifier)
    assert result.original_label == "incident"
    assert result.flip_rate > 0.5
    assert result.is_robust is False
