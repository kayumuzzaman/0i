# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportUnknownLambdaType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false, reportIndexIssue=false, reportArgumentType=false, reportReturnType=false
"""Lab 18: ReAct Agent from Scratch (Python reference solution).

The loop executes planned tool calls from a recorded Responses provider or the
legacy mock provider. Reflections are the recorded reasoning items; budgets and
cycle detection are enforced by real counters, not by matching authored text.
"""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from typing import Any, Literal, TypedDict

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "examples" / "18"))

from shared.agents import (
    AgentMessage,
    MockAgentProvider,
    ToolCall,
    ToolDefinition,
    ToolRegistry,
    ToolResult,
    from_responses_items,
    to_responses_items,
    to_responses_tools,
)

_spec = importlib.util.spec_from_file_location(
    "ch18_lab_recorded", ROOT / "examples" / "18" / "recorded.py"
)
assert _spec is not None and _spec.loader is not None
recorded = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(recorded)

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


def _canonical(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


def _signature(call: ToolCall) -> str:
    args = call["arguments"]
    if isinstance(args, str):
        try:
            args = json.loads(args)
        except json.JSONDecodeError:
            pass  # Not JSON: compare the raw text. The registry reports the error.
    return f"{call['name']}:{_canonical(args)}"


class CycleDetector:
    """Periodic-cycle detection over canonical tool-call signatures."""

    def __init__(self, max_history: int = 50) -> None:
        self._signatures: list[str] = []
        self.max_history = max_history

    def record(self, call: ToolCall) -> dict[str, Any] | None:
        self._signatures.append(_signature(call))
        if len(self._signatures) > self.max_history:
            self._signatures.pop(0)
        n = len(self._signatures)
        for period in range(1, n // 2 + 1):
            recent = self._signatures[n - period :]
            previous = self._signatures[n - 2 * period : n - period]
            if recent == previous:
                return {
                    "hasCycle": True,
                    "cycleLength": period,
                    "repeatedSignature": recent[0],
                }
        return None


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
        self.tools = tools
        self.provider = provider
        self.recorded_tools = recorded_tools or tools.list()
        self.system_prompt = system_prompt or (
            "You are a ReAct agent. First write a short plan in your thinking. "
            "Then choose actions one at a time. After every tool observation, "
            "reflect on what it means in your thinking before the next action or final answer."
        )
        self.max_steps = max_steps
        self.detect_cycles = detect_cycles
        self._max_tokens = max_tokens
        self._max_cost = max_cost

    def _is_responses_provider(self) -> bool:
        responses = getattr(self.provider, "responses", None)
        return callable(getattr(responses, "create", None))

    def _next_response(
        self, messages: list[AgentMessage]
    ) -> tuple[AgentMessage, int, int]:
        if self._is_responses_provider():
            response = self.provider.responses.create(
                {
                    "model": "recorded-fixture",
                    "input": to_responses_items(messages),
                    "tools": to_responses_tools(self.recorded_tools),
                }
            )
            merged = recorded.merge_turn_messages(
                from_responses_items(response.output)
            )
            return merged, response.input_tokens, response.output_tokens
        return self.provider.generate_next(messages), 0, 0

    def run(self, task: str) -> RunResult:
        messages: list[AgentMessage] = [
            {"role": "system", "content": self.system_prompt},
            {"role": "user", "content": task},
        ]
        steps: list[StepResult] = []
        reflections: list[Reflection] = []
        detector = CycleDetector()
        plan = "No plan was recorded by the provider."
        status: RunStatus = "running"
        final_answer = ""
        cycle: dict[str, Any] | None = None
        current_step = 0
        # A fresh count for every run: one agent can answer many tasks.
        budget: BudgetUsage = {
            "steps": 0,
            "inputTokens": 0,
            "outputTokens": 0,
            "totalTokens": 0,
            "totalCost": 0.0,
            "isExceeded": False,
            "exceededReason": None,
        }

        while current_step < self.max_steps:
            current_step += 1
            response, input_tokens, output_tokens = self._next_response(messages)

            budget["steps"] = current_step
            budget["inputTokens"] += input_tokens
            budget["outputTokens"] += output_tokens
            budget["totalTokens"] += input_tokens + output_tokens
            budget["totalCost"] += (
                input_tokens * 3 / 1_000_000 + output_tokens * 15 / 1_000_000
            )
            if budget["totalTokens"] >= self._max_tokens:
                budget["exceededReason"] = (
                    f"Token limit reached: {budget['totalTokens']} >= {self._max_tokens}"
                )
            elif budget["totalCost"] >= self._max_cost:
                budget["exceededReason"] = f"Cost limit reached: ${budget['totalCost']:.4f}"
            budget["isExceeded"] = budget["exceededReason"] is not None

            thought = (
                recorded.reasoning_text(response.get("reasoningItems", []))
                or response.get("thinking")
                or (
                    response.get("content", "")
                    if response.get("content", "").startswith("Thought:")
                    else None
                )
            )
            if current_step == 1 and thought:
                plan = thought
            elif thought:
                reflections.append({"step": current_step, "note": thought})

            calls = response.get("toolCalls") or None
            if calls:
                # Stop before the tools run: no model call will read their results.
                if budget["isExceeded"]:
                    status = "budget_exceeded"
                    final_answer = f"Execution stopped: {budget['exceededReason']}."
                    break
                detected: dict[str, Any] | None = None
                if self.detect_cycles:
                    for call in calls:
                        detected = detector.record(call)
                        if detected:
                            break
                if detected:
                    cycle = detected
                    status = "cycle_detected"
                    final_answer = (
                        "Execution stopped: repeated tool cycle of length "
                        f"{detected['cycleLength']} detected."
                    )
                    break

                messages.append(response)
                observations = self.tools.execute_parallel(calls)
                for obs in observations:
                    messages.append(
                        {
                            "role": "tool",
                            "content": (
                                f"Tool Error: {obs.get('error')}"
                                if obs.get("isError")
                                else json.dumps(obs.get("result"))
                            ),
                            "toolResult": obs,
                        }
                    )
                steps.append(
                    {
                        "step": current_step,
                        "thought": thought,
                        "plan": thought if current_step == 1 else None,
                        "reflection": thought if current_step > 1 else None,
                        "toolCalls": calls,
                        "observations": observations,
                    }
                )
            else:
                final_answer = response.get("content", "")
                messages.append(response)
                steps.append(
                    {
                        "step": current_step,
                        "thought": thought,
                        "plan": thought if current_step == 1 else None,
                        "reflection": thought if current_step > 1 else None,
                        "finalAnswer": final_answer,
                    }
                )
                status = "completed"
                break

        if status == "running":
            status = "budget_exceeded"
            budget["isExceeded"] = True
            budget["exceededReason"] = f"maximum steps ({self.max_steps}) exceeded"
            final_answer = (
                f"Execution stopped: maximum steps ({self.max_steps}) exceeded "
                "without reaching a final answer."
            )

        result: RunResult = {
            "finalAnswer": final_answer,
            "steps": steps,
            "status": status,
            "totalSteps": current_step,
            "messages": messages,
            "plan": plan,
            "reflections": reflections,
            "budget": budget,
        }
        if cycle:
            result["cycle"] = cycle
        return result
