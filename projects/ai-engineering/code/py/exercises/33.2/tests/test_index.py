"""Tests for Exercise 33.2: Counterfactual Fairness Evaluator."""

import pytest

from bookrun.target import load

ex = load("index")


def test_computes_disparate_impact() -> None:
    evaluator = ex.CounterfactualFairnessEvaluator()

    compliant = evaluator.compute_disparate_impact(0.85, 0.80)
    assert compliant.compliant is True
    assert pytest.approx(compliant.ratio, 0.01) == 0.941

    biased = evaluator.compute_disparate_impact(0.90, 0.60)
    assert biased.compliant is False
    assert pytest.approx(biased.ratio, 0.01) == 0.667


def test_fails_an_audit_in_which_the_decisions_change_although_the_rates_are_equal() -> None:
    evaluator = ex.CounterfactualFairnessEvaluator()

    def audit(*pairs: tuple[bool, bool]) -> tuple[float, int, bool]:
        report = evaluator.audit_pairs([ex.DecisionPair(a, b) for a, b in pairs])
        return report.ratio, report.flipped_pairs, report.compliant

    assert audit((True, True), (False, False)) == (1.0, 0, True)
    # Each pair flips, in opposite directions: 50% against 50%.
    assert audit((True, False), (False, True)) == (1.0, 2, False)
    # One flip in ten pairs: the ratio of 0.9 alone would pass.
    assert audit(*[(True, True)] * 9, (True, False)) == (0.9, 1, False)
