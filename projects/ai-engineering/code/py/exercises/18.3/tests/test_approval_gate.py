"""Exercise 18.3: Human-in-the-Loop Approval Gate Tests (Python track).

The Python twin of code/ts/exercises/18.3/tests/index.test.ts.
"""

from __future__ import annotations

from typing import Any

from bookrun.target import load
from shared.agents import (
    AgentMessage,
    MockAgentProvider,
    ToolDefinition,
    ToolRegistry,
)

mod = load("approval_gate")
GatedAgent = mod.GatedAgent


class EnvironmentHelper:
    def __init__(self) -> None:
        self.refund_issued = False
        self.tools = ToolRegistry()

        def check_balance() -> dict[str, Any]:
            return {"balance": 150}

        tool_balance: ToolDefinition = {
            "name": "check_balance",
            "description": "Check user balance",
            "parameters": {"type": "object"},
            "execute": check_balance,
        }

        def issue_refund(amount: float) -> dict[str, Any]:
            self.refund_issued = True
            return {"status": "success", "refunded": amount}

        tool_refund: ToolDefinition = {
            "name": "issue_refund",
            "description": "Irreversible money refund",
            "parameters": {
                "type": "object",
                "properties": {"amount": {"type": "number"}},
                "required": ["amount"],
            },
            "execute": issue_refund,
        }

        self.tools.register(tool_balance)
        self.tools.register(tool_refund)


def test_executes_safe_tools_without_pausing() -> None:
    env = EnvironmentHelper()

    scripted: list[AgentMessage] = [
        {
            "role": "assistant",
            "content": "Checking balance first.",
            "toolCalls": [
                {"id": "call_1", "name": "check_balance", "arguments": {}}
            ],
        },
        {
            "role": "assistant",
            "content": "Your balance is $150.",
        },
    ]

    provider = MockAgentProvider(scripted)
    agent = GatedAgent(
        tools=env.tools,
        provider=provider,
        protected_tools=["issue_refund"],
    )

    state = agent.run("What is my balance?")
    assert state["status"] == "completed"
    assert state["finalAnswer"] == "Your balance is $150."
    assert env.refund_issued is False


def test_pauses_execution_on_protected_tool() -> None:
    env = EnvironmentHelper()

    scripted: list[AgentMessage] = [
        {
            "role": "assistant",
            "content": "Initiating refund of $50.",
            "toolCalls": [
                {
                    "id": "call_refund",
                    "name": "issue_refund",
                    "arguments": {"amount": 50},
                }
            ],
        }
    ]

    provider = MockAgentProvider(scripted)
    agent = GatedAgent(
        tools=env.tools,
        provider=provider,
        protected_tools=["issue_refund"],
    )

    state = agent.run("Please refund $50.")
    assert state["status"] == "paused_for_approval"
    pending = state.get("pendingApproval")
    assert pending is not None
    assert pending["name"] == "issue_refund"
    assert env.refund_issued is False


def test_resumes_and_executes_tool_on_approval() -> None:
    env = EnvironmentHelper()

    scripted: list[AgentMessage] = [
        {
            "role": "assistant",
            "content": "Initiating refund of $50.",
            "toolCalls": [
                {
                    "id": "call_refund",
                    "name": "issue_refund",
                    "arguments": {"amount": 50},
                }
            ],
        },
        {
            "role": "assistant",
            "content": "Refund of $50 has been successfully processed.",
        },
    ]

    provider = MockAgentProvider(scripted)
    agent = GatedAgent(
        tools=env.tools,
        provider=provider,
        protected_tools=["issue_refund"],
    )

    initial = agent.run("Refund $50.")
    assert initial["status"] == "paused_for_approval"
    assert env.refund_issued is False

    resumed = agent.resume({"approved": True})
    assert resumed["status"] == "completed"
    assert "successfully processed" in (resumed.get("finalAnswer") or "")
    assert env.refund_issued is True


def test_informs_model_of_operator_rejection() -> None:
    env = EnvironmentHelper()

    scripted: list[AgentMessage] = [
        {
            "role": "assistant",
            "content": "Attempting refund.",
            "toolCalls": [
                {
                    "id": "call_refund",
                    "name": "issue_refund",
                    "arguments": {"amount": 50},
                }
            ],
        },
        {
            "role": "assistant",
            "content": "The refund was rejected by management. I have aborted the transaction.",
        },
    ]

    provider = MockAgentProvider(scripted)
    agent = GatedAgent(
        tools=env.tools,
        provider=provider,
        protected_tools=["issue_refund"],
    )

    agent.run("Refund $50.")
    resumed = agent.resume(
        {"approved": False, "reason": "Order is outside 30-day window"}
    )

    assert resumed["status"] == "completed"
    assert env.refund_issued is False
    assert "rejected by management" in (resumed.get("finalAnswer") or "")


def test_every_call_of_one_turn_gets_a_result_and_each_protected_one_is_asked() -> None:
    env = EnvironmentHelper()
    dropped: list[str] = []
    env.tools.register(
        {
            "name": "drop_table",
            "description": "Irreversible",
            "parameters": {"type": "object"},
            "execute": lambda: dropped.append("dropped"),
        }
    )
    provider = MockAgentProvider(
        [
            {
                "role": "assistant",
                "content": "Three things at once.",
                "toolCalls": [
                    {"id": "c1", "name": "check_balance", "arguments": {}},
                    {"id": "c2", "name": "issue_refund", "arguments": {"amount": 50}},
                    {"id": "c3", "name": "drop_table", "arguments": {}},
                ],
            },
            {"role": "assistant", "content": "Refunded; the table stays."},
        ]
    )
    agent = GatedAgent(
        tools=env.tools,
        provider=provider,
        protected_tools=["issue_refund", "drop_table"],
    )

    assert agent.run("Do it all.")["pendingApproval"]["id"] == "c2"
    second = agent.resume({"approved": True})
    assert second["status"] == "paused_for_approval"
    assert second["pendingApproval"]["id"] == "c3"
    done = agent.resume({"approved": False, "reason": "too risky"})

    assert done["status"] == "completed"
    assert dropped == []
    results = {m["toolResult"]["callId"]: m for m in done["messages"] if m["role"] == "tool"}
    assert sorted(results) == ["c1", "c2", "c3"]
    # The rejection reaches the model as an error with the operator's reason in it.
    assert results["c3"]["toolResult"]["isError"] is True
    assert "too risky" in results["c3"]["content"]
