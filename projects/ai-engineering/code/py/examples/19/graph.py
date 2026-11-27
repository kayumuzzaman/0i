# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false

"""Chapter 19 Example: a REAL LangGraph graph, checkpoints and time travel.

The graph is built with the installed ``langgraph`` runtime through
``shared.graph``. It uses real typed state channels and reducers, a conditional
edge, a real in-memory checkpointer, and a real checkpoint fork. No model is
called: the agent node reads recorded turns from a typed provider seam and the
tool node reads a recorded tool result. Those fixtures are injected, not
produced by keyword matching on the question.

Run it with ``uv run python examples/19/graph.py``. The output is recorded in
``graph.txt``, matching the TypeScript twin byte for byte.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, TypedDict, cast

# code/py goes on the path so `shared.graph` imports when run directly.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.graph import (
    END,
    AgentGraphState,
    MemoryCheckpointer,
    create_graph,
    fork_from,
    graph_history,
    thread_config,
)


class RecordedTurn(TypedDict, total=False):
    content: str
    toolCalls: list[dict[str, Any]]


class RecordedTurnProvider:
    """A typed provider seam: turns are recorded fixtures, never model calls."""

    def __init__(self, turns: list[RecordedTurn]) -> None:
        self._turns = list(turns)
        self._index = 0

    def next_turn(self) -> RecordedTurn:
        if self._index >= len(self._turns):
            raise ValueError("Recorded provider ran out of turns")
        turn = self._turns[self._index]
        self._index += 1
        return turn


AGENT_TURNS: list[RecordedTurn] = [
    {
        "content": "I need to check cluster metrics.",
        "toolCalls": [{"name": "query_metrics", "args": {"metric": "cache_hit_ratio"}}],
    },
    # The template is recorded; the observed tool value is inserted by the node.
    {"content": "Kestrel cache hit ratio is {value} across 8 gateway nodes."},
]

RECORDED_TOOL_RESULTS: dict[str, str] = {
    "query_metrics": json.dumps({"metric": "cache_hit_ratio", "value": "94.2%"}),
}


def last_tool_value(state: AgentGraphState) -> str:
    tool = next(
        (m for m in reversed(state.get("messages", [])) if m.get("role") == "tool"),
        None,
    )
    if tool is None:
        return "unknown"
    try:
        parsed = json.loads(tool["content"])
        value = parsed.get("value")
        return str(value) if value is not None else tool["content"]
    except (json.JSONDecodeError, AttributeError):
        return tool["content"]


def create_cache_graph(checkpointer: MemoryCheckpointer, turns: list[RecordedTurn]):
    provider = RecordedTurnProvider(turns)

    def agent(state: AgentGraphState) -> dict[str, Any]:
        turn = provider.next_turn()
        content = turn["content"].replace("{value}", last_tool_value(state))
        message: dict[str, Any] = {"role": "assistant", "content": content}
        calls = turn.get("toolCalls")
        if calls:
            message["toolCalls"] = [
                {
                    "id": f"call-{state.get('step', 0) + 1}",
                    "name": call["name"],
                    "arguments": call["args"],
                }
                for call in calls
            ]
        return {
            "messages": [message],
            "lastNode": "agent",
            "step": state.get("step", 0) + 1,
        }

    def tools(state: AgentGraphState) -> dict[str, Any]:
        messages = state.get("messages", [])
        last = messages[-1] if messages else cast(dict[str, Any], {})
        calls = last.get("toolCalls") or []
        name = calls[0]["name"] if calls else ""
        return {
            "messages": [
                {
                    "role": "tool",
                    "content": RECORDED_TOOL_RESULTS.get(
                        name, json.dumps({"value": "unknown"})
                    ),
                }
            ],
            "lastNode": "tools",
            "step": state.get("step", 0) + 1,
        }

    def router(state: AgentGraphState) -> str:
        messages = state.get("messages", [])
        last = messages[-1] if messages else cast(dict[str, Any], {})
        return "tools" if last.get("toolCalls") else END

    return create_graph(
        AgentGraphState,
        {"agent": agent, "tools": tools},
        [("tools", "agent")],
        conditional_edges={"agent": router},
        checkpointer=checkpointer,
    )


def main() -> None:
    checkpointer = MemoryCheckpointer()
    app = create_cache_graph(checkpointer, AGENT_TURNS)

    print("=== Initial Run (Thread: session-1) ===")
    final_state = app.invoke(
        {"messages": [{"role": "user", "content": "What is our current cache performance?"}]},
        config=thread_config("session-1"),
    )
    print(f"Final answer: {final_state['messages'][-1]['content']}")
    print(f"Total steps: {final_state['step']}")

    print("\n=== Checkpoint History ===")
    history = [
        snap
        for snap in graph_history(app, "session-1")
        if cast(dict[str, Any], snap.values).get("lastNode")
    ]
    for snap in history:
        values = cast(AgentGraphState, snap.values)
        next_nodes = tuple(snap.next)
        next_str = ",".join(next_nodes) if next_nodes else "END"
        node = values["lastNode"].ljust(6)
        print(
            f"[cp-{values['step']}] Node: {node} | Messages: "
            f"{len(values['messages'])} | Next: {next_str}"
        )

    print("\n=== Time Travel & Branching (Fork from Checkpoint 2) ===")
    fork_from(
        app,
        "session-1",
        "tools",
        {
            "messages": [
                {
                    "role": "tool",
                    "content": json.dumps(
                        {"metric": "cache_hit_ratio", "value": "99.8% (warm-cache)"}
                    ),
                }
            ],
            "lastNode": "tools",
        },
    )
    # A fresh recorded provider: the branch only needs the final-answer turn.
    branched_app = create_cache_graph(checkpointer, [AGENT_TURNS[1]])
    branched_state = branched_app.invoke(None, config=thread_config("session-1"))
    print(f"Branched answer: {branched_state['messages'][-1]['content']}")
    print(f"Branched thread steps: {branched_state['step']}")


if __name__ == "__main__":
    main()
