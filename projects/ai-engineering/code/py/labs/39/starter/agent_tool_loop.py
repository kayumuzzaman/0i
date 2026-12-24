"""Lab 39 Starter: ReAct Agent Tool Loop with Human Approvals & Idempotency.

Complete the TODO sections to pass all checkpoints.
"""

from collections.abc import Callable, MutableMapping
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


@dataclass
class IdempotencyRecord:
    """observation stays None while the call runs, or if its outcome was lost."""

    payload_hash: str
    observation: str | None = None


class IdempotencyError(RuntimeError):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


class AgentToolLoop:
    def __init__(self, store: MutableMapping[str, IdempotencyRecord] | None = None) -> None:
        self.store = store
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

    def resolve_approval(self, call_id: str, approved: bool, idempotency_key: str) -> AgentStep:
        # TODO: Resolve the approval and run the tool at most once per key. Raise
        # IdempotencyError: 400 without a key, 422 if the key was used with another
        # tool or arguments (compare a SHA-256 hash), 409 while the first request is
        # unfinished. Store the claim before you run the tool.
        return AgentStep(thought="")
