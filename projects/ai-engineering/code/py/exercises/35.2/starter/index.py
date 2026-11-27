"""Exercise 35.2 Starter: Canary Traffic Splitter with Automated Rollback."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class VersionStats:
    calls: int
    errors: int
    error_rate: float


class CanaryTrafficSplitter:
    def __init__(
        self,
        baseline_version: str,
        candidate_version: str,
        initial_canary_percent: int = 10,
        max_error_rate_threshold: float = 0.2,
        min_calls_before_evaluation: int = 5,
    ) -> None:
        self.baseline_version = baseline_version
        self.candidate_version = candidate_version
        self.canary_percent = initial_canary_percent
        self.max_error_rate_threshold = max_error_rate_threshold
        self.min_calls_before_evaluation = min_calls_before_evaluation
        self.is_rolled_back = False
        self.rollback_reason: str | None = None

    def hash_user_id(self, user_id: str) -> int:
        # TODO: Hash user_id to deterministic bucket 0..99
        return 0

    def resolve_version(self, user_id: str) -> str:
        # TODO: Return candidate or baseline based on bucket, or baseline if rolled back
        return ""

    def record_result(self, version: str, success: bool) -> None:
        # TODO: Record outcome, check if candidate error rate exceeds threshold, and rollback
        pass

    def get_stats(self, version: str) -> VersionStats:
        # TODO: Return call count, error count, and error rate
        return VersionStats(calls=0, errors=0, error_rate=0.0)
