"""Tests for Exercise 30.1: measured pass@k and pass^k."""

from __future__ import annotations

import pytest

from bookrun.target import load

ex_mod = load("index")
T, F = True, False


def test_one_task_drawn_without_replacement() -> None:
    r = ex_mod.measure_reliability([[T, T, T, T, F]], 2)
    assert r.pooled_p == pytest.approx(0.8)
    assert r.pass_hat_k == pytest.approx(0.6)  # C(4,2)/C(5,2) = 6/10
    assert r.pass_at_k == 1
    assert r.predicted_pass_hat_k == pytest.approx(0.64)


def test_one_failure_in_five_makes_pass_hat_5_zero() -> None:
    r = ex_mod.measure_reliability([[T, T, T, T, F]], 5)
    assert r.pass_hat_k == 0
    assert r.predicted_pass_hat_k == pytest.approx(0.32768)


def test_average_over_tasks_keeps_clustering_visible() -> None:
    spread = ex_mod.measure_reliability([[T, T, T, F], [T, T, T, F]], 4)
    clustered = ex_mod.measure_reliability([[T, T, T, T], [T, T, F, F]], 4)
    assert spread.pooled_p == pytest.approx(clustered.pooled_p)
    assert spread.pass_hat_k == 0
    assert clustered.pass_hat_k == pytest.approx(0.5)
    assert clustered.pass_at_k == 1


def test_matches_the_chapters_six_tasks() -> None:
    six = [[i < passes for i in range(8)] for passes in (8, 3, 6, 8, 6, 7)]
    assert ex_mod.measure_reliability(six, 8).pass_hat_k == pytest.approx(2 / 6)
    assert ex_mod.measure_reliability(six, 4).pass_hat_k == pytest.approx(0.4881, abs=1e-4)


def test_refuses_fewer_trials_than_k() -> None:
    with pytest.raises(ValueError):
        ex_mod.measure_reliability([[T, T, T]], 5)
    with pytest.raises(ValueError):
        ex_mod.measure_reliability([], 1)
    with pytest.raises(ValueError):
        ex_mod.measure_reliability([[T]], 0)
