# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportUnknownLambdaType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false, reportIndexIssue=false, reportArgumentType=false, reportReturnType=false
"""Chapter 18: ReAct Agent Loop Example (Python track)

The model is a recorded Responses fixture injected at a typed SDK seam: its
reasoning becomes the Thought, its function_call items become Actions, tool
results become Observations, and the final recorded message is the answer.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

# code/py goes on the path so `shared.agents` imports by name when the
# example is run directly instead of through pytest.
EXAMPLE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(EXAMPLE_DIR.parent.parent))
sys.path.insert(0, str(EXAMPLE_DIR))

from recorded import (
    RecordedResponsesProvider,
    ResponsesSeam,
    merge_turn_messages,
    react_script,
    reasoning_text,
)

from shared.agents import (
    AgentMessage,
    ToolDefinition,
    ToolRegistry,
    from_responses_items,
    to_responses_items,
    to_responses_tools,
)


def stable_json(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"))


tools = ToolRegistry()


def disk_handler(partition: str) -> dict[str, Any]:
    if partition == "/data":
        return {
            "partition": "/data",
            "totalGb": 500,
            "usedGb": 380,
            "availableGb": 120,
            "percentUsed": 76,
        }
    return {"error": f"Partition {partition} not found"}


disk_tool: ToolDefinition = {
    "name": "get_disk_usage",
    "description": "Get disk capacity and usage for a given partition",
    "parameters": {
        "type": "object",
        "properties": {"partition": {"type": "string"}},
        "required": ["partition"],
    },
    "execute": disk_handler,
}


def top_dir_handler(partition: str, limit: int) -> dict[str, Any]:
    return {
        "directories": [
            {"path": "/data/logs", "sizeGb": 180},
            {"path": "/data/backups", "sizeGb": 120},
            {"path": "/data/db", "sizeGb": 80},
        ]
    }


top_dir_tool: ToolDefinition = {
    "name": "get_top_directories",
    "description": "Get largest directories within a partition",
    "parameters": {
        "type": "object",
        "properties": {
            "partition": {"type": "string"},
            "limit": {"type": "number"},
        },
        "required": ["partition", "limit"],
    },
    "execute": top_dir_handler,
}

tools.register(disk_tool)
tools.register(top_dir_tool)


def run_example(provider: ResponsesSeam | None = None) -> list[str]:
    provider = provider or RecordedResponsesProvider(react_script)
    task = "Inspect system status and check disk usage on /data."
    lines = [f"Task: {task}", ""]
    messages: list[AgentMessage] = [
        {"role": "system", "content": "You are a ReAct systems administrator agent."},
        {"role": "user", "content": task},
    ]
    responses_tools = to_responses_tools(tools.list())
    step = 0

    while step < 5:
        step += 1
        lines.append(f"--- Step {step} ---")
        recorded = provider.responses.create(
            {
                "model": "recorded-fixture",
                "input": to_responses_items(messages),
                "tools": responses_tools,
            }
        )
        messages_from_provider = from_responses_items(recorded.output)
        response = merge_turn_messages(messages_from_provider)
        if (
            not response.get("content")
            and not response.get("toolCalls")
            and not response.get("reasoningItems")
        ):
            break

        thought = reasoning_text(response.get("reasoningItems", [])) or response.get(
            "content", ""
        )
        if thought:
            lines.append(f"Thought: {thought}")

        calls = response.get("toolCalls", [])
        if not calls:
            lines.append(f"Final Answer: {response.get('content', '')}")
            break

        messages.append(response)
        for call in calls:
            raw = call.get("arguments", {})
            args = json.loads(raw) if isinstance(raw, str) else raw
            lines.append(f"Action: {call['name']}({stable_json(args)})")
            obs = tools.execute(call)
            obs_str = stable_json(obs.get("result"))
            lines.append(f"Observation: {obs_str}")
            messages.append(
                {"role": "tool", "content": obs_str, "toolResult": obs}
            )
        lines.append("")

    return lines


if __name__ == "__main__":
    for line in run_example():
        print(line)
