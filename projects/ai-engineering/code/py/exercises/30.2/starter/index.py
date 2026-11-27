"""Exercise 30.2 Starter: Agent Trajectory Step Validator & Policy Enforcer."""

from __future__ import annotations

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
    # TODO: Validate turns, tools, loops, and write preconditions
    return ValidationReport(valid=True, violations=[])
