"""Exercise 34.2 Starter: Model Router with Latency Budget & Circuit Breaker."""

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
        return True

    def record_success(self) -> None:
        pass

    def record_failure(self, now_ms: int = 0) -> None:
        pass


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
        # TODO: Route based on budget, fall back if breaker open or primary fails
        return RoutingDecision(
            selected_model="unimplemented",
            fallback_used=False,
            estimated_cost=0.0,
            expected_latency_ms=0,
        )
