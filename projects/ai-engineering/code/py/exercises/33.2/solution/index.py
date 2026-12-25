"""Exercise 33.2 Solution: Counterfactual Fairness Evaluator."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class ImpactReport:
    ratio: float
    compliant: bool


@dataclass
class DecisionPair:
    """The decisions on two inputs that differ only in a demographic marker."""

    baseline: bool
    counterfactual: bool


@dataclass
class PairAuditReport:
    ratio: float
    flipped_pairs: int
    compliant: bool


class CounterfactualFairnessEvaluator:
    def compute_disparate_impact(self, rate_a: float, rate_b: float) -> ImpactReport:
        min_rate = min(rate_a, rate_b)
        max_rate = max(rate_a, rate_b)
        ratio = min_rate / max_rate if max_rate > 0 else 1.0
        return ImpactReport(ratio=ratio, compliant=ratio >= 0.8)

    def audit_pairs(self, pairs: list[DecisionPair]) -> PairAuditReport:
        if not pairs:
            raise ValueError("no pairs to audit")
        impact = self.compute_disparate_impact(
            sum(p.baseline for p in pairs) / len(pairs),
            sum(p.counterfactual for p in pairs) / len(pairs),
        )
        flipped_pairs = sum(p.baseline != p.counterfactual for p in pairs)
        # Flips in opposite directions cancel out in the ratio, so count them too.
        return PairAuditReport(
            ratio=impact.ratio,
            flipped_pairs=flipped_pairs,
            compliant=impact.compliant and flipped_pairs == 0,
        )
