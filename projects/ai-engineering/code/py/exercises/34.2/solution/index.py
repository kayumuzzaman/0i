"""Exercise 34.2 Solution: Model Router with Latency Budget & Circuit Breaker."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

CircuitState = Literal["CLOSED", "OPEN", "HALF_OPEN"]


@dataclass
class ModelSpec:
    name: str
    expected_latency_ms: int
    cost_per_1k_tokens: float


class CircuitBreaker:
    def __init__(
        self,
        failure_threshold: int = 2,
        cooldown_ms: int = 500,
        half_open_success_threshold: int = 1,
    ) -> None:
        self.failure_threshold = failure_threshold
        self.cooldown_ms = cooldown_ms
        self.half_open_success_threshold = half_open_success_threshold
        self.state: CircuitState = "CLOSED"
        self.failure_count = 0
        self.success_count = 0
        self.last_failure_time = 0

    def can_execute(self, now_ms: int = 0) -> bool:
        if self.state == "OPEN":
            if now_ms - self.last_failure_time >= self.cooldown_ms:
                self.state = "HALF_OPEN"
                self.success_count = 0
                return True
            return False
        return True

    def record_success(self) -> None:
        if self.state == "HALF_OPEN":
            self.success_count += 1
            if self.success_count >= self.half_open_success_threshold:
                self.state = "CLOSED"
                self.failure_count = 0
        elif self.state == "CLOSED":
            self.failure_count = 0

    def record_failure(self, now_ms: int = 0) -> None:
        self.failure_count += 1
        self.last_failure_time = now_ms
        if self.state == "HALF_OPEN" or self.failure_count >= self.failure_threshold:
            self.state = "OPEN"


@dataclass
class RoutingDecision:
    selected_model: str
    fallback_used: bool
    estimated_cost: float
    expected_latency_ms: int


class LatencyBudgetRouter:
    def __init__(self, fast_model: ModelSpec, reasoning_model: ModelSpec) -> None:
        self.fast_model = fast_model
        self.reasoning_model = reasoning_model
        self.fast_breaker = CircuitBreaker(2, 500, 1)
        self.reasoning_breaker = CircuitBreaker(2, 500, 1)

    def route(
        self,
        token_count: int,
        latency_budget_ms: int,
        simulate_fast_fail: bool = False,
        simulate_reasoning_fail: bool = False,
        now_ms: int = 0,
    ) -> RoutingDecision:
        prefers_reasoning = (
            latency_budget_ms >= self.reasoning_model.expected_latency_ms
        )

        if prefers_reasoning:
            if self.reasoning_breaker.can_execute(now_ms):
                if not simulate_reasoning_fail:
                    self.reasoning_breaker.record_success()
                    return RoutingDecision(
                        selected_model=self.reasoning_model.name,
                        fallback_used=False,
                        estimated_cost=(token_count / 1000)
                        * self.reasoning_model.cost_per_1k_tokens,
                        expected_latency_ms=self.reasoning_model.expected_latency_ms,
                    )
                self.reasoning_breaker.record_failure(now_ms)

            # Fallback to fast
            if self.fast_breaker.can_execute(now_ms):
                if not simulate_fast_fail:
                    self.fast_breaker.record_success()
                    return RoutingDecision(
                        selected_model=self.fast_model.name,
                        fallback_used=True,
                        estimated_cost=(token_count / 1000)
                        * self.fast_model.cost_per_1k_tokens,
                        expected_latency_ms=self.fast_model.expected_latency_ms,
                    )
                self.fast_breaker.record_failure(now_ms)
        else:
            if self.fast_breaker.can_execute(now_ms):
                if not simulate_fast_fail:
                    self.fast_breaker.record_success()
                    return RoutingDecision(
                        selected_model=self.fast_model.name,
                        fallback_used=False,
                        estimated_cost=(token_count / 1000)
                        * self.fast_model.cost_per_1k_tokens,
                        expected_latency_ms=self.fast_model.expected_latency_ms,
                    )
                self.fast_breaker.record_failure(now_ms)

            # Fallback to reasoning
            if self.reasoning_breaker.can_execute(now_ms):
                if not simulate_reasoning_fail:
                    self.reasoning_breaker.record_success()
                    return RoutingDecision(
                        selected_model=self.reasoning_model.name,
                        fallback_used=True,
                        estimated_cost=(token_count / 1000)
                        * self.reasoning_model.cost_per_1k_tokens,
                        expected_latency_ms=self.reasoning_model.expected_latency_ms,
                    )
                self.reasoning_breaker.record_failure(now_ms)

        return RoutingDecision(
            selected_model="none",
            fallback_used=True,
            estimated_cost=0.0,
            expected_latency_ms=0,
        )
