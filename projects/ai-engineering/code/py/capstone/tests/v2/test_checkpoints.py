# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v2 = v1 + recorded agent loop with approvals and idempotency."""

from __future__ import annotations

from typing import Any

from bookrun.target import load
from capstone.tests._harness import (
    NOW,
    TENANT,
    Prepared,
    auth,
    capabilities,
    prepare,
    response,
    session_for,
)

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
    original = agent.tools["draft_ticket"].execute

    def counted(session: Any, **args: object) -> str:
        calls["n"] += 1
        return original(session, **args)

    agent.tools["draft_ticket"].execute = counted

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

    assert agent.execute_idempotent("same", {"title": "a", "body": "b"}, action) == 1
    # The order of the fields does not make it another payload.
    assert agent.execute_idempotent("same", {"body": "b", "title": "a"}, action) == 1
    assert called["n"] == 1

    req, rec = plan("search_docs", {})
    invalid = prepare(v2, prompt="x", tokens=["y"], extra=[(req, rec)])
    res = invalid.client.post(
        "/agent/turn", headers=auth(invalid.token), json={"prompt": "find runbook"}
    )
    assert res.json()["status"] == "error"


def approval_setup() -> Prepared:
    return prepare(
        v2,
        prompt="x",
        tokens=["y"],
        extra=[
            plan("draft_ticket", {"title": title, "body": "Details"}, title)
            for title in ("ticket one", "ticket two")
        ],
    )


def post(prepared: Prepared, credential: str, path: str, body: dict[str, Any]) -> Any:
    return prepared.client.post(path, headers=auth(credential), json=body)


def propose(prepared: Prepared, prompt: str) -> str:
    turn = post(prepared, prepared.token, "/agent/turn", {"prompt": prompt})
    return turn.json()["steps"][0]["toolCall"]["id"]


def test_repeated_approval_returns_the_stored_observation() -> None:
    prepared = approval_setup()
    call_id = propose(prepared, "ticket one")

    def approve(key: str | None = None) -> Any:
        body = {"callId": call_id, "approved": True, "idempotencyKey": key}
        return post(prepared, prepared.token, "/agent/approve", body)

    assert approve().status_code == 400
    first = approve("k1")
    assert first.json()["step"]["result"]["result"] == "ticket:ticket one"
    # The response was lost and the client sends the same request again.
    second = approve("k1")
    assert second.status_code == 200
    assert second.json() == first.json()
    # Another key must not run the same call a second time.
    assert approve("k2").status_code == 409


def test_used_key_with_a_different_payload_is_refused_with_422() -> None:
    prepared = approval_setup()

    def approve(prompt: str, key: str) -> Any:
        call_id = propose(prepared, prompt)
        body = {"callId": call_id, "approved": True, "idempotencyKey": key}
        return post(prepared, prepared.token, "/agent/approve", body)

    assert approve("ticket one", "k1").status_code == 200
    assert approve("ticket two", "k1").status_code == 422
    fresh = approve("ticket two", "k2").json()
    assert fresh["step"]["result"]["result"] == "ticket:ticket two"


def test_approvals_and_tool_results_stay_inside_the_tenant_and_the_user() -> None:
    prepared = approval_setup()
    call_id = propose(prepared, "ticket one")
    stranger = session_for(prepared, tenant_id="team_other")
    for approved in (True, False):
        body = {"callId": call_id, "approved": approved, "idempotencyKey": "k1"}
        assert post(prepared, stranger, "/agent/approve", body).status_code == 409
    # A turn of somebody else does not remove the pending call.
    post(prepared, stranger, "/agent/turn", {"prompt": "anything"})
    colleague = session_for(prepared, user_id="usr_bob")
    body = {"callId": call_id, "approved": True, "idempotencyKey": "k1"}
    assert post(prepared, colleague, "/agent/approve", body).status_code == 200

    def context_of(credential: str) -> str:
        session = prepared.service.auth.verify_session_token(credential, NOW)
        assert session is not None
        hook = v2.ChatContextInput(
            prompt="x", tenant_id=session.tenant_id, session=session
        )
        return prepared.service.chat_context(hook).context or ""

    assert "ticket:ticket one" in context_of(prepared.token)
    assert context_of(stranger) == ""
    assert context_of(colleague) == ""


def test_a_tool_runs_with_the_session_of_its_turn() -> None:
    prepared = approval_setup()
    agent = prepared.service.state["agent"]

    def who_am_i(session: Any) -> str:
        return session.tenant_id

    def plan_who_am_i(_prompt: str, _session: Any) -> Any:
        return v2.AgentPlan("who_am_i", {}, "")

    agent.register_tool(
        v2.AgentTool(
            name="who_am_i",
            description="The user of the turn",
            parameters={"type": "object", "properties": {}},
            execute=who_am_i,
        )
    )
    agent.plan = plan_who_am_i
    for tenant in (TENANT, "team_other"):
        credential = session_for(prepared, tenant_id=tenant)
        turn = post(prepared, credential, "/agent/turn", {"prompt": "who"}).json()
        assert [s["result"]["result"] for s in turn["steps"]] == [tenant]
