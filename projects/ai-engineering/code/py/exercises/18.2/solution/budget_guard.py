"""Exercise 18.2: Execution Budget Guards (Reference Solution)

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

        self._current_steps = 0
        self._current_input_tokens = 0
        self._current_output_tokens = 0
        self._current_cost = 0.0
        self._reason: str | None = None

    def record_step(self, input_tokens: int, output_tokens: int) -> BudgetUsage:
        self._current_steps += 1
        self._current_input_tokens += input_tokens
        self._current_output_tokens += output_tokens

        step_cost = (input_tokens / 1_000_000) * self.input_price + (
            output_tokens / 1_000_000
        ) * self.output_price
        self._current_cost += step_cost

        if self._reason is None:
            if self._current_steps >= self.max_steps:
                self._reason = f"Step limit reached: {self._current_steps} >= {self.max_steps}"
            elif (
                self._current_input_tokens + self._current_output_tokens
                >= self.max_tokens
            ):
                total = self._current_input_tokens + self._current_output_tokens
                self._reason = f"Token limit reached: {total} >= {self.max_tokens}"
            elif self._current_cost >= self.max_cost:
                self._reason = f"Cost limit reached: ${self._current_cost:.4f} >= ${self.max_cost:.4f}"

        return self.get_usage()

    def is_exceeded(self) -> bool:
        return self._reason is not None

    def get_usage(self) -> BudgetUsage:
        total_tokens = self._current_input_tokens + self._current_output_tokens
        return {
            "steps": self._current_steps,
            "inputTokens": self._current_input_tokens,
            "outputTokens": self._current_output_tokens,
            "totalTokens": total_tokens,
            "totalCost": round(self._current_cost, 6),
            "isExceeded": self.is_exceeded(),
            "exceededReason": self._reason,
        }

    def generate_fallback(
        self, task: str, partial_results: list[str] | None = None
    ) -> str:
        results = partial_results or []
        parts = [
            f"Execution stopped early due to budget guardrail: {self._reason or 'budget limit reached'}.",
            f'Original task: "{task}".',
        ]
        if results:
            findings = "\n- ".join(results)
            parts.append(f"Partial findings obtained prior to termination:\n- {findings}")
        else:
            parts.append("No intermediate findings were finalized before the limit was reached.")
        return "\n".join(parts)

    def reset(self) -> None:
        self._current_steps = 0
        self._current_input_tokens = 0
        self._current_output_tokens = 0
        self._current_cost = 0.0
        self._reason = None
