# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownLambdaType=false, reportTypedDictNotRequiredAccess=false, reportMissingImports=false, reportAttributeAccessIssue=false, reportUnknownParameterType=false

"""Tests for the real shared graph adapter (Python track).

Mirrors ``shared/graph/graph.test.ts`` name for name.
"""

from __future__ import annotations

from typing import Any

import pytest

from shared.graph import (
    END,
    START,
    AgentGraphState,
    Command,
    MemoryCheckpointer,
    append_messages,
    create_graph,
    fork_from,
    graph_history,
    interrupt,
    resume_graph,
    stream_graph,
    thread_config,
)


def build_loop(checkpointer: MemoryCheckpointer):
    calls = {"n": 0}

    def agent(state: AgentGraphState) -> dict[str, Any]:
        if not any(m.get("role") == "tool" for m in state.get("messages", [])) and calls["n"] == 0:
            calls["n"] += 1
            return {
                "messages": [{"role": "assistant", "content": "calling tool"}],
                "lastNode": "agent",
                "step": state.get("step", 0) + 1,
            }
        tool = next(
            (m for m in reversed(state.get("messages", [])) if m.get("role") == "tool"),
            None,
        )
        return {
            "messages": [{"role": "assistant", "content": f"answer:{tool.get('content') if tool else 'none'}"}],
            "lastNode": "agent",
            "step": state.get("step", 0) + 1,
        }

    def tools(state: AgentGraphState) -> dict[str, Any]:
        return {
            "messages": [{"role": "tool", "content": "recorded-value"}],
            "lastNode": "tools",
            "step": state.get("step", 0) + 1,
        }

    def router(state: AgentGraphState) -> str:
        last = state.get("messages", [])
        return "tools" if last and last[-1]["content"] == "calling tool" else END

    return create_graph(
        AgentGraphState,
        {"agent": agent, "tools": tools},
        [("tools", "agent")],
        conditional_edges={"agent": router},
        checkpointer=checkpointer,
    )


def test_append_messages_is_a_real_reducer() -> None:
    result = append_messages([{"role": "user"}], [{"role": "tool"}])
    assert len(result) == 2


def test_runs_nodes_conditional_edges_and_reducer() -> None:
    graph = build_loop(MemoryCheckpointer())
    out = graph.invoke({"messages": [{"role": "user", "content": "question"}]}, config=thread_config("run-1"))
    assert [m["role"] for m in out["messages"]] == ["user", "assistant", "tool", "assistant"]
    assert out["messages"][-1]["content"] == "answer:recorded-value"
    assert out["step"] == 3


def test_interrupt_pauses_and_resume_delivers_value() -> None:
    seen: list[Any] = []

    def gate(state: AgentGraphState) -> dict[str, Any]:
        decision = interrupt({"question": "approve?"})
        seen.append(decision)
        return {
            "messages": [{"role": "assistant", "content": f"decision:{decision}"}],
            "lastNode": "gate",
            "step": state.get("step", 0) + 1,
        }

    graph = create_graph(AgentGraphState, {"gate": gate}, [], checkpointer=MemoryCheckpointer())
    paused = graph.invoke({}, config=thread_config("interrupt-1"))
    assert len(paused["__interrupt__"]) == 1
    assert seen == []

    resumed = resume_graph(graph, "interrupt-1", {"approved": True})
    assert seen == [{"approved": True}]
    assert "decision:" in resumed["messages"][-1]["content"]
    assert len(graph_history(graph, "interrupt-1")) >= 3


def test_streams_real_node_updates() -> None:
    graph = build_loop(MemoryCheckpointer())
    events = stream_graph(graph, {"messages": [{"role": "user", "content": "stream me"}]}, "stream-1")
    assert len(events) >= 3
    assert '"tools"' in str(events) or "'tools'" in str(events)


def test_supports_subgraphs_as_node_actions() -> None:
    inner = create_graph(
        AgentGraphState,
        {
            "inner": lambda s: {
                "messages": [{"role": "assistant", "content": "inner"}],
                "lastNode": "inner",
                "step": s.get("step", 0) + 1,
            }
        },
        [],
    )
    outer = create_graph(
        AgentGraphState,
        {
            "prepare": lambda s: {"lastNode": "prepare", "step": s.get("step", 0) + 1},
            "inner": inner,
        },
        [("prepare", "inner"), ("inner", END)],
    )
    out = outer.invoke({}, config=thread_config("subgraph-1"))
    assert [m["content"] for m in out["messages"]] == ["inner"]
    assert out["lastNode"] == "inner"


def test_mutation_fork_changes_resumed_answer() -> None:
    graph = build_loop(MemoryCheckpointer())
    graph.invoke({"messages": [{"role": "user", "content": "q"}]}, config=thread_config("fork-1"))
    fork_from(
        graph,
        "fork-1",
        "tools",
        {"messages": [{"role": "tool", "content": "mutated-value"}], "lastNode": "tools"},
    )
    branched = graph.invoke(None, config=thread_config("fork-1"))
    assert branched["messages"][-1]["content"] == "answer:mutated-value"


def test_mutation_graph_without_checkpointer_has_no_history() -> None:
    def gate(state: AgentGraphState) -> dict[str, Any]:
        interrupt({"question": "approve?"})
        return {"lastNode": "gate"}

    graph = create_graph(AgentGraphState, {"gate": gate}, [])
    # Both tracks fail closed: no checkpointer, so interrupt cannot pause.
    with pytest.raises(ValueError, match="No checkpointer set"):
        graph.invoke({}, config=thread_config("no-saver"))
    with pytest.raises(ValueError):
        graph_history(graph, "no-saver")


def test_start_end_and_command_are_real() -> None:
    assert START == "__start__"
    assert END == "__end__"
    assert Command(resume=1) is not None
