"""Tests for Exercise 41.2: Claim Groundedness & Faithfulness Evaluator."""

import pytest

from bookrun.target import load

ex = load("index")


def test_evaluates_faithfulness_and_detects_ungrounded() -> None:
    evaluator = ex.FaithfulnessEvaluator()
    context = (
        "PostgreSQL primary database operates on port 5432 with replication "
        "streaming to replicas in us-west-2."
    )

    claims = [
        "PostgreSQL operates on port 5432.",
        "PostgreSQL streams replication to replicas in us-west-2.",
        "PostgreSQL automatically purges WAL logs after 12 hours.",
    ]

    result = evaluator.evaluate_claims(claims, context)
    assert pytest.approx(result.score, 0.01) == 2 / 3
    assert len(result.grounded_claims) == 2
    assert len(result.ungrounded_claims) == 1
    assert "WAL logs" in result.ungrounded_claims[0]
