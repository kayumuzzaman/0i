"""Exercise 29.3 Starter: Position-Debiased Pairwise LLM Judge & Confidence Interval."""

from __future__ import annotations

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
    # TODO: Perform position-swapped pairwise evaluation
    return PairwiseResult(
        order1_preference="tie",
        order2_preference="tie",
        debiased_winner="tie",
        has_position_bias=False,
    )


def compute_win_rate_ci(
    wins_a: int, total_trials: int, z: float = 1.96
) -> ConfidenceInterval:
    # TODO: Compute the win rate and its 95% Wilson score interval, to 4 places
    return ConfidenceInterval(
        win_rate=0.0,
        ci_lower=0.0,
        ci_upper=0.0,
        sample_size=total_trials,
    )
