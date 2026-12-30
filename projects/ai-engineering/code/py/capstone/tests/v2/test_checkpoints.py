# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v2 = v1 + an agent loop with approvals and idempotency."""

from __future__ import annotations

import json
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


def plan_text(tool: str, args: dict[str, object]) -> str:
    return v2._dumps({"thought": "use a tool", "tool": tool, "arguments": args})


def plan(tool: str, args: dict[str, object], prompt: str = "find runbook"):
    request = v2.agent_plan_request(prompt, TENANT)
    return request, response([plan_text(tool, args)], model="lore-planner")


def answer(text: str) -> Any:
    return response(
        [json.dumps({"thought": "done", "answer": text})], model="lore-planner"
    )


def next_request(prompt: str, steps: list[tuple[str, str, Any]]) -> Any:
    """The request of the step after earlier calls: each reply and its observation added."""
    transcript: list[dict[str, str]] = []
    for i, (reply, tool, payload) in enumerate(steps):
        transcript += [
            {"role": "assistant", "content": reply},
            v2.observation(i + 1, tool, payload),
        ]
    return v2.agent_plan_request(prompt, TENANT, transcript)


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

    follow = next_request(
        "find runbook",
        [(plan_text("search_docs", {"query": "runbook"}), "search_docs", ["doc_1"])],
    )
    extra = [(req, rec), (follow, answer("See doc_1."))]
    prepared = prepare(v2, prompt="x", tokens=["y"], extra=extra, setup=setup)
    res = prepared.client.post(
        "/agent/turn", headers=auth(prepared.token), json={"prompt": "find runbook"}
    )
    assert res.status_code == 200
    body = res.json()
    # Two model calls: the tool result went back to the model, which then answered.
    assert body["status"] == "completed"
    assert body["steps"][0]["result"]["result"] == ["doc_1"]
    assert body["steps"][1]["finalAnswer"] == "See doc_1."
    assert body["answer"] == "See doc_1."


def test_a_failed_call_goes_back_to_the_model_which_corrects_it() -> None:
    bad = plan_text("search_docs", {})
    good = plan_text("search_docs", {"query": "runbook"})
    error = {"error": 'Missing required parameter: "query"'}
    extra = [
        plan("search_docs", {}, "look"),
        (
            next_request("look", [(bad, "search_docs", error)]),
            response([good], model="lore-planner"),
        ),
        (
            next_request(
                "look", [(bad, "search_docs", error), (good, "search_docs", [])]
            ),
            answer("Nothing found."),
        ),
    ]
    prepared = prepare(v2, prompt="x", tokens=["y"], extra=extra)
    body = prepared.client.post(
        "/agent/turn", headers=auth(prepared.token), json={"prompt": "look"}
    ).json()
    assert body["status"] == "completed"
    assert body["steps"][0]["result"]["isError"] is True
    assert body["steps"][0]["result"]["error"] == error["error"]
    assert body["steps"][1]["result"]["isError"] is False


def test_a_reply_that_is_not_json_goes_back_to_the_model() -> None:
    chatty = "Sure! I will look that up for you."
    error = {"error": "the reply holds no JSON object"}
    extra = [
        (
            v2.agent_plan_request("look", TENANT),
            response([chatty], model="lore-planner"),
        ),
        (next_request("look", [(chatty, "loop", error)]), answer("Nothing found.")),
    ]
    prepared = prepare(v2, prompt="x", tokens=["y"], extra=extra)
    body = prepared.client.post(
        "/agent/turn", headers=auth(prepared.token), json={"prompt": "look"}
    ).json()
    assert body["status"] == "completed"
    assert body["steps"][0]["result"]["error"] == error["error"]
    assert body["answer"] == "Nothing found."


def test_the_turn_stops_at_the_step_budget() -> None:
    prepared = prepare(v2, prompt="x", tokens=["y"])
    agent = prepared.service.state["agent"]
    calls = {"n": 0}

    def again(_prompt: str, _session: Any, _transcript: Any = None) -> Any:
        calls["n"] += 1
        return v2.AgentPlan("again", tool="search_docs", arguments={"query": "q"})

    agent.plan = again
    agent.max_steps = 3
    body = prepared.client.post(
        "/agent/turn", headers=auth(prepared.token), json={"prompt": "loop"}
    ).json()
    assert body["status"] == "budget_exhausted"
    assert len(body["steps"]) == 3
    assert calls["n"] == 3


def test_write_tool_waits_for_approval() -> None:
    args: dict[str, object] = {"title": "Follow up", "body": "Details"}
    req, rec = plan("draft_ticket", args, "draft it")
    follow = next_request(
        "draft it",
        [(plan_text("draft_ticket", args), "draft_ticket", "ticket:Follow up")],
    )
    extra = [(req, rec), (follow, answer("Filed ticket:Follow up."))]
    prepared = prepare(v2, prompt="x", tokens=["y"], extra=extra)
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
    # The approved result went back to the model, and the paused turn finished.
    turn_after = approved.json()["turn"]
    assert turn_after["status"] == "completed"
    assert turn_after["answer"] == "Filed ticket:Follow up."
    assert len(turn_after["steps"]) == 2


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
    # The validation error went back to the model; no recording answers that request, so
    # the turn ends as an error instead of running the tool with bad arguments.
    assert res.json()["status"] == "error"
    assert res.json()["steps"][0]["result"]["isError"] is True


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

    def plan_who_am_i(_prompt: str, _session: Any, transcript: Any = None) -> Any:
        if transcript:
            return v2.AgentPlan("", answer=transcript[1]["content"])
        return v2.AgentPlan("", tool="who_am_i")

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
        assert turn["steps"][0]["result"]["result"] == tenant
        assert turn["answer"] == f'Observation 1 from who_am_i: "{tenant}"'


def test_a_key_belongs_to_one_call_even_when_two_calls_look_alike() -> None:
    prepared = prepare(v2, prompt="x", tokens=["y"])
    agent = v2.agent_of(prepared.service)
    ticket = {"title": "same", "body": "same"}
    first = agent.request_approval("draft_ticket", ticket, prepared.session)
    second = agent.request_approval("draft_ticket", ticket, prepared.session)

    def approve(call: Any) -> Any:
        body = {"callId": call["id"], "approved": True, "idempotencyKey": "k"}
        return prepared.client.post("/agent/approve", headers=auth(prepared.token), json=body)

    assert approve(first).status_code == 200
    # The stored result is the first call's. The second one is not told that it ran.
    assert approve(second).status_code == 422
    assert approve(first).status_code == 200
