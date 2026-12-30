"""Exercise 18.3: Human-in-the-Loop Approval Gate (Reference Solution)

Pauses agent execution before invoking dangerous or irreversible tools,
preserving state until a human operator approves or rejects the action.
"""

from __future__ import annotations

import json
from typing import NotRequired, TypedDict

from shared.agents import (
    AgentMessage,
    AgentStatus,
    MockAgentProvider,
    ToolCall,
    ToolRegistry,
    ToolResult,
)


class ApprovalDecision(TypedDict):
    approved: bool
    reason: NotRequired[str]


class GatedAgentState(TypedDict):
    status: AgentStatus
    messages: list[AgentMessage]
    pendingApproval: ToolCall | None
    step: int
    finalAnswer: str | None


class GatedAgent:
    def __init__(
        self,
        tools: ToolRegistry,
        provider: MockAgentProvider,
        protected_tools: list[str] | None = None,
        max_steps: int = 5,
        system_prompt: str | None = None,
    ) -> None:
        self.tools = tools
        self.provider = provider
        self.protected_tools = set(protected_tools or [])
        self.max_steps = max_steps
        self.system_prompt = (
            system_prompt
            or "You are a helpful assistant with protected tool guards."
        )

        # Protected calls of the current turn that nobody has been asked about yet.
        self._waiting: list[ToolCall] = []
        self._state: GatedAgentState = {
            "status": "running",
            "messages": [{"role": "system", "content": self.system_prompt}],
            "step": 0,
            "pendingApproval": None,
            "finalAnswer": None,
        }

    def get_state(self) -> GatedAgentState:
        return {
            "status": self._state["status"],
            "messages": list(self._state["messages"]),
            "pendingApproval": self._state.get("pendingApproval"),
            "step": self._state["step"],
            "finalAnswer": self._state.get("finalAnswer"),
        }

    def run(self, task: str) -> GatedAgentState:
        self._state["messages"].append({"role": "user", "content": task})
        return self._step_loop()

    def resume(self, decision: ApprovalDecision) -> GatedAgentState:
        if (
            self._state["status"] != "paused_for_approval"
            or not self._state.get("pendingApproval")
        ):
            raise RuntimeError("Agent is not paused for approval.")

        pending = self._state["pendingApproval"]
        if pending is None:
            raise RuntimeError("Agent is not paused for approval.")
        self._state["pendingApproval"] = None
        self._state["status"] = "running"

        if decision.get("approved"):
            self._add_result(self.tools.execute(pending))
        else:
            reason = decision.get("reason", "")
            reason_msg = f": {reason}" if reason else ""
            self._state["messages"].append(
                {
                    "role": "tool",
                    "content": (
                        f"Action rejected by operator{reason_msg}. "
                        "Please choose an alternative plan."
                    ),
                    "toolResult": {
                        "callId": pending["id"],
                        "name": pending["name"],
                        "error": f"Rejected by operator{reason_msg}",
                        "isError": True,
                    },
                }
            )

        return self._step_loop()

    def _add_result(self, obs: ToolResult) -> None:
        content = (
            f"Tool Error: {obs.get('error')}"
            if obs.get("isError")
            else json.dumps(obs.get("result"))
        )
        self._state["messages"].append(
            {"role": "tool", "content": content, "toolResult": obs}
        )

    def _step_loop(self) -> GatedAgentState:
        while True:
            # One turn can hold several protected calls: ask about each of them before the
            # model speaks again, because it needs a result for every call it made.
            if self._waiting:
                self._state["status"] = "paused_for_approval"
                self._state["pendingApproval"] = self._waiting.pop(0)
                return self.get_state()
            if self._state["step"] >= self.max_steps:
                break

            self._state["step"] += 1
            response = self.provider.generate_next(self._state["messages"])
            self._state["messages"].append(response)

            tool_calls = response.get("toolCalls") or []
            if not tool_calls:
                # Final answer reached
                self._state["finalAnswer"] = response.get("content", "")
                self._state["status"] = "completed"
                return self.get_state()

            self._waiting = [c for c in tool_calls if c["name"] in self.protected_tools]
            safe = [c for c in tool_calls if c["name"] not in self.protected_tools]
            for obs in self.tools.execute_parallel(safe):
                self._add_result(obs)

        if self._state["status"] != "completed":
            self._state["status"] = "budget_exceeded"
            self._state["finalAnswer"] = (
                "Execution stopped: maximum steps exceeded."
            )

        return self.get_state()
