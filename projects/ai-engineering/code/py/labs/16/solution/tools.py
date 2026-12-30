"""Lab 16: Tools and Function Calling (Python solution).

Implements search_issues over Kestrel issues.jsonl, safe read-only
text-to-SQL over SQLite, and a multi-turn tool execution loop using
the shared agent layer (shared.agents).
"""

from __future__ import annotations

import csv
import json
import re
import sqlite3
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Protocol, cast

from shared.agents import (
    AgentMessage,
    AgentState,
    MockAgentProvider,
    ResponsesItem,
    ToolDefinition,
    ToolRegistry,
    from_responses_items,
    to_responses_items,
    to_responses_tools,
)


class ResponsesSeam(Protocol):
    """The installed SDK's ``responses.create`` seam (typed, offline)."""

    responses: Any
    calls: list[Any]


def recorded_responses_provider(
    script: list[list[ResponsesItem]],
) -> ResponsesSeam:
    """A deterministic recorded provider injected at the Responses seam."""
    calls: list[Any] = []

    class Provider:
        responses = None  # set below so the shape mirrors the SDK

        def __init__(self) -> None:
            self.calls = calls
            self.responses = self

        def create(self, params: Any) -> Any:
            calls.append(params)
            turn = len(calls) - 1
            if turn >= len(script):
                raise RuntimeError("Recorded script exhausted")
            return SimpleNamespace(output=list(script[turn]))

    return cast(ResponsesSeam, Provider())

ROOT = Path(__file__).resolve().parent.parent.parent.parent.parent
DEFAULT_ISSUES_PATH = ROOT / "shared" / "kestrel" / "full" / "issues.jsonl"
DEFAULT_INCIDENTS_PATH = ROOT / "shared" / "kestrel" / "full" / "incidents.csv"


def load_issues(file_path: Path | str | None = None) -> list[dict[str, Any]]:
    """Loads issues from a JSONL file, ignoring synthetic comment lines."""
    path = Path(file_path) if file_path else DEFAULT_ISSUES_PATH
    issues: list[dict[str, Any]] = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            trimmed = line.strip()
            if not trimmed or trimmed.startswith("#"):
                continue
            issues.append(json.loads(trimmed))
    return issues


def create_search_issues_tool(
    issues_path: Path | str | None = None,
) -> ToolDefinition:
    """Creates the search_issues tool definition."""

    def execute_search(*pos_args: Any, **kwargs: Any) -> dict[str, Any]:
        merged: dict[str, Any] = cast(dict[str, Any], pos_args[0]) if pos_args and isinstance(pos_args[0], dict) else dict(kwargs)
        query = str(merged.get("query", ""))
        limit = merged.get("limit", 5)
        q = query.lower()
        limit_val = int(limit) if limit else 5
        if limit_val <= 0:
            limit_val = 5

        all_issues = load_issues(issues_path)
        matches: list[dict[str, Any]] = []
        for issue in all_issues:
            id_match = q in str(issue.get("id", "")).lower()
            title_match = q in str(issue.get("title", "")).lower()
            body_match = q in str(issue.get("body", "")).lower()
            if id_match or title_match or body_match:
                matches.append({
                    "id": issue.get("id"),
                    "title": issue.get("title"),
                    "status": issue.get("status"),
                    "priority": issue.get("priority"),
                    "category": issue.get("category"),
                })

        return {
            "query": query,
            "count": len(matches[:limit_val]),
            "totalMatches": len(matches),
            "issues": matches[:limit_val],
        }

    return {
        "name": "search_issues",
        "description": "Search Kestrel issue tracker by keyword across title, body, and id",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "Search keyword to match against issues",
                },
                "limit": {
                    "type": "integer",
                    "description": "Maximum number of matching issues to return (default 5)",
                },
            },
            "required": ["query"],
        },
        "execute": execute_search,
    }


def is_safe_read_only_sql(sql: str) -> tuple[bool, str | None]:
    """Validates whether a SQL query is strictly read-only and safe to execute.

    Blocks DROP, DELETE, INSERT, UPDATE, ALTER, TRUNCATE, CREATE, REPLACE,
    multiple semicolon-delimited statements, and ensures query starts with
    SELECT, WITH, or EXPLAIN.
    """
    if not sql or not isinstance(sql, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        return False, "SQL query must be a non-empty string"

    # Strip single-line comments (-- ...) and multi-line comments (/* ... */)
    stripped = re.sub(r"--.*$", "", sql, flags=re.MULTILINE)
    stripped = re.sub(r"/\*[\s\S]*?\*/", "", stripped).strip()

    if not stripped:
        return False, "SQL query is empty after stripping comments"

    # Remove trailing semicolons
    without_trailing = re.sub(r";+\s*$", "", stripped).strip()

    if ";" in without_trailing:
        return False, "Multiple SQL statements are not permitted"

    # Hide quoted literals/identifiers before inspecting keywords: a legitimate
    # read such as LIKE '%update%' or a column named "update log" must not be
    # mistaken for a write. SQL escapes a quote inside a literal by doubling it.
    without_literals = re.sub(
        r"'(?:''|[^'])*'|\"(?:\"\"|[^\"])*\"", "''", without_trailing
    )

    # Forbidden destructive keywords checked on word boundaries. `replace()` is
    # an ordinary read-only scalar function, so only the REPLACE statement form
    # (which cannot pass the start-keyword check anyway) is treated as a write.
    forbidden_pattern = re.compile(
        r"\b(DROP|DELETE|INSERT|UPDATE|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|ATTACH|DETACH|VACUUM|PRAGMA)\b"
        r"|\bREPLACE\b(?!\s*\()",
        re.IGNORECASE,
    )
    match = forbidden_pattern.search(without_literals)
    if match:
        return False, f"Destructive or modifying SQL statements are forbidden: {match.group(0).upper()}"

    # Check start keyword
    starts_read_only = bool(re.match(r"^(SELECT|WITH|EXPLAIN)\b", without_trailing, re.IGNORECASE))
    if not starts_read_only:
        return False, "Query must start with SELECT, WITH, or EXPLAIN"

    return True, None


def seed_database(
    conn: sqlite3.Connection,
    issues_path: Path | str | None = None,
    incidents_path: Path | str | None = None,
) -> None:
    """Seeds SQLite database with Kestrel issues and incidents."""
    cursor = conn.cursor()
    cursor.executescript("""
        CREATE TABLE IF NOT EXISTS issues (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            status TEXT NOT NULL,
            priority TEXT NOT NULL,
            category TEXT NOT NULL,
            created_at TEXT
        );
        CREATE TABLE IF NOT EXISTS incidents (
            id TEXT PRIMARY KEY,
            severity TEXT NOT NULL,
            title TEXT NOT NULL,
            duration_minutes INTEGER,
            affected_requests INTEGER,
            started_at TEXT
        );
    """)

    # Seed issues
    issues = load_issues(issues_path)
    for issue in issues:
        cursor.execute(
            "INSERT OR REPLACE INTO issues (id, title, status, priority, category, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (
                issue.get("id"),
                issue.get("title"),
                issue.get("status"),
                issue.get("priority"),
                issue.get("category"),
                issue.get("created_at"),
            ),
        )

    # Seed incidents
    inc_path = Path(incidents_path) if incidents_path else DEFAULT_INCIDENTS_PATH
    with open(inc_path, encoding="utf-8") as f:
        reader = csv.reader(f)
        for row in reader:
            if not row or row[0].startswith("#") or row[0] == "id":
                continue
            if len(row) >= 13:
                inc_id = row[0].strip()
                title = row[5].strip()
                severity = row[8].strip() or "SEV3"
                started_at = row[9].strip()
                try:
                    duration = int(row[11].strip())
                except ValueError:
                    duration = 0
                try:
                    affected = int(row[12].strip())
                except ValueError:
                    affected = 0
                cursor.execute(
                    "INSERT OR REPLACE INTO incidents (id, severity, title, duration_minutes, affected_requests, started_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (inc_id, severity, title, duration, affected, started_at),
                )
    conn.commit()


def create_sql_tool(
    conn: sqlite3.Connection | None = None,
    issues_path: Path | str | None = None,
    incidents_path: Path | str | None = None,
) -> ToolDefinition:
    """Creates the safe read-only query_sql tool definition.

    The registry runs the calls of one turn in threads, so a connection of your own needs
    `check_same_thread=False` as well.
    """
    db_conn = conn if conn is not None else sqlite3.connect(":memory:", check_same_thread=False)
    db_conn.row_factory = sqlite3.Row
    seed_database(db_conn, issues_path, incidents_path)
    # Defence in depth: the keyword guard is a teaching example of an
    # AST-style check, but SQLite itself refuses writes for this connection.
    # A real deployment uses a read-only role against the shared Postgres.
    db_conn.execute("PRAGMA query_only=ON")

    def execute_sql(*pos_args: Any, **kwargs: Any) -> dict[str, Any]:
        merged: dict[str, Any] = cast(dict[str, Any], pos_args[0]) if pos_args and isinstance(pos_args[0], dict) else dict(kwargs)
        query = str(merged.get("query", ""))
        safe, reason = is_safe_read_only_sql(query)
        if not safe:
            raise ValueError(reason or "Unsafe SQL query rejected")

        cursor = db_conn.cursor()
        cursor.execute(query)
        rows = [dict(row) for row in cursor.fetchall()]
        return {
            "query": query,
            "rowCount": len(rows),
            "rows": rows,
        }

    return {
        "name": "query_sql",
        "description": "Execute a safe read-only SQL query against the Kestrel operational database",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "Read-only SQL query to execute (SELECT, WITH, EXPLAIN only)",
                },
            },
            "required": ["query"],
        },
        "execute": execute_sql,
    }


def run_agent_turn(
    registry: ToolRegistry,
    provider: MockAgentProvider | Any,
    messages: list[AgentMessage],
    max_steps: int = 5,
) -> AgentState:
    """Multi-turn tool execution harness.

    Coordinates model predictions, tool invocation via ToolRegistry,
    feeds tool results back as messages, and enforces step budgets.
    """
    history = list(messages)
    step = 0

    while step < max_steps:
        step += 1
        response = provider.generate_next(history)

        tool_calls = response.get("toolCalls")
        if not tool_calls:
            history.append(response)
            return {
                "messages": history,
                "step": step,
                "maxSteps": max_steps,
                "status": "completed",
            }

        history.append(response)

        results = registry.execute_parallel(tool_calls)
        for res in results:
            res_err = res.get("error")
            content = json.dumps({"error": res_err} if res.get("isError") else res.get("result"))
            history.append({
                "role": "tool",
                "content": content,
                "toolResult": res,
            })

    return {
        "messages": history,
        "step": step,
        "maxSteps": max_steps,
        "status": "budget_exceeded",
    }


def run_agent_turn_with_responses(
    registry: ToolRegistry,
    provider: ResponsesSeam,
    tools: list[ToolDefinition],
    messages: list[AgentMessage],
    max_steps: int = 5,
    model: str = "recorded-fixture",
) -> AgentState:
    """Multi-turn loop driven by a recorded provider through the Responses seam."""
    responses_tools = to_responses_tools(tools)
    history = list(messages)
    step = 0
    while step < max_steps:
        step += 1
        response = provider.responses.create(
            {"model": model, "input": to_responses_items(history), "tools": responses_tools}
        )
        parsed = from_responses_items(response.output)
        if not parsed:
            break
        history.extend(parsed)
        calls = [c for m in parsed for c in m.get("toolCalls", [])]
        if not calls:
            return {
                "messages": history,
                "step": step,
                "maxSteps": max_steps,
                "status": "completed",
            }
        results = registry.execute_parallel(calls)
        for res in results:
            err = res.get("error")
            content = json.dumps({"error": err} if res.get("isError") else res.get("result"))
            history.append({"role": "tool", "content": content, "toolResult": res})
    return {
        "messages": history,
        "step": step,
        "maxSteps": max_steps,
        "status": "budget_exceeded",
    }
