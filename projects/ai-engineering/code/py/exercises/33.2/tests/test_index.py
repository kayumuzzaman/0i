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
