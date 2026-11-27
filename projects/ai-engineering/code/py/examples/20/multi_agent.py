# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportUnknownLambdaType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false, reportIndexIssue=false, reportArgumentType=false, reportReturnType=false
"""Chapter 20 Example: Multi-Agent Systems & Frameworks (Python track).

The supervisor is a real LangGraph StateGraph with a MemorySaver checkpointer.
Each specialist's output comes from a recorded Responses fixture injected at a
typed provider seam and converted with the shared Responses converters.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Annotated, Any, Protocol, TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph

from shared.agents import AgentMessage, ResponsesItem, from_responses_items


class WorkerResponsesSeam(Protocol):
    responses: Any


def recorded_worker_provider(script: dict[str, list[ResponsesItem]]) -> WorkerResponsesSeam:
    class Provider:
        def __init__(self) -> None:
            self.responses = self

        def create(self, params: dict[str, Any]) -> dict[str, Any]:
            role = params["input"][0]["content"]
            items = script.get(role)
            if items is None:
                raise RuntimeError(f"No recording for worker {role}")
            return {"output": list(items)}

    return Provider()


def text_from_responses(items: list[ResponsesItem]) -> str:
    messages: list[AgentMessage] = from_responses_items(items)
    return "\n".join(m["content"] for m in messages if m.get("content"))


worker_script: dict[str, list[ResponsesItem]] = {
    "research": [
        {
            "type": "message",
            "role": "assistant",
            "content": "Time complexity O(1) get/put via hash map and doubly linked list.",
        }
    ],
    "code": [
        {
            "type": "message",
            "role": "assistant",
            "content": "LRUCache class with capacity, get, and put implemented.",
        }
    ],
    "review": [
        {
            "type": "message",
            "role": "assistant",
            "content": "Edge cases verified (eviction on full capacity, key update reordering).",
        }
    ],
}


def _replace(_a: Any, b: Any) -> Any:
    return b


class SupervisorState(TypedDict):
    step: Annotated[int, _replace]


class MultiAgentSupervisor:
    def __init__(self, provider: WorkerResponsesSeam | None = None) -> None:
        self.shared_context: dict[str, str] = {}
        self.provider = provider or recorded_worker_provider(worker_script)
        self.checkpointer = MemorySaver()

    def get_checkpointer(self) -> MemorySaver:
        return self.checkpointer

    def execute_task(self, task_desc: str) -> list[str]:
        logs: list[str] = []

        def log(message: str) -> None:
            logs.append(message)
            print(message)

        def run_worker(role: str, prompt: str, key: str, step_number: int) -> dict[str, int]:
            log(f'[Supervisor] Delegated step {step_number} to {role}: "{prompt}"')
            recorded = self.provider.responses.create(
                {"model": "recorded-fixture", "input": [{"role": "user", "content": key}]}
            )
            output = text_from_responses(recorded["output"])
            self.shared_context[key] = output
            log(f"[{role}] Completed: {output}")
            return {"step": step_number}

        graph = (
            StateGraph(SupervisorState)
            .add_node("start", lambda state: (log(f'[Supervisor] Inbound task: "{task_desc}"'), {"step": 0})[1])
            .add_node(
                "research",
                lambda state: run_worker(
                    "ResearchAgent",
                    "Find LRU cache complexity and interfaces",
                    "research",
                    1,
                ),
            )
            .add_node(
                "code",
                lambda state: run_worker(
                    "CodingAgent",
                    "Write LRU cache TypeScript/Python implementation",
                    "code",
                    2,
                ),
            )
            .add_node(
                "review",
                lambda state: run_worker(
                    "ReviewAgent",
                    "Review implementation for edge cases",
                    "review",
                    3,
                ),
            )
            .add_node(
                "consolidate",
                lambda state: (
                    log("[Supervisor] Consolidated Final Result:"),
                    log("- Design: Doubly linked list + Map (O(1) lookups and updates)."),
                    log("- Implementation: Complete with capacity-bounded eviction."),
                    log("- Verification: Approved by ReviewAgent."),
                    {"step": 4},
                )[4],
            )
            .add_edge(START, "start")
            .add_edge("start", "research")
            .add_edge("research", "code")
            .add_edge("code", "review")
            .add_edge("review", "consolidate")
            .add_edge("consolidate", END)
            .compile(checkpointer=self.checkpointer)
        )
        graph.invoke({"step": 0}, {"configurable": {"thread_id": f"example-20-{len(task_desc)}"}})
        return logs

    def get_context(self, key: str) -> str | None:
        return self.shared_context.get(key)


def main() -> None:
    MultiAgentSupervisor().execute_task(
        "Implement and document an LRU cache algorithm"
    )


if __name__ == "__main__":
    main()
