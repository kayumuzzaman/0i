# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportMissingImports=false, reportAttributeAccessIssue=false

"""Lab 19 checkpoint tests against the real LangGraph runtime (Python track).

Mirrors ``code/ts/labs/19/tests/checkpoints.test.ts``.
"""

from __future__ import annotations

from typing import Any

import pytest

from bookrun.target import load
from shared.agents import MockAgentProvider
from shared.graph import graph_history, thread_config

agent_mod = load("agent")


def initial(question: str) -> dict[str, Any]:
    return {
        "messages": [{"role": "user", "content": question}],
        "status": "running",
        "step": 0,
        "maxSteps": 6,
    }


def test_checkpoint_1_executes_offline_with_mock_provider() -> None:
    checkpointer = agent_mod.MemorySaver()
    provider = MockAgentProvider(agent_mod.SCRIPTED_RESPONSES["readOnly"])
    graph = agent_mod.build_lab_agent(provider, checkpointer)

    final = graph.invoke(initial("How is caching configured?"), config=thread_config("test-offline-1"))
    assert final["status"] == "completed"
    assert len(final["messages"]) == 4
    assert "two-tier caching" in final["messages"][-1]["content"]


def test_checkpoint_2_checkpointer_captures_all_intermediate_steps() -> None:
    checkpointer = agent_mod.MemorySaver()
    provider = MockAgentProvider(agent_mod.SCRIPTED_RESPONSES["readOnly"])
    graph = agent_mod.build_lab_agent(provider, checkpointer)

    graph.invoke(initial("Explain caching."), config=thread_config("test-thread-trace"))
    history = [
        snap
        for snap in graph_history(graph, "test-thread-trace")
        if snap.values.get("lastNode")
    ]
    assert [snap.values["lastNode"] for snap in history] == ["agent", "tools", "agent"]
    assert history[-1].values["status"] == "completed"


def test_checkpoint_3_triggers_real_interrupt_on_sensitive_tool() -> None:
    checkpointer = agent_mod.MemorySaver()
    provider = MockAgentProvider(agent_mod.SCRIPTED_RESPONSES["sensitiveApproval"])
    graph = agent_mod.build_lab_agent(provider, checkpointer)

    graph.invoke(
        initial("Create an incident ticket for outage."),
        config=thread_config("ticket-thread-1"),
    )
    snapshot = graph.get_state(thread_config("ticket-thread-1"))
    pending = snapshot.tasks[0].interrupts[0].value
    assert pending["type"] == "approval"
    assert pending["call"]["name"] == "draft_ticket"
    assert "tools" in snapshot.next


def test_checkpoint_4_resumes_after_supervisor_approval() -> None:
    checkpointer = agent_mod.MemorySaver()
    provider = MockAgentProvider(agent_mod.SCRIPTED_RESPONSES["sensitiveApproval"])
    graph = agent_mod.build_lab_agent(provider, checkpointer)

    graph.invoke(initial("Create an incident ticket."), config=thread_config("resume-thread-1"))
    resumed = agent_mod.resume_with_approval(graph, "resume-thread-1", True)
    assert resumed["status"] == "completed"
    assert resumed.get("pendingApproval") is None
    assert any("KES-TICKET-8821" in m["content"] for m in resumed["messages"])


def test_checkpoint_5_handles_supervisor_rejection() -> None:
    checkpointer = agent_mod.MemorySaver()
    provider = MockAgentProvider(
        [
            agent_mod.SCRIPTED_RESPONSES["sensitiveApproval"][0],
            {"role": "assistant", "content": "The action was cancelled per your instructions."},
        ]
    )
    graph = agent_mod.build_lab_agent(provider, checkpointer)

    graph.invoke(initial("Create an incident ticket."), config=thread_config("reject-thread-1"))
    resumed = agent_mod.resume_with_approval(graph, "reject-thread-1", False)
    assert resumed["status"] == "completed"
    assert any("rejected" in m["content"] for m in resumed["messages"])


def test_checkpoint_6_checkpointer_state_survives_recompilation() -> None:
    checkpointer = agent_mod.MemorySaver()
    first = agent_mod.build_lab_agent(
        MockAgentProvider(agent_mod.SCRIPTED_RESPONSES["readOnly"]), checkpointer
    )
    first.invoke(initial("Check docs."), config=thread_config("pg-thread-100"))

    second = agent_mod.build_lab_agent(
        MockAgentProvider(agent_mod.SCRIPTED_RESPONSES["readOnly"]), checkpointer
    )
    history = graph_history(second, "pg-thread-100")
    assert len(history) >= 3
    assert history[-1].values["status"] == "completed"


@pytest.mark.parametrize("decision", [False, "yes", "true", "approved", 1])
def test_mutation_a_decision_that_is_not_the_boolean_true_rejects(decision: Any) -> None:
    # Only the boolean True approves. Text such as "yes" does not.
    checkpointer = agent_mod.MemorySaver()
    provider = MockAgentProvider(
        [
            agent_mod.SCRIPTED_RESPONSES["sensitiveApproval"][0],
            {"role": "assistant", "content": "The action was cancelled."},
        ]
    )
    graph = agent_mod.build_lab_agent(provider, checkpointer)
    graph.invoke(initial("Create an incident ticket."), config=thread_config("mutation-thread"))
    resumed = agent_mod.resume_with_approval(graph, "mutation-thread", decision)
    assert not any("KES-TICKET-8821" in m["content"] for m in resumed["messages"])
    assert resumed["status"] == "completed"
