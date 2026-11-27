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
