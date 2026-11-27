"""Exercise 16.2: Tool execution budget and error isolation (Python starter)."""

from __future__ import annotations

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
    raise NotImplementedError("TODO: execute_with_budget - execute tool calls with budget guard")
