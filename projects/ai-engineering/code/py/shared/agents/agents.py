"""Shared Agent & Tool Layer (Python track).

Provides core contracts, safe tool execution harness, parameter validation,
error trapping, parallel execution, and deterministic offline mock provider.
"""

from __future__ import annotations

import asyncio
import inspect
import json
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Literal, TypedDict, cast

Role = Literal["system", "user", "assistant", "tool"]
AgentStatus = Literal[
    "running",
    "completed",
    "budget_exceeded",
    "paused_for_approval",
    "error",
]


class ToolCall(TypedDict):
    id: str
    name: str
    arguments: dict[str, Any] | str


class ToolResult(TypedDict, total=False):
    callId: str
    name: str
    result: Any
    error: str | None
    isError: bool


#: An item on the Responses API's ``input``/``output`` array. Types this module
#: translates are ``message``, ``function_call`` and ``function_call_output``;
#: ``reasoning`` and any unknown types stay opaque and are passed back unchanged.
ResponsesItem = dict[str, Any]


class AgentMessage(TypedDict, total=False):
    role: Role
    content: str
    toolCalls: list[ToolCall]
    toolResult: ToolResult
    thinking: str
    #: Opaque provider items (reasoning in particular) to send back unchanged.
    reasoningItems: list[ResponsesItem]


class AgentState(TypedDict, total=False):
    messages: list[AgentMessage]
    step: int
    maxSteps: int
    status: AgentStatus
    pendingApproval: ToolCall | None
    totalCost: float


class ToolDefinition(TypedDict):
    name: str
    description: str
    parameters: dict[str, Any]
    execute: Callable[..., Any]


class ValidationResult(TypedDict):
    valid: bool
    errors: list[str]


def validate_arguments(
    schema: dict[str, Any], args: dict[str, Any]
) -> ValidationResult:
    """Validates arguments against a simplified JSON Schema definition."""
    errors: list[str] = []

    required_val: object = schema.get("required")
    if isinstance(required_val, list):
        required_list = cast(list[object], required_val)
        for item in required_list:
            if isinstance(item, str) and (item not in args or args[item] is None):
                errors.append(f'Missing required parameter: "{item}"')

    properties_val: object = schema.get("properties")
    if isinstance(properties_val, dict):
        properties_dict = cast(dict[str, object], properties_val)
        for prop_key, prop_val in properties_dict.items():
            if prop_key not in args or args[prop_key] is None:
                continue
            val: object = args[prop_key]
            val_type_name = type(val).__name__
            if not isinstance(prop_val, dict):
                continue
            prop_dict = cast(dict[str, object], prop_val)
            expected_type: object = prop_dict.get("type")

            if expected_type == "string" and not isinstance(val, str):
                errors.append(
                    f'Parameter "{prop_key}" must be a string, got {val_type_name}'
                )
            elif expected_type == "number" and not isinstance(val, (int, float)):
                errors.append(
                    f'Parameter "{prop_key}" must be a number, got {val_type_name}'
                )
            elif expected_type == "integer" and (
                not isinstance(val, int) or isinstance(val, bool)
            ):
                errors.append(
                    f'Parameter "{prop_key}" must be an integer, got {val_type_name}'
                )
            elif expected_type == "boolean" and not isinstance(val, bool):
                errors.append(
                    f'Parameter "{prop_key}" must be a boolean, got {val_type_name}'
                )
            elif expected_type == "array" and not isinstance(val, list):
                errors.append(
                    f'Parameter "{prop_key}" must be an array, got {val_type_name}'
                )
            elif expected_type == "object" and not isinstance(val, dict):
                errors.append(
                    f'Parameter "{prop_key}" must be an object, got {val_type_name}'
                )

            enum_vals: object = prop_dict.get("enum")
            if isinstance(enum_vals, list):
                enum_list = cast(list[object], enum_vals)
                if val not in enum_list:
                    allowed_str = ", ".join(str(e) for e in enum_list)
                    errors.append(
                        f'Parameter "{prop_key}" value "{val}" not in allowed enum: [{allowed_str}]'
                    )

    return {"valid": len(errors) == 0, "errors": errors}


class ToolRegistry:
    """Manages tool registrations and safe invocation with argument validation and error trapping."""

    def __init__(self) -> None:
        self._tools: dict[str, ToolDefinition] = {}

    def register(self, tool: ToolDefinition) -> ToolRegistry:
        self._tools[tool["name"]] = tool
        return self

    def get(self, name: str) -> ToolDefinition | None:
        return self._tools.get(name)

    def has(self, name: str) -> bool:
        return name in self._tools

    def list(self) -> list[ToolDefinition]:
        return list(self._tools.values())

    def _prepare_call(
        self, call: ToolCall
    ) -> tuple[ToolDefinition | None, dict[str, Any] | None, ToolResult | None]:
        tool = self._tools.get(call["name"])
        if not tool:
            return (
                None,
                None,
                {
                    "callId": call["id"],
                    "name": call["name"],
                    "error": f'Tool "{call["name"]}" not found. Registered tools: [{", ".join(self._tools.keys())}]',
                    "isError": True,
                },
            )

        raw_args = call.get("arguments", {})
        parsed_args: dict[str, Any] = {}
        if isinstance(raw_args, str):
            try:
                decoded: object = json.loads(raw_args)
                # null, a number or a list is valid JSON too, but it holds no named arguments.
                if not isinstance(decoded, dict):
                    return (
                        None,
                        None,
                        {
                            "callId": call["id"],
                            "name": call["name"],
                            "error": "Tool arguments must be a JSON object",
                            "isError": True,
                        },
                    )
                decoded_dict = cast(dict[str, object], decoded)
                parsed_args = {str(k): v for k, v in decoded_dict.items()}
            except Exception as err:  # noqa: BLE001
                return (
                    None,
                    None,
                    {
                        "callId": call["id"],
                        "name": call["name"],
                        "error": f"Failed to parse tool arguments as JSON: {err}",
                        "isError": True,
                    },
                )
        else:
            parsed_args = dict(raw_args)

        validation = validate_arguments(
            tool.get("parameters", {}), parsed_args
        )
        if not validation["valid"]:
            return (
                None,
                None,
                {
                    "callId": call["id"],
                    "name": call["name"],
                    "error": f'Validation error for tool "{call["name"]}": {"; ".join(validation["errors"])}',
                    "isError": True,
                },
            )

        return tool, parsed_args, None

    def execute(self, call: ToolCall) -> ToolResult:
        """Safely execute a tool call synchronously. If the handler is async, runs it in an event loop."""
        tool, parsed_args, err_result = self._prepare_call(call)
        if err_result is not None or tool is None or parsed_args is None:
            return err_result or {
                "callId": call["id"],
                "name": call["name"],
                "error": "Unknown error",
                "isError": True,
            }

        try:
            handler = tool["execute"]
            if inspect.iscoroutinefunction(handler):
                res: Any = asyncio.run(handler(**parsed_args))
            else:
                res: Any = handler(**parsed_args)
            return {
                "callId": call["id"],
                "name": call["name"],
                "result": res,
                "isError": False,
            }
        except Exception as err:  # noqa: BLE001
            return {
                "callId": call["id"],
                "name": call["name"],
                "error": f'Error executing tool "{call["name"]}": {err}',
                "isError": True,
            }

    async def execute_async(self, call: ToolCall) -> ToolResult:
        """Safely execute a tool call asynchronously."""
        tool, parsed_args, err_result = self._prepare_call(call)
        if err_result is not None or tool is None or parsed_args is None:
            return err_result or {
                "callId": call["id"],
                "name": call["name"],
                "error": "Unknown error",
                "isError": True,
            }

        try:
            handler = tool["execute"]
            if inspect.iscoroutinefunction(handler):
                res: Any = await handler(**parsed_args)
            else:
                res: Any = handler(**parsed_args)
            return {
                "callId": call["id"],
                "name": call["name"],
                "result": res,
                "isError": False,
            }
        except Exception as err:  # noqa: BLE001
            return {
                "callId": call["id"],
                "name": call["name"],
                "error": f'Error executing tool "{call["name"]}": {err}',
                "isError": True,
            }

    def execute_parallel(self, calls: list[ToolCall]) -> list[ToolResult]:
        """Safely execute multiple tool calls in parallel, one thread for each call.

        The results come back in the order of the calls. ``execute`` never raises,
        so one failure cannot lose the other results.
        """
        if len(calls) < 2:
            return [self.execute(call) for call in calls]
        with ThreadPoolExecutor(max_workers=len(calls)) as pool:
            return list(pool.map(self.execute, calls))

    async def execute_parallel_async(
        self, calls: list[ToolCall]
    ) -> list[ToolResult]:
        """Safely execute multiple tool calls asynchronously in parallel."""
        tasks = [self.execute_async(call) for call in calls]
        return await asyncio.gather(*tasks)


def to_openai_tools(tools: list[ToolDefinition]) -> list[dict[str, Any]]:
    """Converts tool definitions to OpenAI functions format."""
    return [
        {
            "type": "function",
            "function": {
                "name": tool["name"],
                "description": tool["description"],
                "parameters": tool["parameters"],
            },
        }
        for tool in tools
    ]


def to_anthropic_tools(tools: list[ToolDefinition]) -> list[dict[str, Any]]:
    """Converts tool definitions to Anthropic Claude tools format."""
    return [
        {
            "name": tool["name"],
            "description": tool["description"],
            "input_schema": tool["parameters"],
        }
        for tool in tools
    ]


# -------------------------------------------------------------------------
# OpenAI Responses API converters.
#
# ``to_openai_tools`` above emits the *Chat Completions* shape: ``type:
# "function"`` with a nested ``function`` object. The Responses API uses a
# **flat** tool (``type``, ``name``, ``description``, ``parameters``,
# ``strict``), returns ``function_call`` items and takes results back as
# ``function_call_output`` items. The two are not interchangeable, so each
# conversion has its own function. Nothing here calls the network; these are
# pure wire-shape mappers.
# -------------------------------------------------------------------------


def to_responses_tools(
    tools: list[ToolDefinition], strict: bool = False
) -> list[ResponsesItem]:
    """Convert the shared tools to the flat Responses tool shape.

    ``strict=True`` needs a schema with ``additionalProperties: false`` and
    every property marked required; the caller owns that schema. The default
    is false so an existing tool definition is never silently rejected.
    """
    return [
        {
            "type": "function",
            "name": tool["name"],
            "description": tool["description"],
            "parameters": tool["parameters"],
            "strict": strict,
        }
        for tool in tools
    ]


def to_responses_function_call(call: ToolCall) -> ResponsesItem:
    """A model's tool call as a Responses ``function_call`` output item."""
    arguments = call["arguments"]
    return {
        "type": "function_call",
        "call_id": call["id"],
        "name": call["name"],
        "arguments": arguments if isinstance(arguments, str) else json.dumps(arguments),
    }


def to_responses_function_call_output(result: ToolResult) -> ResponsesItem:
    """A tool result as a Responses ``function_call_output`` input item.

    The ``output`` is a string, as the API expects. A string result is passed
    through; anything else is JSON-encoded. An error result becomes its error
    text so the model can see why the call failed.
    """
    error = result.get("error")
    value = result.get("result")
    if error is not None:
        output = error
    elif isinstance(value, str):
        output = value
    elif value is None:
        output = ""
    else:
        output = json.dumps(value)
    return {
        "type": "function_call_output",
        "call_id": result.get("callId", ""),
        "output": output,
    }


def to_responses_items(messages: list[AgentMessage]) -> list[ResponsesItem]:
    """Convert provider-neutral messages to Responses input items.

    Each message's ``reasoningItems`` are emitted **before** its text and tool
    calls, which is the order the API returns them in. That is how a reasoning
    item produced alongside a tool call survives the trip back to the model.
    """
    items: list[ResponsesItem] = []
    for message in messages:
        items.extend(message.get("reasoningItems", []))
        has_call = bool(message.get("toolCalls")) or "toolResult" in message
        has_reasoning = bool(message.get("reasoningItems"))
        if (
            message.get("role") != "tool"
            and "content" in message
            and (message["content"] or not (has_call or has_reasoning))
        ):
            items.append(
                {
                    "type": "message",
                    "role": message.get("role"),
                    "content": message.get("content", ""),
                }
            )
        for call in message.get("toolCalls", []):
            items.append(to_responses_function_call(call))
        if "toolResult" in message:
            items.append(to_responses_function_call_output(message["toolResult"]))
    return items


def _message_text(content: object) -> str:
    """A message's text. The API returns it in parts; an input message may be a plain string."""
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return ""
    texts = [
        cast(dict[str, object], part).get("text")
        for part in cast(list[object], content)
        if isinstance(part, dict)
    ]
    return "".join(text for text in texts if isinstance(text, str))


def from_responses_items(items: list[ResponsesItem]) -> list[AgentMessage]:
    """Convert Responses output items back to provider-neutral messages.

    Reasoning items (and any other item type the converter does not translate)
    are kept verbatim on the assistant message's ``reasoningItems``, so a
    subsequent :func:`to_responses_items` round trip preserves them.
    """
    messages: list[AgentMessage] = []
    reasoning: list[ResponsesItem] = []
    calls: list[ToolCall] = []
    content = ""

    def flush() -> None:
        nonlocal reasoning, calls, content
        if not reasoning and not calls and not content:
            return
        assistant: AgentMessage = {"role": "assistant", "content": content}
        if calls:
            assistant["toolCalls"] = calls
        if reasoning:
            assistant["reasoningItems"] = reasoning
        messages.append(assistant)
        reasoning = []
        calls = []
        content = ""

    for item in items:
        kind = item.get("type")
        if kind == "function_call_output":
            flush()
            messages.append(
                {
                    "role": "tool",
                    "content": "",
                    "toolResult": {
                        "callId": item.get("call_id", ""),
                        "result": item.get("output", ""),
                        "isError": False,
                    },
                }
            )
            continue
        if kind == "function_call":
            call_id = item.get("call_id")
            name = item.get("name")
            if isinstance(call_id, str) and isinstance(name, str):
                arguments = item.get("arguments")
                calls.append(
                    {
                        "id": call_id,
                        "name": name,
                        "arguments": arguments
                        if isinstance(arguments, str)
                        else "{}",
                    }
                )
        elif kind == "message":
            flush()
            role = item.get("role")
            body = _message_text(item.get("content"))
            if role == "assistant":
                content = body
            else:
                messages.append(
                    {
                        "role": "system" if role == "system" else "user",
                        "content": body,
                    }
                )
        else:
            # ``reasoning`` and any unknown item type stay opaque.
            reasoning.append(item)
    flush()
    return messages


class MockAgentProvider:
    """Deterministic MockProvider for testing multi-turn agent loops offline."""

    def __init__(self, responses: list[AgentMessage]) -> None:
        self._responses = list(responses)
        self._turn_index = 0

    def generate_next(self, _history: list[AgentMessage]) -> AgentMessage:
        if self._turn_index >= len(self._responses):
            return {
                "role": "assistant",
                "content": f"End of scripted responses after {self._turn_index} turns.",
            }
        resp = self._responses[self._turn_index]
        self._turn_index += 1
        return resp

    def reset(self) -> None:
        self._turn_index = 0
