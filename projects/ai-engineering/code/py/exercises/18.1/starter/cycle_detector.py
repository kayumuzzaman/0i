"""Exercise 18.1: Loop and Cycle Detection in Tool Selection (Starter)

Autonomous agents can get stuck in infinite repetition or alternating loops
(e.g., T1 -> T2 -> T1 -> T2). This module detects repeating tool invocations
using canonical argument serialization and periodic sequence matching.
"""

from __future__ import annotations

from typing import Any, TypedDict

from shared.agents import ToolCall


class CycleDetectionResult(TypedDict, total=False):
    hasCycle: bool
    cycleLength: int
    repeatedSignature: str
    description: str


def canonical_json(_obj: Any) -> str:
    # TODO: Sort keys deterministically and return JSON string
    raise NotImplementedError("TODO: implement canonical_json")


def canonicalize_call(_call: ToolCall) -> str:
    # TODO: Return canonical string 'tool_name:{sorted_json_args}'
    raise NotImplementedError("TODO: implement canonicalize_call")


class CycleDetector:
    def __init__(self, max_history: int = 50) -> None:
        self.max_history = max_history
        self._signatures: list[str] = []

    def record(self, _call: ToolCall) -> CycleDetectionResult:
        # TODO: Record signature and check for cycles
        raise NotImplementedError("TODO: implement CycleDetector.record")

    def check_cycle(self) -> CycleDetectionResult:
        # TODO: Check if signatures end with repeated cycle of period 1..N
        raise NotImplementedError("TODO: implement CycleDetector.check_cycle")

    def reset(self) -> None:
        self._signatures.clear()

    def get_history(self) -> list[str]:
        return list(self._signatures)
