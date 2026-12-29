"""Exercise 18.3: Human-in-the-Loop Approval Gate (Starter)

Pauses agent execution before invoking dangerous or irreversible tools,
preserving state until a human operator approves or rejects the action.
"""

from __future__ import annotations

from typing import TypedDict

from shared.agents import (
    AgentMessage,
    AgentStatus,
    MockAgentProvider,
    ToolCall,
    ToolRegistry,
)


class ApprovalDecision(TypedDict, total=False):
    approved: bool
    reason: str


class GatedAgentState(TypedDict, total=False):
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

    def get_state(self) -> GatedAgentState:
        raise NotImplementedError("TODO: implement GatedAgent.get_state")

    def run(self, _task: str) -> GatedAgentState:
        # TODO: Implement run logic with pause check on protected tools. A turn can hold several
        # calls: run the safe ones, and stop once for each protected one.
        raise NotImplementedError("TODO: implement GatedAgent.run")

    def resume(self, _decision: ApprovalDecision) -> GatedAgentState:
        # TODO: Implement resume logic for approved / rejected tool
        raise NotImplementedError("TODO: implement GatedAgent.resume")
