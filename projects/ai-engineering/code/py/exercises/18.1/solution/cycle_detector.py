"""Exercise 18.1: Loop and Cycle Detection in Tool Selection (Reference Solution)

Autonomous agents can get stuck in infinite repetition or alternating loops
(e.g., T1 -> T2 -> T1 -> T2). This module detects repeating tool invocations
using canonical argument serialization and periodic sequence matching.
"""

from __future__ import annotations

import json
from typing import Any, TypedDict

from shared.agents import ToolCall


class CycleDetectionResult(TypedDict, total=False):
    hasCycle: bool
    cycleLength: int
    repeatedSignature: str
    description: str


def canonical_json(obj: Any) -> str:
    """Deterministically serialize any object into canonical JSON with sorted keys."""
    if isinstance(obj, str):
        try:
            parsed = json.loads(obj)
            return json.dumps(parsed, sort_keys=True, separators=(",", ":"))
        except (json.JSONDecodeError, ValueError, TypeError):
            return json.dumps(obj, sort_keys=True, separators=(",", ":"))
    return json.dumps(obj, sort_keys=True, separators=(",", ":"))


def canonicalize_call(call: ToolCall) -> str:
    """Returns a canonical signature string for a tool call: 'tool_name:{sorted_json_args}'."""
    raw_args = call.get("arguments", {})
    return f"{call['name']}:{canonical_json(raw_args)}"


class CycleDetector:
    def __init__(self, max_history: int = 50) -> None:
        self.max_history = max_history
        self._signatures: list[str] = []

    def record(self, call: ToolCall) -> CycleDetectionResult:
        sig = canonicalize_call(call)
        self._signatures.append(sig)
        if len(self._signatures) > self.max_history:
            self._signatures.pop(0)
        return self.check_cycle()

    def check_cycle(self) -> CycleDetectionResult:
        n = len(self._signatures)
        if n < 2:
            return {"hasCycle": False}

        max_period = n // 2
        for L in range(1, max_period + 1):
            recent = self._signatures[n - L :]
            previous = self._signatures[n - 2 * L : n - L]
            if recent == previous:
                if L == 1:
                    desc = f"Immediate duplicate tool invocation detected: {recent[0]}"
                else:
                    seq_str = " -> ".join(recent)
                    desc = f"Periodic tool cycle detected with period {L}: [{seq_str}]"
                return {
                    "hasCycle": True,
                    "cycleLength": L,
                    "repeatedSignature": recent[0],
                    "description": desc,
                }

        return {"hasCycle": False}

    def reset(self) -> None:
        self._signatures.clear()

    def get_history(self) -> list[str]:
        return list(self._signatures)
