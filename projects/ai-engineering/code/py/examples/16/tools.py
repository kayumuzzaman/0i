# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportUnknownLambdaType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false, reportIndexIssue=false, reportArgumentType=false, reportReturnType=false
"""Chapter 16: Tools and Function Calling example (Python track).

The provider is a recorded Responses API fixture injected at a typed seam.
The seam uses the installed OpenAI SDK's ``ResponseCreateParams`` / ``Response``
types; the wire items are converted with the shared Responses converters. No
network call, model, or key is involved.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import TYPE_CHECKING, Any, cast

# code/py goes on the path so `shared.agents` imports by name when the
# example is run directly instead of through pytest.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

if TYPE_CHECKING:  # types only: the example runs without the SDK installed
    from openai.types.responses import Response, ResponseCreateParams

from shared.agents import (
    AgentMessage,
    ResponsesItem,
    ToolDefinition,
    ToolRegistry,
    from_responses_items,
    to_responses_items,
    to_responses_tools,
)


class RecordedResponse:
    """Minimal recorded SDK response: only the output items the loop consumes."""

    def __init__(self, output: list[ResponsesItem]) -> None:
        self.output = output


class RecordedResponsesProvider:
    """Recorded provider injected at the SDK's ``responses.create`` seam."""

    def __init__(self, script: list[list[ResponsesItem]]) -> None:
        self._script = script
        self.calls: list[ResponseCreateParams] = []
        self.responses = self

    def create(self, params: ResponseCreateParams) -> Response:
        self.calls.append(params)
        turn = len(self.calls) - 1
        if turn >= len(self._script):
            raise RuntimeError("Recorded provider script exhausted")
        return cast("Response", RecordedResponse(list(self._script[turn])))


# region demo
def execute_lookup(issue_id: str = "", **_kwargs: Any) -> dict[str, Any]:
    return {
        "id": issue_id,
        "title": "Status filter hides open workspaces",
        "status": "in_progress",
        "priority": "P2",
    }


lookup_issue_tool: ToolDefinition = {
    "name": "lookup_issue",
    "description": "Find an issue by its identifier",
    "parameters": {
        "type": "object",
        "properties": {"issue_id": {"type": "string"}},
        "required": ["issue_id"],
    },
    "execute": execute_lookup,
}

# Recorded Responses items: a tool call with reasoning, then the final message.
recorded_script: list[list[ResponsesItem]] = [
    [
        {
            "type": "reasoning",
            "id": "rs_1",
            "summary": [{"type": "summary_text", "text": "Look up the issue."}],
        },
        {
            "type": "function_call",
            "call_id": "call_abc123",
            "name": "lookup_issue",
            "arguments": '{"issue_id":"KES-ISSUE-001"}',
        },
    ],
    [
        {
            "type": "message",
            "role": "assistant",
            "content": "Issue KES-ISSUE-001: Status filter hides open workspaces (P2).",
        },
    ],
]


def run_example(provider: RecordedResponsesProvider | None = None) -> list[str]:
    registry = ToolRegistry().register(lookup_issue_tool)
    provider = provider or RecordedResponsesProvider(recorded_script)
    lines: list[str] = []

    # 1. Wire-format conversion uses the Responses (flat) tool shape.
    responses_tools = to_responses_tools([lookup_issue_tool], strict=False)
    lines.append(f"Registered tool: {lookup_issue_tool['name']}")
    lines.append(f"Responses tool type: {responses_tools[0]['type']}")
    lines.append(
        f"Responses tool strict: {str(responses_tools[0]['strict']).lower()}"
    )

    # 2. Send the user turn through the typed provider seam.
    history: list[AgentMessage] = [
        {"role": "user", "content": "Find KES-ISSUE-001 for me."}
    ]
    first = provider.responses.create(
        cast(
            "ResponseCreateParams",
            {
                "model": "recorded-fixture",
                "input": to_responses_items(history),
                "tools": responses_tools,
            },
        )
    )
    first_messages = from_responses_items(first.output)
    calls = [c for m in first_messages for c in m.get("toolCalls", [])]
    if not calls:
        raise RuntimeError("Recorded provider did not request a tool call")
    call = calls[0]
    lines.append(f"Tool call ID: {call['id']}")

    # 3. Execute the recorded call through the safe tool harness.
    result = registry.execute(call)
    lines.append(f"Execution error: {str(result.get('isError', False)).lower()}")
    lines.append(f"Result title: {cast(dict[str, Any], result.get('result') or {}).get('title', '')}")

    # 4. Feed the result back as a function_call_output item and continue.
    history = [*history, *first_messages, {"role": "tool", "content": "", "toolResult": result}]
    feedback = to_responses_items(history)
    output_item = next((i for i in feedback if i.get("type") == "function_call_output"), None)
    lines.append(f"Feedback item: {output_item.get('type') if output_item else 'none'}")
    lines.append(f"Feedback call id: {output_item.get('call_id') if output_item else 'none'}")

    second = provider.responses.create(
        cast(
            "ResponseCreateParams",
            {
                "model": "recorded-fixture",
                "input": feedback,
                "tools": responses_tools,
            },
        )
    )
    final_messages = from_responses_items(second.output)
    lines.append(f"Final: {final_messages[-1].get('content', '') if final_messages else ''}")

    # The reasoning item from the first turn must survive the round trip.
    round_trip = to_responses_items(first_messages)
    lines.append(
        f"Reasoning preserved: {str(any(i.get('type') == 'reasoning' for i in round_trip)).lower()}"
    )
    return lines


# endregion demo

if __name__ == "__main__":
    for line in run_example():
        print(line)
