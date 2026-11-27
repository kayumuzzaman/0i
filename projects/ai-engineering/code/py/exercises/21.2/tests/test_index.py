"""Tests for Exercise 21.2: Dynamic Agent Steering & Tool Registration."""

from __future__ import annotations

from typing import Any

from bookrun.target import load
from shared.agents import ToolDefinition

ex = load("index")


def test_steerable_agent_session():
    def search_docs(**_kwargs: Any) -> str:
        return "search results"

    search_tool: ToolDefinition = {
        "name": "search_docs",
        "description": "Search internal docs",
        "parameters": {"type": "object", "properties": {"q": {"type": "string"}}},
        "execute": search_docs,
    }

    session = ex.SteerableAgentSession([search_tool])

    step1 = session.step("Triage INC-101")
    assert step1.active_directives == []
    assert step1.available_tools == ["search_docs"]

    session.steer("Prioritize customer-impacting database timeouts")
    step2 = session.step("Analyze root cause")
    assert step2.active_directives == [
        "Prioritize customer-impacting database timeouts"
    ]
    assert "Prioritize customer-impacting database timeouts" in step2.response

    def restart_service(**_kwargs: Any) -> str:
        return "restarted"

    restart_tool: ToolDefinition = {
        "name": "restart_service",
        "description": "Restart a backend service",
        "parameters": {"type": "object", "properties": {"service": {"type": "string"}}},
        "execute": restart_service,
    }
    session.register_tool(restart_tool)

    step3 = session.step("Execute remediation")
    assert "search_docs" in step3.available_tools
    assert "restart_service" in step3.available_tools
    assert len(step3.active_directives) == 1
