"""Exercise 41.1 Solution: Retrieval Recall@k & Mean Reciprocal Rank (MRR)."""

from __future__ import annotations


class RetrievalMetricsEvaluator:
    def compute_recall_at_k(
        self,
        retrieved_per_query: list[list[str]],
        relevant_per_query: list[list[str]],
        k: int,
    ) -> float:
        if not retrieved_per_query or len(retrieved_per_query) != len(relevant_per_query):
            return 0.0

        total_recall = 0.0
        for i in range(len(retrieved_per_query)):
            top_k = retrieved_per_query[i][:k]
            relevant = relevant_per_query[i]
            if not relevant:
                continue

            matched = [doc_id for doc_id in top_k if doc_id in relevant]
            total_recall += len(matched) / len(relevant)

        return total_recall / len(retrieved_per_query)

    def compute_mrr(
        self,
        retrieved_per_query: list[list[str]],
        relevant_per_query: list[list[str]],
    ) -> float:
        if not retrieved_per_query or len(retrieved_per_query) != len(relevant_per_query):
            return 0.0

        total_rr = 0.0
        for i in range(len(retrieved_per_query)):
            retrieved = retrieved_per_query[i]
            relevant = relevant_per_query[i]
            if not relevant:
                continue

            first_rank = 0
            for rank, doc_id in enumerate(retrieved, start=1):
                if doc_id in relevant:
                    first_rank = rank
                    break

            if first_rank > 0:
                total_rr += 1.0 / first_rank

        return total_rr / len(retrieved_per_query)
