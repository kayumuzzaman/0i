# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false

"""Lab 19: a REAL LangGraph agent with checkpoints and an approval interrupt.

The graph is compiled by the installed ``langgraph`` runtime through
``shared.graph``. Its approval gate calls the real ``interrupt()`` inside a node
and resumes with ``Command(resume=...)``; both are executed and persisted by
LangGraph, not by a boolean on a hand-rolled state object. The model turn is a
recorded fixture injected through ``shared.agents.MockAgentProvider``.

The checkpointer is LangGraph's real in-memory saver. A durable backend (for
example a Postgres saver) implements the same BaseCheckpointSaver interface; no
database or Docker is required for this lab.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Annotated, Any, TypedDict, cast

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.agents import (
    AgentMessage,
    MockAgentProvider,
    ToolCall,
    ToolDefinition,
    ToolRegistry,
    ToolResult,
)
from shared.graph import (
    END,
    MemoryCheckpointer,
    append_messages,
    create_graph,
    interrupt,
    last_value,
    resume_graph,
)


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
    messages = state.get("messages", [])
    last = messages[-1] if messages else cast(AgentMessage, {})
    return "tools" if last.get("toolCalls") else END


def build_lab_agent(
    provider: MockAgentProvider,
    checkpointer: MemorySaver,
    tools: ToolRegistry | None = None,
    sensitive_tools: set[str] | None = None,
):
    if tools is None or sensitive_tools is None:
        tools, sensitive_tools = create_lab_tools()

    def agent(state: LabGraphState) -> dict[str, Any]:
        response = provider.generate_next(state.get("messages", []))
        return {
            "messages": [response],
            "lastNode": "agent",
            "step": state.get("step", 0) + 1,
            "status": "running" if response.get("toolCalls") else "completed",
        }

    def tools_node(state: LabGraphState) -> dict[str, Any]:
        messages = state.get("messages", [])
        last = messages[-1] if messages else cast(AgentMessage, {})
        calls: list[ToolCall] = last.get("toolCalls") or []
        if not calls:
            return {"lastNode": "tools", "step": state.get("step", 0) + 1}

        call = calls[0]
        if call["name"] in sensitive_tools:
            decision = interrupt({"type": "approval", "call": call})
            approved = decision is True or (
                isinstance(decision, dict) and decision.get("approved") is True
            )
            if approved:
                result = tools.execute(call)
                return {
                    "status": "running",
                    "pendingApproval": None,
                    "approved": None,
                    "lastNode": "tools",
                    "step": state.get("step", 0) + 1,
                    "messages": [
                        {
                            "role": "tool",
                            "content": json.dumps(result.get("result")),
                            "toolResult": result,
                        }
                    ],
                }
            error = "Action rejected by human supervisor."
            rejected: ToolResult = {
                "callId": call["id"],
                "name": call["name"],
                "error": error,
                "isError": True,
            }
            return {
                "status": "running",
                "pendingApproval": None,
                "approved": None,
                "lastNode": "tools",
                "step": state.get("step", 0) + 1,
                "messages": [
                    {
                        "role": "tool",
                        "content": json.dumps({"error": error}),
                        "toolResult": rejected,
                    }
                ],
            }

        result = tools.execute(call)
        value = result.get("result")
        content = value if isinstance(value, str) else json.dumps(value)
        return {
            "messages": [{"role": "tool", "content": content, "toolResult": result}],
            "lastNode": "tools",
            "step": state.get("step", 0) + 1,
        }

    return create_graph(
        LabGraphState,
        {"agent": agent, "tools": tools_node},
        [("tools", "agent")],
        conditional_edges={"agent": should_continue},
        checkpointer=checkpointer,
    )


def resume_with_approval(graph: Any, thread_id: str, approved: bool) -> LabGraphState:
    """Resume with a real LangGraph Command carrying the supervisor decision."""
    return cast(
        LabGraphState,
        resume_graph(graph, thread_id, {"approved": approved}),
    )
