"""Lab 18: ReAct Agent from Scratch (Checkpoint Tests)

The Python twin of code/ts/labs/18/tests/checkpoints.test.ts.
Tests offline execution, tool errors, step limits, and gold answer isolation.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Any

from bookrun.target import load
from shared.agents import (
    AgentMessage,
    MockAgentProvider,
    ToolDefinition,
    ToolRegistry,
)

ROOT = Path(__file__).resolve().parents[3]
_recorded_path = ROOT / "examples" / "18" / "recorded.py"
_spec = importlib.util.spec_from_file_location("ch18_lab_recorded_test", _recorded_path)
assert _spec is not None and _spec.loader is not None
recorded = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(recorded)

agent_mod = load("agent")
ReActAgent = agent_mod.ReActAgent


def create_test_registry() -> ToolRegistry:
    registry = ToolRegistry()

    def lookup_order(orderId: str) -> dict[str, Any]:
        if orderId == "ORD-901":
            return {"orderId": "ORD-901", "status": "returned", "total": 250}
        return {"error": f"Order {orderId} not found"}

    order_tool: ToolDefinition = {
        "name": "lookup_order",
        "description": "Look up order status and total by ID",
        "parameters": {
            "type": "object",
            "properties": {"orderId": {"type": "string"}},
            "required": ["orderId"],
        },
        "execute": lookup_order,
    }

    def calculate_discount(amount: float, rate: float) -> dict[str, Any]:
        return {
            "amount": amount,
            "rate": rate,
            "discount": amount * rate,
            "net": amount * (1 - rate),
        }

    discount_tool: ToolDefinition = {
        "name": "calculate_discount",
        "description": "Calculate refund amount given amount and discount rate",
        "parameters": {
            "type": "object",
            "properties": {
                "amount": {"type": "number"},
                "rate": {"type": "number"},
            },
            "required": ["amount", "rate"],
        },
        "execute": calculate_discount,
    }

    def failing_handler() -> None:
        raise RuntimeError("Internal hardware failure")

    failing_tool: ToolDefinition = {
        "name": "failing_tool",
        "description": "A tool that throws an error",
        "parameters": {"type": "object"},
        "execute": failing_handler,
    }

    registry.register(order_tool)
    registry.register(discount_tool)
    registry.register(failing_tool)
    return registry


def test_runs_offline_and_achieves_final_answer() -> None:
    registry = create_test_registry()

    scripted_responses: list[AgentMessage] = [
        {
            "role": "assistant",
            "content": "I need to check the order status first.",
            "thinking": "Let's look up order ORD-901.",
            "toolCalls": [
                {
                    "id": "call_1",
                    "name": "lookup_order",
                    "arguments": {"orderId": "ORD-901"},
                }
            ],
        },
        {
            "role": "assistant",
            "content": "The order total is $250. Now I calculate the 20% restocking fee.",
            "thinking": "Calculate net refund for $250 with rate 0.20.",
            "toolCalls": [
                {
                    "id": "call_2",
                    "name": "calculate_discount",
                    "arguments": {"amount": 250, "rate": 0.2},
                }
            ],
        },
        {
            "role": "assistant",
            "content": (
                "Order ORD-901 is eligible for refund. The 20% restocking fee is $50, "
                "resulting in a net refund of $200."
            ),
            "thinking": "The calculation completed. Formulating the final answer.",
        },
    ]

    provider = MockAgentProvider(scripted_responses)
    agent = ReActAgent(tools=registry, provider=provider, max_steps=5)

    result = agent.run("Calculate refund for ORD-901 with 20% fee.")

    assert result["status"] == "completed"
    assert len(result["steps"]) == 3
    assert "$200" in result["finalAnswer"]
    assert result["steps"][0]["thought"] == "Let's look up order ORD-901."
    # The explicit plan / reflect phases use the provider's recorded thinking.
    assert result["plan"] == "Let's look up order ORD-901."
    assert [r["note"] for r in result["reflections"]] == [
        "Calculate net refund for $250 with rate 0.20.",
        "The calculation completed. Formulating the final answer.",
    ]
    assert result["steps"][0]["plan"] == result["plan"]
    assert result["steps"][1]["reflection"] == result["reflections"][0]["note"]
    assert result["steps"][0]["observations"][0]["isError"] is False
    assert result["steps"][1]["observations"][0]["result"] == {
        "amount": 250,
        "rate": 0.2,
        "discount": 50,
        "net": 200,
    }


def test_handles_tool_errors_gracefully() -> None:
    registry = create_test_registry()

    scripted_responses: list[AgentMessage] = [
        {
            "role": "assistant",
            "content": "Attempting to call failing tool.",
            "thinking": "This tool might fail.",
            "toolCalls": [
                {
                    "id": "call_fail",
                    "name": "failing_tool",
                    "arguments": {},
                }
            ],
        },
        {
            "role": "assistant",
            "content": "I observed the tool error and recovered safely.",
            "thinking": "The tool failed, so I provide a fallback answer.",
        },
    ]

    provider = MockAgentProvider(scripted_responses)
    agent = ReActAgent(tools=registry, provider=provider, max_steps=5)

    result = agent.run("Run failing tool task.")
    assert result["status"] == "completed"
    assert result["steps"][0]["observations"][0]["isError"] is True
    assert "Internal hardware failure" in result["steps"][0]["observations"][0]["error"]
    assert "recovered safely" in result["finalAnswer"]


def test_stops_and_reports_budget_exceeded_on_max_steps() -> None:
    registry = create_test_registry()

    infinite_calls: list[AgentMessage] = [
        {
            "role": "assistant",
            "content": f"Loop step {i + 1}",
            "thinking": f"Still looping on step {i + 1}",
            "toolCalls": [
                {
                    "id": f"call_{i}",
                    "name": "lookup_order",
                    "arguments": {"orderId": "ORD-901"},
                }
            ],
        }
        for i in range(10)
    ]

    provider = MockAgentProvider(infinite_calls)
    agent = ReActAgent(tools=registry, provider=provider, max_steps=3)

    result = agent.run("Loop forever task.")
    assert result["status"] == "budget_exceeded"
    assert result["totalSteps"] == 3
    assert "maximum steps (3) exceeded" in result["finalAnswer"]


def test_gold_answers_never_leak_into_prompts() -> None:
    registry = create_test_registry()
    gold_answer = "SECRET_GOLD_ANSWER_VALUE_12345"

    scripted_responses: list[AgentMessage] = [
        {
            "role": "assistant",
            "content": f"Here is the conclusion: {gold_answer}",
            "thinking": "Revealing final answer.",
        }
    ]

    provider = MockAgentProvider(scripted_responses)
    agent = ReActAgent(tools=registry, provider=provider, max_steps=5)

    result = agent.run("What is the secret answer?")
    initial_messages = result["messages"][:2]
    for msg in initial_messages:
        assert gold_answer not in msg["content"]
    assert gold_answer in result["finalAnswer"]


def _disk_tool() -> ToolDefinition:
    def handler(partition: str) -> dict[str, Any]:
        return {"partition": partition, "availableGb": 120}

    return {
        "name": "get_disk_usage",
        "description": "Disk usage",
        "parameters": {
            "type": "object",
            "properties": {"partition": {"type": "string"}},
            "required": ["partition"],
        },
        "execute": handler,
    }


def test_recorded_tool_calls_and_reflections() -> None:
    disk = _disk_tool()
    provider = recorded.RecordedResponsesProvider(recorded.react_script)
    agent = ReActAgent(
        tools=ToolRegistry().register(disk),
        provider=provider,
        recorded_tools=[disk],
        max_steps=5,
    )
    result = agent.run("Check /data")
    assert result["status"] == "completed"
    assert "inspect the disk usage" in result["plan"]
    assert [r["note"] for r in result["reflections"]] == [
        "Disk usage on /data is 76% (120 GB free of 500 GB). Checking largest directories.",
        "The largest consumers are /data/logs (180 GB) and /data/backups (120 GB).",
    ]
    assert result["steps"][0]["observations"][0]["result"] == {
        "partition": "/data",
        "availableGb": 120,
    }
    assert result["budget"]["inputTokens"] == 120 + 220 + 320
    assert result["budget"]["totalTokens"] == 120 + 220 + 320 + 40 + 45 + 60
    assert len(provider.calls) == 3


def test_periodic_cycle_detection() -> None:
    disk = _disk_tool()

    def repeated(call_id: str) -> dict[str, Any]:
        return {
            "output": [
                recorded.function_call("get_disk_usage", call_id, {"partition": "/data"})
            ],
            "inputTokens": 10,
            "outputTokens": 5,
        }

    provider = recorded.RecordedResponsesProvider(
        [repeated("c1"), repeated("c2"), repeated("c3")]
    )
    agent = ReActAgent(
        tools=ToolRegistry().register(disk),
        provider=provider,
        recorded_tools=[disk],
        max_steps=5,
        detect_cycles=True,
    )
    result = agent.run("Loop")
    assert result["status"] == "cycle_detected"
    assert result["cycle"]["cycleLength"] == 1
    assert len(result["steps"]) == 1


def test_real_token_budget() -> None:
    disk = _disk_tool()
    agent = ReActAgent(
        tools=ToolRegistry().register(disk),
        provider=recorded.RecordedResponsesProvider(recorded.react_script),
        recorded_tools=[disk],
        max_steps=5,
        max_tokens=400,
    )
    result = agent.run("Check /data")
    assert result["status"] == "budget_exceeded"
    assert result["budget"]["totalTokens"] >= 400
    assert "Token limit reached" in result["budget"]["exceededReason"]
    # The second reply passes the limit, so its tools never run.
    assert result["totalSteps"] == 2
    assert len([m for m in result["messages"] if m["role"] == "tool"]) == 1


def test_every_run_starts_with_a_fresh_budget() -> None:
    disk = _disk_tool()
    agent = ReActAgent(
        tools=ToolRegistry().register(disk),
        provider=recorded.RecordedResponsesProvider(recorded.react_script * 2),
        recorded_tools=[disk],
        max_steps=5,
        max_tokens=1000,
    )
    first = agent.run("Check /data")
    second = agent.run("Check /data")
    assert second["status"] == "completed"
    assert second["budget"] == first["budget"]


def test_survives_arguments_that_are_not_valid_json_with_cycle_detection_on() -> None:
    provider = MockAgentProvider(
        [
            {
                "role": "assistant",
                "content": "",
                "toolCalls": [
                    {"id": "c1", "name": "get_disk_usage", "arguments": '{"partition":'}
                ],
            },
            {"role": "assistant", "content": "I could not read the disk."},
        ]
    )
    agent = ReActAgent(
        tools=ToolRegistry().register(_disk_tool()),
        provider=provider,
        max_steps=5,
        detect_cycles=True,
    )
    result = agent.run("Check /data")
    assert result["status"] == "completed"
    assert result["steps"][0]["observations"][0]["isError"] is True
