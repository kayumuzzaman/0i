"""Exercise 35.2 Solution: Canary Traffic Splitter with Automated Rollback."""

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
        self._stats: dict[str, list[int]] = {
            baseline_version: [0, 0],  # [calls, errors]
            candidate_version: [0, 0],
        }

    def hash_user_id(self, user_id: str) -> int:
        h = 0
        for ch in user_id:
            h = ((h << 5) - h) + ord(ch)
            h = h & 0xFFFFFFFF
            if h >= 0x80000000:
                h -= 0x100000000
        return abs(h) % 100

    def resolve_version(self, user_id: str) -> str:
        if self.is_rolled_back or self.canary_percent <= 0:
            return self.baseline_version
        bucket = self.hash_user_id(user_id)
        return (
            self.candidate_version
            if bucket < self.canary_percent
            else self.baseline_version
        )

    def record_result(self, version: str, success: bool) -> None:
        if version not in self._stats:
            self._stats[version] = [0, 0]

        self._stats[version][0] += 1
        if not success:
            self._stats[version][1] += 1

        if version == self.candidate_version and not self.is_rolled_back:
            calls, errors = self._stats[version]
            if calls >= self.min_calls_before_evaluation:
                error_rate = errors / calls
                if error_rate >= self.max_error_rate_threshold:
                    self.is_rolled_back = True
                    self.canary_percent = 0
                    self.rollback_reason = (
                        f"Candidate error rate {error_rate * 100:.1f}% exceeded "
                        f"threshold {self.max_error_rate_threshold * 100:.1f}%"
                    )

    def get_stats(self, version: str) -> VersionStats:
        calls, errors = self._stats.get(version, [0, 0])
        rate = errors / calls if calls > 0 else 0.0
        return VersionStats(calls=calls, errors=errors, error_rate=rate)
