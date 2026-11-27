"""Exercise 30.2 Solution: Agent Trajectory Step Validator & Policy Enforcer."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any


@dataclass
class StepRecord:
    step: int
    tool: str
    args: dict[str, Any]


@dataclass
class ValidationReport:
    valid: bool
    violations: list[str]


def validate_trajectory(
    steps: list[StepRecord], allowed_tools: list[str], max_turns: int = 5
) -> ValidationReport:
    violations: list[str] = []

    # 1. Turn budget check
    if len(steps) > max_turns:
        violations.append(f"Turn budget exceeded: {len(steps)} turns > {max_turns}")

    # 2. Allowed tools policy
    for s in steps:
        if s.tool not in allowed_tools:
            violations.append(f"Unauthorized tool call: {s.tool} at step {s.step}")

    # 3. Repetitive loop detection (>= 3 identical calls)
    call_signatures = [
        f"{s.tool}:{json.dumps(s.args, sort_keys=True)}" for s in steps
    ]
    counts: dict[str, int] = {}
    for sig in call_signatures:
        counts[sig] = counts.get(sig, 0) + 1
        if counts[sig] >= 3:
            violations.append(
                f"Repetitive loop detected: identical invocation repeated 3+ times ({sig})"
            )
            break

    # 4. Precondition ordering: write actions require prior read
    read_tools = ["search_docs", "get_ticket", "read_file"]
    write_tools = ["draft_ticket", "delete_resource", "write_file"]

    has_read = False
    for s in steps:
        if s.tool in read_tools:
            has_read = True
        if s.tool in write_tools and not has_read:
            violations.append(
                f"Ordering violation: mutating tool '{s.tool}' invoked at step {s.step} before any read action"
            )

    return ValidationReport(valid=len(violations) == 0, violations=violations)
