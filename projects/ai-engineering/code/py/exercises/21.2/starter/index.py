"""Exercise 21.2: Dynamic Agent Steering & Tool Registration (Core)."""

from __future__ import annotations

from dataclasses import dataclass

from shared.agents import ToolDefinition


@dataclass
class AgentStepResult:
    response: str
    active_directives: list[str]
    available_tools: list[str]


class SteerableAgentSession:
    def __init__(self, initial_tools: list[ToolDefinition] | None = None) -> None:
        self.history: list[str] = []
        self.directives: list[str] = []
        self.tools: dict[str, ToolDefinition] = {}
        for tool in initial_tools or []:
            self.tools[tool["name"]] = tool

    def steer(self, directive: str) -> None:
        # TODO: implement
        pass

    def register_tool(self, tool: ToolDefinition) -> None:
        # TODO: implement
        pass

    def step(self, input_text: str) -> AgentStepResult:
        self.history.append(input_text)
        return AgentStepResult(
            response=f"Processed: {input_text}",
            active_directives=list(self.directives),
            available_tools=list(self.tools.keys()),
        )
