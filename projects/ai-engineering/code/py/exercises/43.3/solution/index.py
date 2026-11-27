"""Exercise 43.3 Solution: Model Migration Evaluator."""

from __future__ import annotations

from typing import TypedDict


class MigrationResult(TypedDict):
    promote: bool
    delta: float


def evaluate_migration(
    baseline_scores: list[float], candidate_scores: list[float], min_delta: float
) -> MigrationResult:
    b_avg = sum(baseline_scores) / (len(baseline_scores) or 1)
    c_avg = sum(candidate_scores) / (len(candidate_scores) or 1)
    delta = round(c_avg - b_avg, 4)
    return {
        "promote": delta >= min_delta,
        "delta": delta,
    }
