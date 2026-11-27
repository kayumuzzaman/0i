"""Exercise 20.1 Solution: Worker Agent Router."""

from __future__ import annotations

AgentRole = str


def route_task(prompt: str) -> AgentRole:
    lower = prompt.lower()
    if any(k in lower for k in ("code", "implement", "fix", "bug")):
        return "coder"
    if any(k in lower for k in ("review", "audit", "verify", "check")):
        return "reviewer"
    return "researcher"
