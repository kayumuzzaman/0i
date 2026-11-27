"""Exercise 41.1 Starter: Retrieval Recall@k & Mean Reciprocal Rank (MRR)."""

from __future__ import annotations


class RetrievalMetricsEvaluator:
    def compute_recall_at_k(
        self,
        _retrieved_per_query: list[list[str]],
        _relevant_per_query: list[list[str]],
        _k: int,
    ) -> float:
        # TODO: Calculate average Recall@k across all queries
        return 0.0

    def compute_mrr(
        self,
        _retrieved_per_query: list[list[str]],
        _relevant_per_query: list[list[str]],
    ) -> float:
        # TODO: Calculate Mean Reciprocal Rank across all queries
        return 0.0
