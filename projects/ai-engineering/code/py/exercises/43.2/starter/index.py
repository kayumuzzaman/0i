"""Exercise 43.2 Starter: Canary Circuit Breaker."""

from __future__ import annotations


class CanaryCircuitBreaker:
    def __init__(self, _max_consecutive_errors: int = 3) -> None:
        pass

    def record_outcome(self, _success: bool) -> None:
        # TODO: Track errors and trip circuit breaker
        pass

    def is_tripped(self) -> bool:
        return False

    def reset(self) -> None:
        pass
