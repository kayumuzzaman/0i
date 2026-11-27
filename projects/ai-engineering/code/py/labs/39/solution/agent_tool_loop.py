"""Lab 39 Solution: ReAct Agent Tool Loop with Human Approvals & Idempotency."""

import time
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
        self._tools: dict[str, ToolSpec] = {}
        self._idempotency_store: dict[str, str] = {}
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

        call_id = f"call_{int(time.time() * 1000)}"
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

    def resolve_approval(
        self, call_id: str, approved: bool, idempotency_key: str | None = None
    ) -> AgentStep:
        if (
            self.status != "WAITING_APPROVAL"
            or not self.pending_approval
            or self.pending_approval["callId"] != call_id
        ):
            raise RuntimeError(f"No pending approval matching callId: {call_id}")

        tool_name = self.pending_approval["tool"]
        tool_args = self.pending_approval["args"]
        tool = self._tools[tool_name]
        self.pending_approval = None
        self.status = "FINISHED"

        if not approved:
            step = AgentStep(
                thought="Human operator rejected execution.",
                observation="Execution denied by operator.",
                final_answer="Operation aborted safely.",
            )
            self.history.append(step)
            return step

        if idempotency_key and idempotency_key in self._idempotency_store:
            observation = self._idempotency_store[idempotency_key]
        else:
            observation = tool.execute(tool_args)
            if idempotency_key:
                self._idempotency_store[idempotency_key] = observation

        step = AgentStep(
            thought=f"Operator approved execution of '{tool_name}'.",
            observation=observation,
            final_answer=f"Action completed successfully: {observation}",
        )
        self.history.append(step)
        return step
