"""Lab 39 Solution: ReAct Agent Tool Loop with Human Approvals & Idempotency."""

import hashlib
import json
import uuid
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


def hash_payload(tool: str, args: dict[str, Any]) -> str:
    return hashlib.sha256(json.dumps([tool, args], sort_keys=True).encode()).hexdigest()


class AgentToolLoop:
    def __init__(self, store: MutableMapping[str, IdempotencyRecord] | None = None) -> None:
        self._tools: dict[str, ToolSpec] = {}
        # A dict in the tests; a durable table in a real service.
        self._store: MutableMapping[str, IdempotencyRecord] = {} if store is None else store
        # Approved calls, so a retried approval can still be matched to its payload.
        self._approved_calls: dict[str, dict[str, Any]] = {}
        self.status: str = "IDLE"
        self.pending_approval: dict[str, Any] | None = None
        self.history: list[AgentStep] = []

    def register_tool(self, tool: ToolSpec) -> None:
        self._tools[tool.name] = tool

    def run_turn(
        self, prompt: str, planned_tool: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        self.status = "RUNNING"

        if not planned_tool:
            step = AgentStep(
                thought=f"Direct synthesis for: {prompt}",
                final_answer=f"Resolved: {prompt}",
            )
            self.history.append(step)
            self.status = "FINISHED"
            return {"status": "FINISHED", "step": step}

        tool_name = planned_tool.get("name", "")
        tool_args = planned_tool.get("args", {})
        tool = self._tools.get(tool_name)
        if not tool:
            raise KeyError(f"Tool not registered: {tool_name}")

        call_id = f"call_{uuid.uuid4()}"
        if tool.is_dangerous:
            self.status = "WAITING_APPROVAL"
            self.pending_approval = {
                "callId": call_id,
                "tool": tool.name,
                "args": tool_args,
            }
            step = AgentStep(
                thought=f"I need to execute dangerous tool '{tool.name}', requesting operator sign-off.",
                action={"tool": tool.name, "args": tool_args, "callId": call_id},
            )
            self.history.append(step)
            return {"status": "WAITING_APPROVAL", "step": step}

        observation = tool.execute(tool_args)
        step = AgentStep(
            thought=f"Executing read tool '{tool.name}'.",
            action={"tool": tool.name, "args": tool_args, "callId": call_id},
            observation=observation,
            final_answer=f"Observation received: {observation}",
        )
        self.history.append(step)
        self.status = "FINISHED"
        return {"status": "FINISHED", "step": step}

    def resolve_approval(self, call_id: str, approved: bool, idempotency_key: str) -> AgentStep:
        pending = (
            self.pending_approval
            if self.pending_approval and self.pending_approval["callId"] == call_id
            else None
        )
        call = pending or (self._approved_calls.get(call_id) if approved else None)
        if not call:
            raise RuntimeError(f"No pending approval matching callId: {call_id}")

        if not approved:
            self.pending_approval = None
            self.status = "FINISHED"
            step = AgentStep(
                thought="Human operator rejected execution.",
                observation="Execution denied by operator.",
                final_answer="Operation aborted safely.",
            )
            self.history.append(step)
            return step

        if not idempotency_key:
            raise IdempotencyError(400, "An idempotency key is required")
        tool_name: str = call["tool"]
        tool_args: dict[str, Any] = call["args"]
        payload_hash = hash_payload(tool_name, tool_args)
        record = self._store.get(idempotency_key)
        if record and record.payload_hash != payload_hash:
            raise IdempotencyError(422, "Key was used with a different payload")
        if record and record.observation is None:
            raise IdempotencyError(
                409, "Still running, or its result was lost: check before using a new key"
            )

        tool = self._tools[tool_name]
        self._approved_calls[call_id] = call
        if pending:
            self.pending_approval = None
            self.status = "FINISHED"

        observation = record.observation if record else None
        if observation is None:
            # Claim the key before acting. A crash from here on leaves the claim, so
            # a retry is refused instead of running the action a second time.
            self._store[idempotency_key] = IdempotencyRecord(payload_hash)
            observation = tool.execute(tool_args)
            self._store[idempotency_key] = IdempotencyRecord(payload_hash, observation)

        step = AgentStep(
            thought=f"Operator approved execution of '{tool_name}'.",
            observation=observation,
            final_answer=f"Action completed successfully: {observation}",
        )
        if pending:
            self.history.append(step)
        return step
