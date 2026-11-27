"""Exercise 33.2 Starter: Counterfactual Fairness Evaluator."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class ImpactReport:
    ratio: float = 0.0
    compliant: bool = False


class CounterfactualFairnessEvaluator:
    def compute_disparate_impact(self, _rate_a: float, _rate_b: float) -> ImpactReport:
        # TODO: Calculate four-fifths disparate impact ratio and compliance
        return ImpactReport()
