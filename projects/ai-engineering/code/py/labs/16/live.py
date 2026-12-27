# pyright: reportTypedDictNotRequiredAccess=false
"""Lab 16, one agent turn over the real tools: offline, or against a local model.

    uv run python labs/16/live.py               # your starter, offline
    uv run python labs/16/live.py --solution    # the reference code, offline
    LIVE=1 uv run python labs/16/live.py --solution   # a local model picks the calls

Offline, the turn replays a recorded two-step script: one ``search_issues``
call, then the answer. With ``LIVE=1`` the same loop (``run_agent_turn``) gets
its next message from a local model through ``shared.live``: the model sees
the two tools, chooses the calls itself, and the registry validates and runs
them. A model that names a tool that does not exist, or passes arguments the
schema refuses, shows up here as an error result, which is the thing to debug.
"""

from __future__ import annotations

import importlib
import json
import sys
from pathlib import Path
from typing import Any

args = sys.argv[1:]
use_solution = "--solution" in args
if [a for a in args if a != "--solution"]:
    raise SystemExit("usage: live.py [--solution]")

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / ("solution" if use_solution else "starter")))
sys.path.insert(1, str(HERE.parents[1]))

from shared.agents import AgentMessage, MockAgentProvider, ToolRegistry
from shared.live import agent_provider_from_env, is_live, live_config

tools: Any = importlib.import_module("tools")

QUESTION = "Are there any bugs with workspaces?"
SYSTEM = (
    "You answer questions about Kestrel issues. Use the tools to look things up, "
    "then answer in one or two sentences."
)

#: The recorded script the offline run replays (EXAMPLE data, written by hand).
RECORDED: list[AgentMessage] = [
    {
        "role": "assistant",
        "content": "Let me search for workspace issues.",
        "toolCalls": [
            {"id": "call-1", "name": "search_issues", "arguments": {"query": "workspace", "limit": 1}}
        ],
    },
    {"role": "assistant", "content": "Found issue KES-ISSUE-001 regarding workspace status filter."},
]

registry = ToolRegistry().register(tools.create_search_issues_tool()).register(tools.create_sql_tool())
provider = agent_provider_from_env(MockAgentProvider(RECORDED), registry.list(), SYSTEM)

print(f"live: {live_config()['model']} at {live_config()['baseUrl']}" if is_live() else "offline: recorded script")
state = tools.run_agent_turn(
    registry=registry,
    provider=provider,
    messages=[{"role": "user", "content": QUESTION}],
    max_steps=5,
)
print(f"status: {state['status']} after {state['step']} step(s)")
messages: list[AgentMessage] = state["messages"]
for message in messages:
    calls = message.get("toolCalls") or []
    if calls:
        for call in calls:
            arguments = call["arguments"]
            shown = arguments if isinstance(arguments, str) else json.dumps(arguments)
            print(f"{message['role']}: call {call['name']} {shown}")
    elif message["role"] == "tool":
        print(f"tool: {message['content'][:160]}")
    else:
        print(f"{message['role']}: {message['content']}")
