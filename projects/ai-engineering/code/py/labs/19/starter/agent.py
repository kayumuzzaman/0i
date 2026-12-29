# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false

"""Lab 19 Starter: build the real graph, approval interrupt and resume.

TODO:
1. ``should_continue`` — route to "tools" when the last recorded assistant turn
   carries tool calls, otherwise to END.
2. ``build_lab_agent`` — compile a real LangGraph graph with an ``agent`` node
   calling the provider, a ``tools`` node calling ``interrupt()`` for sensitive
   tools, and a conditional edge back to ``agent``.
3. ``resume_with_approval`` — deliver the decision with a real ``Command``.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Annotated, Any, TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.agents import (
    AgentMessage,
    MockAgentProvider,
    ToolCall,
    ToolDefinition,
    ToolRegistry,
)
from shared.graph import MemoryCheckpointer, append_messages, last_value


class LabGraphState(TypedDict, total=False):
    messages: Annotated[list[AgentMessage], append_messages]
    step: Annotated[int, last_value]
    lastNode: Annotated[str, last_value]
    status: Annotated[str, last_value]
    maxSteps: Annotated[int, last_value]
    pendingApproval: Annotated[ToolCall | None, last_value]
    approved: Annotated[bool | None, last_value]


class MemorySaver(MemoryCheckpointer):
    """LangGraph's real BaseCheckpointSaver, named for the lab's API."""


def create_lab_tools() -> tuple[ToolRegistry, set[str]]:
    registry = ToolRegistry()
    sensitive_tools = {"draft_ticket"}

    def search_fn(query: str = "", **_kwargs: Any) -> str:
        if "cache" in query:
            return "Kestrel gateway utilizes two-tier caching: in-memory L1 and Redis L2."
        return "General documentation match: Kestrel microservice platform."

    def ticket_fn(
        title: str = "", description: str = "", priority: str = "medium", **_kwargs: Any
    ) -> dict[str, Any]:
        return {
            "ticketId": "KES-TICKET-8821",
            "title": title,
            "status": "draft_created",
            "priority": priority,
        }

    search_tool: ToolDefinition = {
        "name": "search_docs",
        "description": "Search Kestrel engineering knowledge base.",
        "parameters": {
            "type": "object",
            "properties": {"query": {"type": "string"}},
            "required": ["query"],
        },
        "execute": search_fn,
    }
    ticket_tool: ToolDefinition = {
        "name": "draft_ticket",
        "description": "Create a draft support ticket (requires approval).",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "description": {"type": "string"},
                "priority": {"type": "string", "enum": ["low", "medium", "high", "urgent"]},
            },
            "required": ["title", "description"],
        },
        "execute": ticket_fn,
    }
    registry.register(search_tool)
    registry.register(ticket_tool)
    return registry, sensitive_tools


SCRIPTED_RESPONSES: dict[str, list[AgentMessage]] = {
    "readOnly": [
        {
            "role": "assistant",
            "content": "Let me check the Kestrel documentation for cache configuration.",
            "toolCalls": [
                {
                    "id": "call-1",
                    "name": "search_docs",
                    "arguments": {"query": "cache configuration"},
                }
            ],
        },
        {
            "role": "assistant",
            "content": "According to the docs, Kestrel uses a two-tier caching system with in-memory L1 and Redis L2.",
        },
    ],
    "sensitiveApproval": [
        {
            "role": "assistant",
            "content": "I will draft a high-priority incident ticket for this outage.",
            "toolCalls": [
                {
                    "id": "call-ticket-1",
                    "name": "draft_ticket",
                    "arguments": {
                        "title": "Outage in Gateway Service",
                        "description": "Gateway response error rate exceeded 5% over 10 minutes.",
                        "priority": "high",
                    },
                }
            ],
        },
        {
            "role": "assistant",
            "content": "Ticket KES-TICKET-8821 has been drafted for supervisor sign-off.",
        },
    ],
}


def should_continue(state: LabGraphState) -> str:
    raise NotImplementedError("TODO: implement should_continue in the starter")


def build_lab_agent(
    provider: MockAgentProvider,
    checkpointer: MemorySaver,
    tools: ToolRegistry | None = None,
    sensitive_tools: set[str] | None = None,
):
    raise NotImplementedError("TODO: implement build_lab_agent in the starter")


def resume_with_approval(graph: Any, thread_id: str, approved: bool) -> LabGraphState:
    raise NotImplementedError("TODO: implement resume_with_approval in the starter")
