"""Tests for Exercise 29.3: Pairwise Evaluation with Position Debiasing."""

from __future__ import annotations

from bookrun.target import load

ex_mod = load("index")

PROMPT = "How do I clear the staging Redis cache?"
RESP_A = "Run `kubectl exec -it redis-0 -- redis-cli flushall` on staging."
RESP_B = "Restart the server."


def test_identifies_consistent_winner() -> None:
    def fair_judge(_p: str, first: str, _second: str) -> str:
        return "first" if "redis-cli" in first else "second"

    result = ex_mod.evaluate_pairwise(PROMPT, RESP_A, RESP_B, fair_judge)
    assert result.debiased_winner == "A"
    assert result.has_position_bias is False


def test_detects_position_bias() -> None:
    def biased_judge(_p: str, _first: str, _second: str) -> str:
        return "first"

    result = ex_mod.evaluate_pairwise(PROMPT, RESP_A, RESP_B, biased_judge)
    assert result.has_position_bias is True
    assert result.debiased_winner == "position_bias"


def test_computes_win_rate_ci() -> None:
    ci = ex_mod.compute_win_rate_ci(70, 100)
    assert ci.win_rate == 0.7
    assert ci.ci_lower < 0.7
    assert ci.ci_lower > 0.6
    assert ci.ci_upper > 0.7
    assert ci.ci_upper < 0.8
    # The Wilson interval, to 4 places.
    assert ci.ci_lower == 0.6041
    assert ci.ci_upper == 0.7811


def test_keeps_a_real_width_at_all_wins_and_no_wins() -> None:
    # The Wald interval collapses to [1, 1] and [0, 0] here; Wilson does not.
    all_wins = ex_mod.compute_win_rate_ci(10, 10)
    assert all_wins.win_rate == 1.0
    assert all_wins.ci_upper == 1.0
    assert all_wins.ci_lower == 0.7225
    no_wins = ex_mod.compute_win_rate_ci(0, 8)
    assert no_wins.win_rate == 0.0
    assert no_wins.ci_lower == 0.0
    assert no_wins.ci_upper == 0.3244


def test_narrows_as_the_sample_grows() -> None:
    small = ex_mod.compute_win_rate_ci(9, 10)
    large = ex_mod.compute_win_rate_ci(90, 100)
    assert small.ci_upper - small.ci_lower > large.ci_upper - large.ci_lower
    assert 0.0 <= small.ci_lower <= small.win_rate <= small.ci_upper <= 1.0
