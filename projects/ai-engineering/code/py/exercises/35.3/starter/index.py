"""Exercise 35.3 Starter: Shadow Model Comparator for Live Production Traffic."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class ShadowQuery:
    request_id: str
    prompt: str
    baseline_response: str
    baseline_latency_ms: int
    baseline_cost_usd: float
    candidate_response: str
    candidate_latency_ms: int
    candidate_cost_usd: float


@dataclass
class ShadowComparison:
    request_id: str
    latency_delta_ms: int
    cost_delta_usd: float
    word_similarity: float
    is_agreement: bool


@dataclass
class AggregateShadowMetrics:
    total_shadowed: int
    mean_latency_delta_ms: float
    net_cost_savings_usd: float
    agreement_rate: float


def compute_word_jaccard(s1: str, s2: str) -> float:
    # TODO: Compute word-level Jaccard similarity between two response strings
    return 0.0


class ShadowComparator:
    def __init__(self, agreement_threshold: float = 0.6) -> None:
        self.agreement_threshold = agreement_threshold

    def compare(self, query: ShadowQuery) -> ShadowComparison:
        # TODO: Compare candidate vs baseline latency, cost delta, and similarity
        return ShadowComparison(
            request_id="",
            latency_delta_ms=0,
            cost_delta_usd=0.0,
            word_similarity=0.0,
            is_agreement=False,
        )

    def get_aggregate_metrics(self) -> AggregateShadowMetrics:
        # TODO: Aggregate mean latency delta, net cost savings, and agreement rate
        return AggregateShadowMetrics(
            total_shadowed=0,
            mean_latency_delta_ms=0.0,
            net_cost_savings_usd=0.0,
            agreement_rate=0.0,
        )
