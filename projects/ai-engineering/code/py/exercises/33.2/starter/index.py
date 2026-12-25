"""Exercise 33.2 Starter: Counterfactual Fairness Evaluator."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class ImpactReport:
    ratio: float = 0.0
    compliant: bool = False


@dataclass
class DecisionPair:
    """The decisions on two inputs that differ only in a demographic marker."""

    baseline: bool
    counterfactual: bool


@dataclass
class PairAuditReport:
    ratio: float = 0.0
    flipped_pairs: int = 0
    compliant: bool = False


class CounterfactualFairnessEvaluator:
    def compute_disparate_impact(self, _rate_a: float, _rate_b: float) -> ImpactReport:
        # TODO: Calculate four-fifths disparate impact ratio and compliance
        return ImpactReport()

    def audit_pairs(self, _pairs: list[DecisionPair]) -> PairAuditReport:
        # TODO: Compute the ratio from the two approval rates and count the pairs in which the
        # decision changed. Compliant needs both: the four-fifths line, and no changed decision
        return PairAuditReport()
