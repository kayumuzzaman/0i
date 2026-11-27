# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v2 = v1 + recorded agent loop with approvals and idempotency."""

from __future__ import annotations

from typing import Any

from bookrun.target import load
from capstone.tests._harness import TENANT, auth, capabilities, prepare, response

v2 = load("index")


def plan(tool: str, args: dict[str, object], prompt: str = "find runbook"):
    request = v2.agent_plan_request(prompt, TENANT)
    recording = response(
        [
            __import__("json").dumps(
                {"tool": tool, "arguments": args, "thought": "use a tool"}
            )
        ],
        model="lore-planner",
    )
    return request, recording


def test_capabilities_are_cumulative() -> None:
    prepared = prepare(v2, prompt="x", tokens=["y"])
    assert {
        "rag.citations",
        "agent.tool-loop",
        "agent.approval",
        "agent.idempotency",
    }.issubset(set(capabilities(prepared.client)))


def test_read_tool_planned_by_recorded_provider() -> None:
    req, rec = plan("search_docs", {"query": "runbook"})

    def setup(service: Any) -> None:
        service.state["retriever"].add_document(
            v2.KnowledgeDocument("doc_1", TENANT, "Runbook", "runbook steps", "public")
        )

    prepared = prepare(v2, prompt="x", tokens=["y"], extra=[(req, rec)], setup=setup)
    res = prepared.client.post(
        "/agent/turn", headers=auth(prepared.token), json={"prompt": "find runbook"}
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "completed"
    assert body["steps"][0]["result"]["result"] == ["doc_1"]


def test_write_tool_waits_for_approval() -> None:
    req, rec = plan(
        "draft_ticket", {"title": "Follow up", "body": "Details"}, "draft it"
    )
    prepared = prepare(v2, prompt="x", tokens=["y"], extra=[(req, rec)])
    agent = prepared.service.state["agent"]
    calls = {"n": 0}
    original = agent.tool_meta["draft_ticket"].execute

    def counted(**args: object) -> str:
        calls["n"] += 1
        return original(**args)

    agent.tool_meta["draft_ticket"].execute = counted
    agent.tools._tools["draft_ticket"]["execute"] = counted

    turn = prepared.client.post(
        "/agent/turn", headers=auth(prepared.token), json={"prompt": "draft it"}
    )
    body = turn.json()
    assert body["status"] == "paused_for_approval"
    assert calls["n"] == 0
    call_id = body["steps"][0]["toolCall"]["id"]
    prepared.client.post(
        "/agent/approve",
        headers=auth(prepared.token),
        json={"callId": call_id, "approved": False},
    )
    assert calls["n"] == 0
    turn = prepared.client.post(
        "/agent/turn", headers=auth(prepared.token), json={"prompt": "draft it"}
    )
    call_id = turn.json()["steps"][0]["toolCall"]["id"]
    approved = prepared.client.post(
        "/agent/approve",
        headers=auth(prepared.token),
        json={"callId": call_id, "approved": True, "idempotencyKey": "k"},
    )
    assert approved.status_code == 200
    assert calls["n"] == 1


def test_idempotent_action_and_validation() -> None:
    prepared = prepare(v2, prompt="x", tokens=["y"])
    agent = prepared.service.state["agent"]
    called = {"n": 0}

    def action() -> int:
        called["n"] += 1
        return called["n"]

    assert agent.execute_idempotent("same", action) == 1
    assert agent.execute_idempotent("same", action) == 1
    assert called["n"] == 1

    req, rec = plan("search_docs", {})
    invalid = prepare(v2, prompt="x", tokens=["y"], extra=[(req, rec)])
    res = invalid.client.post(
        "/agent/turn", headers=auth(invalid.token), json={"prompt": "find runbook"}
    )
    assert res.json()["status"] == "error"
