"""Exercise 43.3 Starter: Model Migration Evaluator."""

from __future__ import annotations

from typing import TypedDict


class MigrationResult(TypedDict):
    promote: bool
    delta: float


def evaluate_migration(
    _baseline_scores: list[float], _candidate_scores: list[float], _min_delta: float
) -> MigrationResult:
    # TODO: Compute score deltas and compare with min_delta
    return {
        "promote": False,
        "delta": 0.0,
    }
