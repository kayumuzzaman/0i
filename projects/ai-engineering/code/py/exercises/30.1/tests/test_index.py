"""Tests for Exercise 30.1: pass@k vs pass^k Reliability Metrics."""

from __future__ import annotations

from bookrun.target import load

ex_mod = load("index")


def test_calculates_high_consistency() -> None:
    runs = [True, True, True, True, True]
    res = ex_mod.calculate_pass_reliability(runs, 5)

    assert res.p == 1.0
    assert res.pass_at_k == 1.0
    assert res.pass_power_k == 1.0
    assert res.is_deceptively_reliable is False


def test_identifies_deceptive_reliability() -> None:
    runs = [True, True, True, True, True, True, True, False, False, False]
    res = ex_mod.calculate_pass_reliability(runs, 5)

    assert res.p == 0.7
    assert res.pass_at_k >= 0.95
    assert res.pass_power_k < 0.25
    assert res.is_deceptively_reliable is True


def test_handles_empty_runs() -> None:
    res = ex_mod.calculate_pass_reliability([], 5)
    assert res.p == 0.0
    assert res.pass_at_k == 0.0
    assert res.pass_power_k == 0.0
