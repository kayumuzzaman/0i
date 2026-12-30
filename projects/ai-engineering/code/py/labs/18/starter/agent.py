"""Lab 18: ReAct Agent from Scratch (Python starter).

YOUR TASK: implement a ReAct loop that executes planned tool calls from a
recorded Responses provider, captures reflections from recorded reasoning,
and enforces real token/cost budgets and periodic-cycle detection. Check the
budget before the tools of a reply run, and count from zero in every run.
"""

from __future__ import annotations

from typing import Any, Literal, TypedDict

from shared.agents import (
    AgentMessage,
    MockAgentProvider,
    ToolCall,
    ToolDefinition,
    ToolRegistry,
    ToolResult,
)

RunStatus = Literal[
    "running", "completed", "budget_exceeded", "paused_for_approval", "error", "cycle_detected"
]


class Reflection(TypedDict):
    step: int
    note: str


class StepResult(TypedDict, total=False):
    step: int
    thought: str | None
    plan: str | None
    reflection: str | None
    toolCalls: list[ToolCall]
    observations: list[ToolResult]
    finalAnswer: str


class BudgetUsage(TypedDict):
    steps: int
    inputTokens: int
    outputTokens: int
    totalTokens: int
    totalCost: float
    isExceeded: bool
    exceededReason: str | None


class RunResult(TypedDict, total=False):
    finalAnswer: str
    steps: list[StepResult]
    status: RunStatus
    totalSteps: int
    messages: list[AgentMessage]
    plan: str
    reflections: list[Reflection]
    budget: BudgetUsage
    cycle: dict[str, Any]


class CycleDetector:
    def __init__(self, max_history: int = 50) -> None:
        self.max_history = max_history

    def record(self, call: ToolCall) -> dict[str, Any] | None:
        raise NotImplementedError("TODO: CycleDetector.record - detect periodic tool cycles")


class ReActAgent:
    def __init__(
        self,
        tools: ToolRegistry,
        provider: MockAgentProvider | Any,
        recorded_tools: list[ToolDefinition] | None = None,
        system_prompt: str | None = None,
        max_steps: int = 5,
        max_tokens: int = 100_000,
        max_cost: float = 10.0,
        detect_cycles: bool = False,
    ) -> None:
        raise NotImplementedError("TODO: ReActAgent.__init__")

    def run(self, task: str) -> RunResult:
        raise NotImplementedError("TODO: ReActAgent.run - execute recorded plan with budgets")
