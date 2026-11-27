"""Exercise 27.3: KL Divergence Loss for Distillation.

Starter template.
"""

from __future__ import annotations


def compute_distillation_loss(
    _student_logits: list[float],
    _teacher_logits: list[float],
    _target_index: int,
    _temperature: float = 2.0,
    _alpha: float = 0.5,
) -> dict[str, float | list[float]]:
    # TODO: Compute softmax distributions, CE loss, KL divergence scaled by T^2, and combined loss
    return {
        "ceLoss": 0.0,
        "kdLoss": 0.0,
        "totalLoss": 0.0,
        "studentProbs": [],
        "teacherProbs": [],
        "ce_loss": 0.0,
        "kd_loss": 0.0,
        "total_loss": 0.0,
        "student_probs": [],
        "teacher_probs": [],
    }


computeDistillationLoss = compute_distillation_loss
