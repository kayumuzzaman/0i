"""Exercise 16.1: Parallel tool execution handling (Python solution).

Models often emit multiple tool calls within a single response turn.
The execution harness must run them concurrently, isolate failures so
one broken tool call does not abort siblings, preserve the exact input order,
and format tool result messages for the conversation history.
"""

from __future__ import annotations

import concurrent.futures
import json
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
    """Executes a list of tool calls in parallel with error isolation.

    Guarantees that results are returned in the exact order of the input calls.
    If a tool call raises an exception, its error is trapped into a ToolResult
    with isError=True, allowing sibling tool calls to complete.
    """
    def _execute_one(call: ToolCall) -> ToolResult:
        try:
            return registry.execute(call)
        except Exception as err:  # noqa: BLE001
            return {
                "callId": call.get("id", ""),
                "name": call.get("name", ""),
                "error": f"Unexpected execution failure in tool \"{call.get('name')}\": {err}",
                "isError": True,
            }

    with concurrent.futures.ThreadPoolExecutor() as executor:
        return list(executor.map(_execute_one, calls))


def format_tool_results_as_messages(
    results: list[ToolResult],
) -> list[AgentMessage]:
    """Formats tool execution results into conversation messages (role: tool)."""
    messages: list[AgentMessage] = []
    for res in results:
        content = json.dumps({"error": res.get("error")} if res.get("isError") else res.get("result"))
        messages.append({
            "role": "tool",
            "content": content,
            "toolResult": res,
        })
    return messages


def run_parallel_turn(
    registry: ToolRegistry,
    calls: list[ToolCall],
) -> dict[str, Any]:
    """Runs a parallel tool batch: executes calls concurrently and formats messages."""
    results = execute_parallel_with_isolation(registry, calls)
    messages = format_tool_results_as_messages(results)
    return {"results": results, "messages": messages}
