"""Exercise 27.3: KL Divergence Loss for Distillation.

Computes softened softmax distributions, KL divergence scaled by T^2, and total distillation loss.
"""

from __future__ import annotations

import math
from typing import TypedDict


class DistillationLossResult(TypedDict):
    ceLoss: float
    kdLoss: float
    totalLoss: float
    studentProbs: list[float]
    teacherProbs: list[float]
    ce_loss: float
    kd_loss: float
    total_loss: float
    student_probs: list[float]
    teacher_probs: list[float]


def _softmax(logits: list[float], temperature: float) -> list[float]:
    scaled = [l / temperature for l in logits]
    max_l = max(scaled)
    exps = [math.exp(l - max_l) for l in scaled]
    total = sum(exps)
    return [e / total for e in exps]


def compute_distillation_loss(
    student_logits: list[float],
    teacher_logits: list[float],
    target_index: int,
    temperature: float = 2.0,
    alpha: float = 0.5,
) -> dict[str, float | list[float]]:
    if len(student_logits) != len(teacher_logits) or len(student_logits) == 0:
        raise ValueError("Student and teacher logits must have matching non-zero lengths")
    if target_index < 0 or target_index >= len(student_logits):
        raise ValueError("target_index is out of bounds")
    if temperature <= 0:
        raise ValueError("Temperature must be positive")

    # 1. Task cross-entropy at T=1
    standard_probs = _softmax(student_logits, 1.0)
    ce_loss = -math.log(max(standard_probs[target_index], 1e-12))

    # 2. Softened distributions at T
    student_soft = _softmax(student_logits, temperature)
    teacher_soft = _softmax(teacher_logits, temperature)

    # 3. KL divergence: sum( p_t * (log(p_t) - log(p_s)) )
    kl = 0.0
    for p_t, p_s in zip(teacher_soft, student_soft, strict=True):
        pt_safe = max(p_t, 1e-12)
        ps_safe = max(p_s, 1e-12)
        kl += pt_safe * (math.log(pt_safe) - math.log(ps_safe))

    kd_loss = kl * (temperature * temperature)
    total_loss = (1.0 - alpha) * ce_loss + alpha * kd_loss

    return {
        "ceLoss": ce_loss,
        "kdLoss": kd_loss,
        "totalLoss": total_loss,
        "studentProbs": student_soft,
        "teacherProbs": teacher_soft,
        "ce_loss": ce_loss,
        "kd_loss": kd_loss,
        "total_loss": total_loss,
        "student_probs": student_soft,
        "teacher_probs": teacher_soft,
    }


computeDistillationLoss = compute_distillation_loss
