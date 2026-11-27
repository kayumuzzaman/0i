"""Exercise 43.2 Solution: Canary Circuit Breaker."""

from __future__ import annotations


class CanaryCircuitBreaker:
    def __init__(self, max_consecutive_errors: int = 3) -> None:
        self.max_consecutive_errors = max_consecutive_errors
        self.consecutive_errors = 0
        self.tripped = False

    def record_outcome(self, success: bool) -> None:
        if success:
            self.consecutive_errors = 0
        else:
            self.consecutive_errors += 1
            if self.consecutive_errors >= self.max_consecutive_errors:
                self.tripped = True

    def is_tripped(self) -> bool:
        return self.tripped

    def reset(self) -> None:
        self.consecutive_errors = 0
        self.tripped = False
