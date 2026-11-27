"""Tests for Exercise 27.3: Distillation KL Divergence Loss."""

from __future__ import annotations

import math

import pytest

from bookrun.target import load

ex = load("index")


def test_computes_softened_probabilities_and_combined_loss() -> None:
    student_logits = [2.0, 1.0, 0.1]
    teacher_logits = [3.0, 1.5, 0.2]
    target = 0
    temp = 2.0
    alpha = 0.5

    res = ex.compute_distillation_loss(student_logits, teacher_logits, target, temp, alpha)

    ce = float(res["ceLoss"])
    kd = float(res["kdLoss"])
    tot = float(res["totalLoss"])

    assert math.isclose(ce, 0.417, abs_tol=1e-3)
    assert kd > 0
    assert math.isclose(tot, (1 - alpha) * ce + alpha * kd, rel_tol=1e-4)

    student_probs = res["studentProbs"]
    assert len(student_probs) == 3
    assert math.isclose(sum(student_probs), 1.0, rel_tol=1e-5)


def test_handles_identical_student_and_teacher_distributions_with_zero_kl_loss() -> None:
    logits = [1.5, 0.5, -0.5]
    res = ex.compute_distillation_loss(logits, logits, 0, 2.0, 0.5)

    assert math.isclose(float(res["kdLoss"]), 0.0, abs_tol=1e-5)
    assert math.isclose(float(res["totalLoss"]), 0.5 * float(res["ceLoss"]), rel_tol=1e-4)


def test_rejects_mismatched_logit_lengths_or_invalid_target_index() -> None:
    with pytest.raises(ValueError):
        ex.compute_distillation_loss([1.0], [1.0, 2.0], 0)

    with pytest.raises(ValueError):
        ex.compute_distillation_loss([1.0, 2.0], [1.0, 2.0], 5)
