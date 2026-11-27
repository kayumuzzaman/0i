"""Exercise 29.3 Solution: Position-Debiased Pairwise LLM Judge & Confidence Interval."""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

JudgePreference = Literal["first", "second", "tie"]
PairwiseWinner = Literal["A", "B", "tie", "position_bias"]

RawJudgeFn = Callable[[str, str, str], JudgePreference]


@dataclass
class PairwiseResult:
    order1_preference: JudgePreference
    order2_preference: JudgePreference
    debiased_winner: PairwiseWinner
    has_position_bias: bool


@dataclass
class ConfidenceInterval:
    win_rate: float
    ci_lower: float
    ci_upper: float
    sample_size: int


def evaluate_pairwise(
    prompt: str,
    response_a: str,
    response_b: str,
    judge_fn: RawJudgeFn,
) -> PairwiseResult:
    # Pass 1: A first, B second
    order1 = judge_fn(prompt, response_a, response_b)

    # Pass 2: B first, A second (swapped)
    order2 = judge_fn(prompt, response_b, response_a)

    debiased_winner: PairwiseWinner = "tie"
    has_position_bias = False

    if order1 == "first" and order2 == "second":
        debiased_winner = "A"
    elif order1 == "second" and order2 == "first":
        debiased_winner = "B"
    elif order1 == "first" and order2 == "first" or order1 == "second" and order2 == "second":
        debiased_winner = "position_bias"
        has_position_bias = True
    else:
        debiased_winner = "tie"

    return PairwiseResult(
        order1_preference=order1,
        order2_preference=order2,
        debiased_winner=debiased_winner,
        has_position_bias=has_position_bias,
    )


def compute_win_rate_ci(
    wins_a: int, total_trials: int, z: float = 1.96
) -> ConfidenceInterval:
    if total_trials <= 0:
        return ConfidenceInterval(
            win_rate=0.0, ci_lower=0.0, ci_upper=0.0, sample_size=0
        )

    p = wins_a / total_trials
    se = math.sqrt((p * (1.0 - p)) / total_trials)
    margin = z * se

    ci_lower = max(0.0, round(p - margin, 2))
    ci_upper = min(1.0, round(p + margin, 2))

    return ConfidenceInterval(
        win_rate=round(p, 2),
        ci_lower=ci_lower,
        ci_upper=ci_upper,
        sample_size=total_trials,
    )
