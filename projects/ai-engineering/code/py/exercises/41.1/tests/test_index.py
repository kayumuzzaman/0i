"""Tests for Exercise 41.1: Retrieval Recall@k & MRR."""

import pytest

from bookrun.target import load

ex = load("index")


def test_calculates_recall_and_mrr() -> None:
    evaluator = ex.RetrievalMetricsEvaluator()

    retrieved = [
        ["doc_auth", "doc_rbac", "doc_oauth"],
        ["doc_sql", "doc_redis", "doc_mongo"],
    ]
    relevant = [
        ["doc_rbac"],  # rank 2 -> RR = 0.5
        ["doc_redis"],  # rank 2 -> RR = 0.5
    ]

    recall_at_1 = evaluator.compute_recall_at_k(retrieved, relevant, 1)
    assert recall_at_1 == 0.0

    recall_at_2 = evaluator.compute_recall_at_k(retrieved, relevant, 2)
    assert recall_at_2 == 1.0

    mrr = evaluator.compute_mrr(retrieved, relevant)
    assert pytest.approx(mrr, 0.01) == 0.5
