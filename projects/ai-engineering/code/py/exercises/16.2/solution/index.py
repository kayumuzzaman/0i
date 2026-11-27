"""Exercise 16.2: Tool execution budget and error isolation (Python solution)."""

from __future__ import annotations

import math
from typing import TypedDict

from shared.agents import ToolCall, ToolRegistry, ToolResult


class ExecutionBudget(TypedDict, total=False):
    maxCalls: int
    maxErrors: int


class BudgetExecutionSummary(TypedDict, total=False):
    results: list[ToolResult]
    completedCount: int
    abortedEarly: bool
    abortReason: str | None


def execute_with_budget(
    registry: ToolRegistry,
    calls: list[ToolCall],
    budget: ExecutionBudget,
) -> BudgetExecutionSummary:
    max_calls = budget.get("maxCalls", math.inf)
    max_errors = budget.get("maxErrors", math.inf)

    results: list[ToolResult] = []
    error_count = 0
    aborted = False
    abort_reason: str | None = None

    for call in calls:
        if len(results) >= max_calls:
            aborted = True
            abort_reason = f"Tool call budget exceeded: maximum {max_calls} calls allowed."
            break

        res = registry.execute(call)
        results.append(res)

        if res.get("isError"):
            error_count += 1
            if error_count >= max_errors:
                aborted = True
                abort_reason = f"Error threshold exceeded: maximum {max_errors} errors reached."
                break

    return {
        "results": results,
        "completedCount": len(results),
        "abortedEarly": aborted,
        "abortReason": abort_reason,
    }
