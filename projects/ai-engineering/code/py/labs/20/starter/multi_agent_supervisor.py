"""Lab 20 Starter: Multi-Agent Supervisor.

YOUR TASK: build a real LangGraph StateGraph whose supervisor node takes
routing decisions from a recorded Responses provider seam, routes work to
worker nodes, and persists each thread in a checkpointer.
"""

from __future__ import annotations

from typing import Any, Protocol, TypedDict

from langgraph.checkpoint.memory import MemorySaver

from shared.agents import ResponsesItem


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


def recorded_routing_provider(turns: list[list[ResponsesItem]]) -> RoutingSeam:
    raise NotImplementedError("TODO: recorded_routing_provider - deterministic routing seam")


def route_decision_from(items: list[ResponsesItem]) -> str:
    raise NotImplementedError("TODO: route_decision_from - read the recorded routing decision")


class MultiAgentSupervisor:
    def __init__(self, routing_provider: RoutingSeam | None = None) -> None:
        # run_workflow uses this provider when its caller does not name one.
        raise NotImplementedError("TODO: MultiAgentSupervisor.__init__")

    def register_worker(self, role: str, handler: Any) -> None:
        raise NotImplementedError("TODO: register_worker")

    def set_shared_context(self, key: str, value: str) -> None:
        raise NotImplementedError("TODO: set_shared_context")

    def get_shared_context(self, key: str) -> str | None:
        raise NotImplementedError("TODO: get_shared_context")

    def get_all_context(self) -> dict[str, str]:
        raise NotImplementedError("TODO: get_all_context")

    def get_checkpointer(self) -> MemorySaver:
        raise NotImplementedError("TODO: get_checkpointer")

    def route_task(self, role: str, prompt: str) -> str:
        raise NotImplementedError("TODO: route_task - run the worker inside a real graph node")

    def run_workflow(
        self,
        steps: list[WorkflowStep],
        thread_id: str | None = None,
        routing_provider: RoutingSeam | None = None,
    ) -> WorkflowResult:
        raise NotImplementedError("TODO: run_workflow - compile and invoke a LangGraph supervisor")
