"""Tests for Exercise 29.2: Tri-Metric Summary Evaluation."""

from __future__ import annotations

from bookrun.target import load

ex_mod = load("index")

REF = "The incident was resolved by flushing the Redis cache and restarting worker pods."
GOOD_PRED = "The incident was resolved after clearing Redis cache and restarting worker pods."
BAD_PRED = "User authentication failed due to invalid JWT session token expiry."


def test_computes_rouge_l() -> None:
    good_rouge = ex_mod.compute_rouge_l(GOOD_PRED, REF)
    bad_rouge = ex_mod.compute_rouge_l(BAD_PRED, REF)

    assert good_rouge >= 0.65
    assert bad_rouge < 0.2


def test_computes_token_cosine() -> None:
    good_sim = ex_mod.compute_token_cosine(GOOD_PRED, REF)
    bad_sim = ex_mod.compute_token_cosine(BAD_PRED, REF)

    assert good_sim > 0.7
    assert bad_sim < 0.1


def test_evaluates_summary_metrics() -> None:
    scores = ex_mod.score_summary(GOOD_PRED, REF, 5)
    assert scores.judge_score >= 4
    assert scores.judge_error <= 1

    bad_scores = ex_mod.score_summary(BAD_PRED, REF, 1)
    assert bad_scores.judge_score <= 2
    assert bad_scores.judge_error <= 1
