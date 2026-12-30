# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportUnknownLambdaType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false, reportIndexIssue=false, reportArgumentType=false, reportReturnType=false
"""Lab 20 Solution: Multi-Agent Supervisor on the real LangGraph runtime.

A StateGraph routes work to registered worker nodes. Routing decisions come
from a recorded Responses provider injected at a typed seam, never from a
hard-coded role string. A MemorySaver checkpointer persists each thread.
"""

from __future__ import annotations

import json
import sys
import uuid
from pathlib import Path
from typing import Annotated, Any, Protocol, TypedDict

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph

from shared.agents import (
    AgentMessage,
    ResponsesItem,
    from_responses_items,
    to_responses_items,
)
from shared.live import responses_seam_from_env


class WorkerHandler(Protocol):
    def __call__(self, prompt: str, context: dict[str, str]) -> str: ...


class WorkflowStep(TypedDict):
    role: str
    prompt: str
    output_key: str


class WorkflowResult(TypedDict):
    results: dict[str, str]
    final_summary: str
    thread_id: str
    order: list[str]


class RoutingParams(TypedDict):
    model: str
    input: list[ResponsesItem]
    tools: list[ResponsesItem]


class RoutingSeam(Protocol):
    responses: Any


def recorded_routing_provider(
    turns: list[list[ResponsesItem]],
) -> RoutingSeam:
    """A deterministic recorded provider; each call returns one recorded turn."""
    calls: list[RoutingParams] = []

    class Provider:
        def __init__(self) -> None:
            self.calls = calls
            self.responses = self

        def create(self, params: RoutingParams) -> dict[str, Any]:
            calls.append(params)
            turn = len(calls) - 1
            if turn >= len(turns):
                raise RuntimeError("Routing script exhausted")
            return {"output": list(turns[turn])}

    return Provider()


def live_routing_system(roles: list[str], steps: list[WorkflowStep]) -> str:
    """What a live model is told before it routes (``LIVE=1`` only)."""
    listed = "\n".join(f"Step {i}: {step['prompt']}" for i, step in enumerate(steps))
    return (
        "You are the supervisor of a team of workers. The workers are: "
        f"{', '.join(roles)}. The steps are:\n{listed}\n"
        "When asked to choose the next worker for a step, call route_to_worker "
        "with the role of the worker that should do it."
    )


def route_decision_from(items: list[ResponsesItem]) -> str:
    messages: list[AgentMessage] = from_responses_items(items)
    for message in messages:
        calls = message.get("toolCalls", [])
        if calls and calls[0]["name"] == "route_to_worker":
            arguments = calls[0]["arguments"]
            args = json.loads(arguments) if isinstance(arguments, str) else arguments
            role = args.get("role")
            if isinstance(role, str):
                return role
    raise RuntimeError("Recorded routing provider did not name a worker")


def _merge_dict(a: dict[str, str] | None, b: dict[str, str]) -> dict[str, str]:
    return {**(a or {}), **b}


def _append(a: list[str] | None, b: list[str]) -> list[str]:
    return [* (a or []), *b]


def _replace(_a: Any, b: Any) -> Any:
    return b


class SupervisorState(TypedDict):
    results: Annotated[dict[str, str], _merge_dict]
    order: Annotated[list[str], _append]
    stepIndex: Annotated[int, _replace]
    route: Annotated[str, _replace]
    steps: Annotated[list[WorkflowStep], _replace]
    finalSummary: Annotated[str, _replace]


class MultiAgentSupervisor:
    def __init__(self, routing_provider: RoutingSeam | None = None) -> None:
        """Without a provider, run_workflow records one that follows the steps in order."""
        self._workers: dict[str, WorkerHandler] = {}
        self._blackboard: dict[str, str] = {}
        self._checkpointer = MemorySaver()
        self._routing_provider = routing_provider

    def register_worker(self, role: str, handler: WorkerHandler) -> None:
        self._workers[role] = handler

    def set_shared_context(self, key: str, value: str) -> None:
        self._blackboard[key] = value

    def get_shared_context(self, key: str) -> str | None:
        return self._blackboard.get(key)

    def get_all_context(self) -> dict[str, str]:
        return dict(self._blackboard)

    def get_checkpointer(self) -> MemorySaver:
        return self._checkpointer

    def route_task(self, role: str, prompt: str) -> str:
        """Run a single worker inside a real one-node graph with a checkpointer."""
        worker = self._workers.get(role)
        if worker is None:
            raise KeyError(f'Worker with role "{role}" not registered')
        graph = (
            StateGraph(SupervisorState)
            .add_node(
                "worker",
                lambda state: {
                    "order": [role],
                    "results": {role: worker(prompt, self.get_all_context())},
                },
            )
            .add_edge(START, "worker")
            .add_edge("worker", END)
            .compile(checkpointer=self._checkpointer)
        )
        final = graph.invoke(
            {
                "steps": [],
                "results": {},
                "order": [],
                "stepIndex": 0,
                "route": role,
                "finalSummary": "",
            },
            {"configurable": {"thread_id": f"route-{role}-{len(prompt)}"}},
        )
        return final["results"][role]

    def run_workflow(
        self,
        steps: list[WorkflowStep],
        thread_id: str | None = None,
        routing_provider: RoutingSeam | None = None,
    ) -> WorkflowResult:
        # The provider of this run, else that of the supervisor, else a recording that
        # follows the steps. Another recording proves that the graph routes on its data.
        provider = (
            routing_provider
            or self._routing_provider
            # Offline: a recording that follows the steps. With LIVE=1: a local
            # model routes, told the workers and the steps (shared.live).
            or responses_seam_from_env(
                recorded_routing_provider(
                    [
                        [
                            {
                                "type": "function_call",
                                "call_id": f"route_{index}",
                                "name": "route_to_worker",
                                "arguments": json.dumps({"role": step["role"]}),
                            }
                        ]
                        for index, step in enumerate(steps)
                    ]
                ),
                live_routing_system(list(self._workers), steps),
            )
        )

        def supervisor(state: SupervisorState) -> dict[str, Any]:
            turn = provider.responses.create(
                {
                    "model": "recorded-fixture",
                    "input": to_responses_items(
                        [
                            {
                                "role": "user",
                                "content": (
                                    f'Choose the next worker for step {state["stepIndex"]}.'
                                ),
                            }
                        ]
                    ),
                    "tools": [
                        {
                            "type": "function",
                            "name": "route_to_worker",
                            "description": "Choose the worker role for the next step",
                            "parameters": {
                                "type": "object",
                                "properties": {"role": {"type": "string"}},
                                "required": ["role"],
                            },
                            "strict": False,
                        }
                    ],
                }
            )
            role = route_decision_from(turn["output"])
            if role not in self._workers:
                raise RuntimeError(f'Supervisor routed to unregistered worker "{role}"')
            return {"route": role}

        def work(state: SupervisorState) -> dict[str, Any]:
            step = state["steps"][state["stepIndex"]]
            output = self._workers[state["route"]](step["prompt"], self.get_all_context())
            self._blackboard[step["output_key"]] = output
            return {
                "results": {step["output_key"]: output},
                "order": [state["route"]],
                "stepIndex": state["stepIndex"] + 1,
            }

        def consolidate(state: SupervisorState) -> dict[str, Any]:
            parts = [f"{key}: {value}" for key, value in state["results"].items()]
            return {
                "finalSummary": (
                    f'Workflow completed with {len(state["steps"])} steps:\n'
                    + "\n".join(parts)
                )
            }

        graph = (
            StateGraph(SupervisorState)
            .add_node("supervisor", supervisor)
            .add_node("work", work)
            .add_node("consolidate", consolidate)
            .add_edge(START, "supervisor")
            .add_edge("supervisor", "work")
            .add_conditional_edges(
                "work",
                lambda state: (
                    "supervisor"
                    if state["stepIndex"] < len(state["steps"])
                    else "consolidate"
                ),
            )
            .add_edge("consolidate", END)
            .compile(checkpointer=self._checkpointer)
        )

        # Random, not id(graph): Python reuses an id once its object is gone, and a run on an
        # old thread would merge that thread's results into its own.
        tid = thread_id or f"workflow-{uuid.uuid4()}"
        final = graph.invoke(
            {
                "steps": steps,
                "results": {},
                "order": [],
                "stepIndex": 0,
                "route": "",
                "finalSummary": "",
            },
            {"configurable": {"thread_id": tid}},
        )
        return {
            "results": final["results"],
            "final_summary": final["finalSummary"],
            "thread_id": tid,
            "order": final["order"],
        }
