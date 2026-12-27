# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportUnknownLambdaType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false, reportIndexIssue=false, reportArgumentType=false, reportReturnType=false
"""Recorded Responses API fixture for the Chapter 18 ReAct example/lab (Python).

The seam is typed from the installed OpenAI SDK's ``ResponseCreateParams`` /
``Response`` types. Turns are recorded provider output (Responses wire items).
"""

from __future__ import annotations

import json
from typing import TYPE_CHECKING, Any, Protocol, TypedDict, cast

if TYPE_CHECKING:  # types only: the example runs without the SDK installed
    from openai.types.responses import Response, ResponseCreateParams

from shared.agents import AgentMessage, ResponsesItem


class RecordedTurn(TypedDict):
    output: list[ResponsesItem]
    inputTokens: int
    outputTokens: int


class ResponsesSeam(Protocol):
    responses: Any


class RecordedResponse:
    def __init__(self, turn: RecordedTurn) -> None:
        self.output = list(turn["output"])
        self.input_tokens = turn["inputTokens"]
        self.output_tokens = turn["outputTokens"]


class RecordedResponsesProvider:
    def __init__(self, script: list[RecordedTurn]) -> None:
        self._script = script
        self.calls: list[ResponseCreateParams] = []
        self.responses = self

    def create(self, params: ResponseCreateParams) -> Response:
        self.calls.append(params)
        turn = len(self.calls) - 1
        if turn >= len(self._script):
            raise RuntimeError("Recorded provider script exhausted")
        return cast("Response", RecordedResponse(self._script[turn]))


def merge_turn_messages(messages: list[AgentMessage]) -> AgentMessage:
    """Merge the neutral messages a recorded turn converts into one response."""
    merged: AgentMessage = {"role": "assistant", "content": ""}
    for message in messages:
        if message.get("content"):
            merged["content"] = message["content"]
        if message.get("toolCalls"):
            merged["toolCalls"] = [
                *merged.get("toolCalls", []),
                *message["toolCalls"],
            ]
        if message.get("reasoningItems"):
            merged["reasoningItems"] = [
                *merged.get("reasoningItems", []),
                *message["reasoningItems"],
            ]
    return merged


def reasoning_text(items: list[ResponsesItem]) -> str:
    """Read the reasoning summary a recording attached to an assistant message."""
    text: list[str] = []
    for item in items:
        if item.get("type") != "reasoning":
            continue
        summary = item.get("summary")
        if isinstance(summary, list):
            for part in summary:
                if (
                    isinstance(part, dict)
                    and part.get("type") == "summary_text"
                    and isinstance(part.get("text"), str)
                ):
                    text.append(part["text"])
    return " ".join(text)


def function_call(name: str, call_id: str, args: dict[str, Any]) -> ResponsesItem:
    return {
        "type": "function_call",
        "call_id": call_id,
        "name": name,
        "arguments": json.dumps(args),
    }


def reasoning(summary: str) -> ResponsesItem:
    return {
        "type": "reasoning",
        "id": f"rs_{len(summary)}",
        "summary": [{"type": "summary_text", "text": summary}],
    }


def assistant_message(content: str) -> ResponsesItem:
    return {"type": "message", "role": "assistant", "content": content}


react_script: list[RecordedTurn] = [
    {
        "output": [
            reasoning("I need to inspect the disk usage on the /data partition."),
            function_call("get_disk_usage", "call_1", {"partition": "/data"}),
        ],
        "inputTokens": 120,
        "outputTokens": 40,
    },
    {
        "output": [
            reasoning(
                "Disk usage on /data is 76% (120 GB free of 500 GB). Checking largest directories."
            ),
            function_call(
                "get_top_directories", "call_2", {"partition": "/data", "limit": 3}
            ),
        ],
        "inputTokens": 220,
        "outputTokens": 45,
    },
    {
        "output": [
            reasoning(
                "The largest consumers are /data/logs (180 GB) and /data/backups (120 GB)."
            ),
            assistant_message(
                "The /data partition has 120 GB available out of 500 GB "
                "(76% utilized, warning threshold reached). "
                "Top consumers: /data/logs (180 GB) and /data/backups (120 GB)."
            ),
        ],
        "inputTokens": 320,
        "outputTokens": 60,
    },
]
