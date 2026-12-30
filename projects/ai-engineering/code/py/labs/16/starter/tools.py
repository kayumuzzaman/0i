"""Lab 16: Tools and Function Calling (Python starter).

YOUR TASK: Implement the tools and tool-calling execution harness.

1. search_issues: Query Kestrel's issue tracker JSONL by keyword.
2. is_safe_read_only_sql: Validate that SQL is strictly read-only and safe.
3. query_sql: Safe SQL execution tool against SQLite.
4. run_agent_turn: Multi-turn tool execution loop using ToolRegistry.
"""

from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any, Protocol

from shared.agents import (
    AgentMessage,
    AgentState,
    MockAgentProvider,
    ToolDefinition,
    ToolRegistry,
)


def load_issues(file_path: Path | str | None = None) -> list[dict[str, Any]]:
    raise NotImplementedError("TODO: load_issues - parse JSONL lines and return issue dicts")


def create_search_issues_tool(
    issues_path: Path | str | None = None,
) -> ToolDefinition:
    raise NotImplementedError("TODO: create_search_issues_tool - return ToolDefinition with search logic")


def is_safe_read_only_sql(sql: str) -> tuple[bool, str | None]:
    raise NotImplementedError("TODO: is_safe_read_only_sql - block destructive keywords and multiple statements")


def seed_database(
    conn: sqlite3.Connection,
    issues_path: Path | str | None = None,
    incidents_path: Path | str | None = None,
) -> None:
    raise NotImplementedError("TODO: seed_database - create tables and seed Kestrel records")


def create_sql_tool(
    conn: sqlite3.Connection | None = None,
    issues_path: Path | str | None = None,
    incidents_path: Path | str | None = None,
) -> ToolDefinition:
    # The registry runs the calls of one turn in threads: open SQLite with check_same_thread=False.
    raise NotImplementedError("TODO: create_sql_tool - return query_sql tool definition")


def run_agent_turn(
    registry: ToolRegistry,
    provider: MockAgentProvider | Any,
    messages: list[AgentMessage],
    max_steps: int = 5,
) -> AgentState:
    raise NotImplementedError("TODO: run_agent_turn - multi-turn tool execution loop")


class ResponsesSeam(Protocol):
    responses: Any
    calls: list[Any]


def recorded_responses_provider(script: list[list[Any]]) -> ResponsesSeam:
    raise NotImplementedError("TODO: recorded_responses_provider - deterministic recorded seam")


def run_agent_turn_with_responses(
    registry: ToolRegistry,
    provider: ResponsesSeam,
    tools: list[ToolDefinition],
    messages: list[AgentMessage],
    max_steps: int = 5,
    model: str = "recorded-fixture",
) -> AgentState:
    raise NotImplementedError("TODO: run_agent_turn_with_responses - drive the Responses seam")
