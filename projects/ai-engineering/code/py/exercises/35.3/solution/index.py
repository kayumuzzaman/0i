"""Exercise 35.3 Solution: Shadow Model Comparator for Live Production Traffic."""

from __future__ import annotations

import re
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
    words1 = set(re.findall(r"\w+", s1.lower()))
    words2 = set(re.findall(r"\w+", s2.lower()))

    if not words1 and not words2:
        return 1.0
    if not words1 or not words2:
        return 0.0

    intersection = len(words1 & words2)
    union = len(words1 | words2)
    return intersection / union


class ShadowComparator:
    def __init__(self, agreement_threshold: float = 0.6) -> None:
        self.agreement_threshold = agreement_threshold
        self._comparisons: list[ShadowComparison] = []

    def compare(self, query: ShadowQuery) -> ShadowComparison:
        latency_delta = query.candidate_latency_ms - query.baseline_latency_ms
        cost_delta = query.candidate_cost_usd - query.baseline_cost_usd
        similarity = compute_word_jaccard(
            query.baseline_response, query.candidate_response
        )
        is_agreement = similarity >= self.agreement_threshold

        record = ShadowComparison(
            request_id=query.request_id,
            latency_delta_ms=latency_delta,
            cost_delta_usd=cost_delta,
            word_similarity=similarity,
            is_agreement=is_agreement,
        )
        self._comparisons.append(record)
        return record

    def get_aggregate_metrics(self) -> AggregateShadowMetrics:
        total = len(self._comparisons)
        if total == 0:
            return AggregateShadowMetrics(
                total_shadowed=0,
                mean_latency_delta_ms=0.0,
                net_cost_savings_usd=0.0,
                agreement_rate=0.0,
            )

        total_latency_delta = sum(c.latency_delta_ms for c in self._comparisons)
        total_cost_delta = sum(c.cost_delta_usd for c in self._comparisons)
        agreement_count = sum(1 for c in self._comparisons if c.is_agreement)

        return AggregateShadowMetrics(
            total_shadowed=total,
            mean_latency_delta_ms=total_latency_delta / total,
            net_cost_savings_usd=-total_cost_delta,
            agreement_rate=agreement_count / total,
        )
