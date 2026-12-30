"""Unit tests for shared agent and tool execution layer (Python track)."""

import json
import threading
from pathlib import Path
from typing import Any

from shared.agents import (
    MockAgentProvider,
    ToolCall,
    ToolDefinition,
    ToolRegistry,
    from_responses_items,
    to_anthropic_tools,
    to_openai_tools,
    to_responses_function_call,
    to_responses_function_call_output,
    to_responses_items,
    to_responses_tools,
    validate_arguments,
)


def test_validate_arguments_success():
    schema = {
        "type": "object",
        "properties": {
            "query": {"type": "string"},
            "limit": {"type": "integer"},
            "enabled": {"type": "boolean"},
            "category": {"type": "string", "enum": ["incident", "ticket"]},
        },
        "required": ["query"],
    }

    res = validate_arguments(
        schema,
        {
            "query": "auth timeout",
            "limit": 10,
            "enabled": True,
            "category": "incident",
        },
    )
    assert res["valid"] is True
    assert len(res["errors"]) == 0


def test_validate_arguments_missing_required():
    schema = {
        "type": "object",
        "required": ["query"],
    }
    res = validate_arguments(schema, {"limit": 5})
    assert res["valid"] is False
    assert any("Missing required parameter: \"query\"" in err for err in res["errors"])


def test_validate_arguments_type_mismatch():
    schema = {
        "type": "object",
        "properties": {
            "query": {"type": "string"},
            "limit": {"type": "integer"},
        },
    }
    res = validate_arguments(schema, {"query": 123, "limit": "five"})
    assert res["valid"] is False
    assert len(res["errors"]) == 2


def test_validate_arguments_enum_mismatch():
    schema = {
        "type": "object",
        "properties": {
            "category": {"type": "string", "enum": ["incident", "ticket"]},
        },
    }
    res = validate_arguments(schema, {"category": "billing"})
    assert res["valid"] is False
    assert "not in allowed enum" in res["errors"][0]


def test_tool_registry_execute():
    registry = ToolRegistry()

    def add(a: int, b: int) -> int:
        return a + b

    tool: ToolDefinition = {
        "name": "add",
        "description": "Adds two numbers",
        "parameters": {
            "type": "object",
            "properties": {"a": {"type": "number"}, "b": {"type": "number"}},
            "required": ["a", "b"],
        },
        "execute": add,
    }
    registry.register(tool)
    assert registry.has("add") is True

    call: ToolCall = {
        "id": "c1",
        "name": "add",
        "arguments": '{"a": 10, "b": 25}',
    }
    res = registry.execute(call)
    assert res.get("isError") is False
    assert res.get("result") == 35


def test_tool_registry_traps_runtime_error():
    registry = ToolRegistry()

    def fail(**_kwargs: object) -> None:
        raise ValueError("Database connection failed")

    tool: ToolDefinition = {
        "name": "failing_tool",
        "description": "Throws error",
        "parameters": {"type": "object"},
        "execute": fail,
    }
    registry.register(tool)

    call: ToolCall = {
        "id": "c2",
        "name": "failing_tool",
        "arguments": {},
    }
    res = registry.execute(call)
    assert res.get("isError") is True
    assert "Database connection failed" in (res.get("error") or "")


def test_tool_registry_unknown_tool():
    registry = ToolRegistry()
    call: ToolCall = {
        "id": "c_unk",
        "name": "missing",
        "arguments": {},
    }
    res = registry.execute(call)
    assert res.get("isError") is True
    assert 'Tool "missing" not found' in (res.get("error") or "")


def test_execute_parallel_runs_the_calls_at_the_same_time() -> None:
    # Each call waits for the other one. Run one after another, both would fail.
    both_started = threading.Barrier(2, timeout=5)

    def meet(name: str) -> str:
        both_started.wait()
        return name

    registry = ToolRegistry()
    registry.register(
        {
            "name": "meet",
            "description": "Wait until the other call has started",
            "parameters": {
                "type": "object",
                "properties": {"name": {"type": "string"}},
                "required": ["name"],
            },
            "execute": meet,
        }
    )
    results = registry.execute_parallel(
        [
            {"id": "c1", "name": "meet", "arguments": {"name": "first"}},
            {"id": "c2", "name": "meet", "arguments": {"name": "second"}},
        ]
    )
    assert [r.get("result") for r in results] == ["first", "second"]


def test_tool_registry_parallel():
    registry = ToolRegistry()

    def echo(text: str) -> str:
        return text.upper()

    tool: ToolDefinition = {
        "name": "echo",
        "description": "Echoes text",
        "parameters": {
            "type": "object",
            "properties": {"text": {"type": "string"}},
        },
        "execute": echo,
    }
    registry.register(tool)

    calls: list[ToolCall] = [
        {"id": "c1", "name": "echo", "arguments": {"text": "hello"}},
        {"id": "c2", "name": "echo", "arguments": {"text": "world"}},
    ]
    results = registry.execute_parallel(calls)
    assert len(results) == 2
    assert results[0].get("result") == "HELLO"
    assert results[1].get("result") == "WORLD"


def test_tool_registry_async():
    import asyncio
    registry = ToolRegistry()

    async def async_fetch(url: str) -> str:
        return f"content from {url}"

    tool: ToolDefinition = {
        "name": "fetch",
        "description": "Fetches url",
        "parameters": {
            "type": "object",
            "properties": {"url": {"type": "string"}},
        },
        "execute": async_fetch,
    }
    registry.register(tool)

    call: ToolCall = {
        "id": "c_async",
        "name": "fetch",
        "arguments": {"url": "https://example.com"},
    }
    res = asyncio.run(registry.execute_async(call))
    assert res.get("isError") is False
    assert res.get("result") == "content from https://example.com"


def test_format_converters():
    def dummy_exec(**_kwargs: object) -> dict[str, Any]:
        return {}

    tool: ToolDefinition = {
        "name": "lookup",
        "description": "Lookup record",
        "parameters": {"type": "object", "properties": {"id": {"type": "string"}}},
        "execute": dummy_exec,
    }
    openai_tools = to_openai_tools([tool])
    assert openai_tools[0]["type"] == "function"
    assert openai_tools[0]["function"]["name"] == "lookup"

    anthropic_tools = to_anthropic_tools([tool])
    assert anthropic_tools[0]["name"] == "lookup"
    assert "input_schema" in anthropic_tools[0]


def test_responses_tools_are_flat_with_an_explicit_strict_flag():
    def dummy_exec(**_kwargs: object) -> dict[str, Any]:
        return {}

    tool: ToolDefinition = {
        "name": "lookup",
        "description": "Lookup a record",
        "parameters": {"type": "object", "properties": {"id": {"type": "string"}}, "required": ["id"]},
        "execute": dummy_exec,
    }
    assert to_responses_tools([tool]) == [
        {
            "type": "function",
            "name": "lookup",
            "description": "Lookup a record",
            "parameters": tool["parameters"],
            "strict": False,
        }
    ]
    assert to_responses_tools([tool], strict=True)[0]["strict"] is True
    # The Chat Completions converter must keep its nested shape.
    assert to_openai_tools([tool])[0]["function"]["name"] == "lookup"


def test_responses_function_call_and_result_items():
    assert to_responses_function_call(
        {"id": "call_1", "name": "lookup", "arguments": '{"id":"KES-1"}'}
    ) == {
        "type": "function_call",
        "call_id": "call_1",
        "name": "lookup",
        "arguments": '{"id":"KES-1"}',
    }
    assert json.loads(
        to_responses_function_call(
            {"id": "call_2", "name": "lookup", "arguments": {"id": "KES-1"}}
        )["arguments"]
    ) == {"id": "KES-1"}

    assert to_responses_function_call_output(
        {"callId": "call_1", "result": "found", "isError": False}
    ) == {"type": "function_call_output", "call_id": "call_1", "output": "found"}
    assert to_responses_function_call_output(
        {"callId": "call_2", "error": "Tool failed", "isError": True}
    )["output"] == "Tool failed"


def test_responses_reasoning_items_survive_a_round_trip():
    reasoning = {
        "type": "reasoning",
        "id": "rs_1",
        "summary": [{"type": "summary_text", "text": "Checking access."}],
    }
    items = [
        {"type": "message", "role": "user", "content": "Find the incident."},
        reasoning,
        {
            "type": "function_call",
            "call_id": "call_1",
            "name": "lookup",
            "arguments": '{"id":"KES-1"}',
        },
        {"type": "function_call_output", "call_id": "call_1", "output": "found"},
        {"type": "message", "role": "assistant", "content": "Done."},
    ]

    messages = from_responses_items(items)
    assert messages[1].get("reasoningItems") == [reasoning]
    assert messages[1].get("toolCalls") == [
        {"id": "call_1", "name": "lookup", "arguments": '{"id":"KES-1"}'}
    ]
    assert (messages[2].get("toolResult") or {}).get("callId") == "call_1"
    assert to_responses_items(messages) == items


def test_matches_the_shared_cross_language_wire_shape_fixture():
    # The TypeScript suite reads the same file and asserts the same values, so
    # the two tracks cannot drift to different tool or item shapes.
    fixture = json.loads(
        (
            Path(__file__).resolve().parents[2]
            / "ts"
            / "shared"
            / "agents"
            / "responses-parity.json"
        ).read_text(encoding="utf-8")
    )
    def dummy_exec(**_kwargs: object) -> dict[str, Any]:
        return {}

    tool: ToolDefinition = {
        "name": fixture["tool"]["name"],
        "description": fixture["tool"]["description"],
        "parameters": fixture["tool"]["parameters"],
        "execute": dummy_exec,
    }
    assert to_responses_tools([tool]) == [fixture["responsesTool"]]
    assert to_responses_function_call(fixture["toolCall"]) == fixture[
        "functionCallItem"
    ]
    assert to_responses_function_call_output(fixture["toolResult"]) == fixture[
        "functionCallOutputItem"
    ]
    assert to_responses_items(from_responses_items(fixture["historyItems"])) == fixture[
        "historyItems"
    ]


def test_mock_agent_provider():
    provider = MockAgentProvider(
        [
            {
                "role": "assistant",
                "content": "Calling tool",
                "toolCalls": [
                    {"id": "c1", "name": "search", "arguments": {"q": "issue"}}
                ],
            },
            {
                "role": "assistant",
                "content": "Issue resolved",
            },
        ]
    )

    s1 = provider.generate_next([])
    assert len(s1.get("toolCalls", [])) == 1

    s2 = provider.generate_next([])
    assert s2.get("content") == "Issue resolved"

    s3 = provider.generate_next([])
    assert "End of scripted responses" in (s3.get("content") or "")


def test_the_text_parts_of_a_responses_message_are_joined() -> None:
    from shared.agents import from_responses_items

    parts = [{"type": "output_text", "text": "It is "}, {"type": "output_text", "text": "fixed."}]
    items: list[Any] = [
        {"type": "message", "role": "user", "content": [{"type": "input_text", "text": "Well?"}]},
        {"type": "message", "role": "assistant", "content": parts},
    ]
    assert [m.get("content") for m in from_responses_items(items)] == ["Well?", "It is fixed."]


def test_arguments_that_are_json_but_not_an_object_give_an_error_result() -> None:
    registry = ToolRegistry()
    registry.register(
        {"name": "ping", "description": "Answers", "parameters": {"type": "object"}, "execute": lambda: "pong"}
    )
    results = [registry.execute({"id": "c", "name": "ping", "arguments": args}) for args in ("null", "5", "[]", '"x"', "{}")]
    assert [r.get("isError") for r in results] == [True, True, True, True, False]
