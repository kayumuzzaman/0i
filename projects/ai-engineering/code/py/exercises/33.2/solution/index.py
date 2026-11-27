"""Exercise 33.2 Solution: Counterfactual Fairness Evaluator."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class ImpactReport:
    ratio: float
    compliant: bool


class CounterfactualFairnessEvaluator:
    def compute_disparate_impact(self, rate_a: float, rate_b: float) -> ImpactReport:
        min_rate = min(rate_a, rate_b)
        max_rate = max(rate_a, rate_b)
        ratio = min_rate / max_rate if max_rate > 0 else 1.0
        return ImpactReport(ratio=ratio, compliant=ratio >= 0.8)
