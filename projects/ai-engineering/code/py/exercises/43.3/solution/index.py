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
    # No scores on either side is no evidence: never promote on it.
    has_scores = bool(baseline_scores) and bool(candidate_scores)
    return {
        "promote": has_scores and delta >= min_delta,
        "delta": delta,
    }
