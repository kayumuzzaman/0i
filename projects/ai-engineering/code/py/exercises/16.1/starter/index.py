"""Exercise 16.1: Parallel tool execution handling (Python starter).

YOUR TASK: Implement parallel tool execution with error isolation
and result formatting for conversation context.
"""

from __future__ import annotations

from typing import Any

from shared.agents import (
    AgentMessage,
    ToolCall,
    ToolRegistry,
    ToolResult,
)


def execute_parallel_with_isolation(
    registry: ToolRegistry,
    calls: list[ToolCall],
) -> list[ToolResult]:
    raise NotImplementedError("TODO: execute_parallel_with_isolation - run calls concurrently and isolate errors")


def format_tool_results_as_messages(
    results: list[ToolResult],
) -> list[AgentMessage]:
    raise NotImplementedError("TODO: format_tool_results_as_messages - format ToolResult[] into AgentMessage[]")


def run_parallel_turn(
    registry: ToolRegistry,
    calls: list[ToolCall],
) -> dict[str, Any]:
    raise NotImplementedError("TODO: run_parallel_turn - coordinate parallel execution and message formatting")
