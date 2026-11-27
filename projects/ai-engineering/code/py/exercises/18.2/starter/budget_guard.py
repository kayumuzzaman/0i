"""Exercise 18.2: Execution Budget Guards (Starter)

Prevents runaway loops, excessive token consumption, and unbounded dollar costs
in autonomous agent execution, providing graceful fallback answers when limits are hit.
"""

from __future__ import annotations

from typing import TypedDict


class BudgetLimits(TypedDict, total=False):
    maxSteps: int
    maxTokens: int
    maxCost: float
    inputTokenPricePerMillion: float
    outputTokenPricePerMillion: float


class BudgetUsage(TypedDict):
    steps: int
    inputTokens: int
    outputTokens: int
    totalTokens: int
    totalCost: float
    isExceeded: bool
    exceededReason: str | None


class BudgetGuard:
    def __init__(self, limits: BudgetLimits | None = None) -> None:
        opts = limits or {}
        self.max_steps = opts.get("maxSteps", 10)
        self.max_tokens = opts.get("maxTokens", 50_000)
        self.max_cost = opts.get("maxCost", 1.0)
        self.input_price = opts.get("inputTokenPricePerMillion", 3.0)
        self.output_price = opts.get("outputTokenPricePerMillion", 15.0)

    def record_step(self, _input_tokens: int, _output_tokens: int) -> BudgetUsage:
        # TODO: Track tokens, calculate cost, update limits and reasons
        raise NotImplementedError("TODO: implement BudgetGuard.record_step")

    def is_exceeded(self) -> bool:
        # TODO: Check if any budget limit is exceeded
        raise NotImplementedError("TODO: implement BudgetGuard.is_exceeded")

    def get_usage(self) -> BudgetUsage:
        # TODO: Return current usage stats
        raise NotImplementedError("TODO: implement BudgetGuard.get_usage")

    def generate_fallback(
        self, _task: str, _partial_results: list[str] | None = None
    ) -> str:
        # TODO: Return graceful informative fallback message
        raise NotImplementedError("TODO: implement BudgetGuard.generate_fallback")

    def reset(self) -> None:
        pass
