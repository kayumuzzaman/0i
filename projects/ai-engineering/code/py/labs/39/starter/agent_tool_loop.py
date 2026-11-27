"""Lab 39 Starter: ReAct Agent Tool Loop with Human Approvals & Idempotency.

Complete the TODO sections to pass all checkpoints.
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any


@dataclass
class ToolSpec:
    name: str
    description: str
    is_dangerous: bool
    execute: Callable[[dict[str, Any]], str]


@dataclass
class AgentStep:
    thought: str
    action: dict[str, Any] | None = None
    observation: str | None = None
    final_answer: str | None = None


class AgentToolLoop:
    def __init__(self) -> None:
        self.status: str = "IDLE"
        self.pending_approval: dict[str, Any] | None = None
        self.history: list[AgentStep] = []

    def register_tool(self, tool: ToolSpec) -> None:
        # TODO: Register tool
        pass

    def run_turn(
        self, prompt: str, planned_tool: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        # TODO: Execute read tools or pause dangerous tools for human approval
        return {"status": "FINISHED", "step": AgentStep(thought="")}

    def resolve_approval(
        self, call_id: str, approved: bool, idempotency_key: str | None = None
    ) -> AgentStep:
        # TODO: Resolve approval and execute idempotently
        return AgentStep(thought="")
