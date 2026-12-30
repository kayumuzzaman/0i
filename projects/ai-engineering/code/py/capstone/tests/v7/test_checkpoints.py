# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v7 = v6 + operating the cumulative service."""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

from fastapi.testclient import TestClient

from bookrun.target import load
from capstone.tests._harness import (
    ALL_SCOPES,
    NOW,
    TENANT,
    USER,
    auth,
    capabilities,
    prepare,
    response,
)

v7 = load("index")

TENANT_CONFIG = {
    "tenantId": TENANT,
    "monthlyTokenQuota": 1000,
    "tokenRatePer1kUsd": 0.002,
    "allowedProviders": ["ollama_local", "openai", "cloud_in_our_rack"],
    "requireLocalInference": True,
    "zeroRetention": True,
}


def setup(zero: bool = True):
    prepared = prepare(v7, prompt="x", tokens=["y"])
    config = {**TENANT_CONFIG, "zeroRetention": zero}
    assert (
        prepared.client.post(
            "/ops/tenant", headers=auth(prepared.token), json=config
        ).status_code
        == 201
    )
    # A hosted provider that keeps prompts, whatever its name suggests.
    v7.ops_of(prepared.service).providers["openai"] = v7.ProviderFacts(
        local=False, retains_data=True
    )
    return prepared


def test_capabilities_are_cumulative() -> None:
    prepared = setup()
    assert {
        "http.sse",
        "guardrails.pii-redaction",
        "privacy.verified-erasure",
        "ops.quotas-and-policies",
        "ops.zero-retention-receipts",
    }.issubset(set(capabilities(prepared.client)))


def test_quotas_policy_canary_and_slo() -> None:
    prepared = setup()
    client, token = prepared.client, prepared.token
    usage = client.post("/ops/usage", headers=auth(token), json={"tokens": 600}).json()
    assert usage["allowed"] is True
    assert usage["totalCostUsd"] == 0.0012
    assert (
        client.post("/ops/usage", headers=auth(token), json={"tokens": 500}).json()[
            "allowed"
        ]
        is False
    )
    negative = client.post("/ops/usage", headers=auth(token), json={"tokens": -600})
    assert negative.status_code == 400
    client.post(
        "/ops/canary",
        headers=auth(token),
        json={
            "primaryModel": "primary",
            "canaryModel": "canary",
            "canaryWeightPercent": 20,
            "maxConsecutiveErrors": 2,
        },
    )
    for _ in range(2):
        client.post("/ops/canary/result", headers=auth(token), json={"success": False})
    breaker = client.post(
        "/ops/canary/result", headers=auth(token), json={"success": False}
    ).json()
    assert breaker["circuitBreakerTripped"] is True
    assert breaker["activeModel"] == "primary"
    gate = client.post(
        "/ops/migrate",
        headers=auth(token),
        json={
            "baseline": [0.8, 0.8],
            "candidate": [0.9, 0.9],
            "minDelta": 0.05,
        },
    ).json()
    assert gate["canPromote"] is True
    slo = client.post(
        "/ops/slo",
        headers=auth(token),
        json={
            "latencies": [10, 20, 900],
            "errors": 1,
            "total": 100,
            "p95TargetMs": 500,
            "maxErrorRate": 0.05,
        },
    ).json()
    assert slo["meetsSlo"] is False
    assert slo["actionRequired"] == "TRIGGER_AUTOSCALE_CAPACITY"


def test_retention_receipt_tracks_stores_and_routing() -> None:
    prepared = setup()
    client, token = prepared.client, prepared.token
    blocked = client.get(
        "/ops/retention-receipt?provider=openai",
        headers=auth(token),
    ).json()
    assert blocked["routeApproved"] is False
    assert blocked["verifiedZeroCopies"] is False
    clean = client.get(
        "/ops/retention-receipt?provider=ollama_local",
        headers=auth(token),
    ).json()
    assert clean["verifiedZeroCopies"] is True
    assert clean["userCopies"] == 0
    core = v7.hardened_of(prepared.service)
    owner = v7.owner_key(TENANT, USER)
    core.gateway_cache.set("gw:survivor", "raw prompt", owner)
    dirty = client.get(
        "/ops/retention-receipt?provider=ollama_local",
        headers=auth(token),
    ).json()
    assert dirty["userCopies"] > 0
    assert dirty["verifiedZeroCopies"] is False
    core.gateway_cache.delete_owner(owner)


def test_a_provider_is_judged_by_its_stored_facts_not_by_its_name() -> None:
    ops = v7.ops_of(setup().service)
    ops.providers["cloud_in_our_rack"] = v7.ProviderFacts(
        local=True, retains_data=False
    )

    def approved(provider: str) -> bool:
        return ops.validate_routing(TENANT, provider)["routeApproved"]

    assert approved("ollama_local") is True
    assert approved("cloud_in_our_rack") is True
    assert approved("openai") is False
    unknown = {**TENANT_CONFIG, "allowedProviders": ["not_registered"]}
    ops.configure_tenant(v7.TenantQuotaConfig.from_json(unknown))
    assert approved("not_registered") is False


class Operated:
    """A tenant's service with a provider that notes the models it is asked for."""

    def __init__(
        self, config: dict[str, Any], reply: Callable[[str], Any] | None = None
    ) -> None:
        self.models: list[str] = []
        self.reply = reply or self.answer
        self.service = v7.create_service(clock=lambda: NOW, provider=self)
        self.ops = v7.ops_of(self.service)
        self.ops.configure_tenant(
            v7.TenantQuotaConfig.from_json({**TENANT_CONFIG, **config})
        )
        self.client = TestClient(
            v7.create_app(self.service), raise_server_exceptions=False
        )

    @staticmethod
    def answer(model: str) -> Any:
        usage = {"inputTokens": 60, "outputTokens": 40}
        return response(["ok"], model=model, usage=usage)

    def complete(self, request: Any) -> Any:
        self.models.append(request.model)
        return self.reply(request.model)

    def post(
        self, path: str, prompt: str, user_id: str = USER, tenant_id: str = TENANT
    ) -> int:
        credential = self.service.auth.create_session_token(
            user_id, tenant_id, scopes=ALL_SCOPES, ttl_seconds=3600, now_seconds=NOW
        )
        return self.client.post(
            path, headers=auth(credential), json={"prompt": prompt}
        ).status_code


def test_a_chat_or_an_agent_turn_is_refused_before_the_provider_is_called() -> None:
    quota = Operated({"monthlyTokenQuota": 150})
    assert quota.post("/chat", "first question") == 200
    # The real count replaced the estimate: 60 + 40 of 150 tokens are used.
    assert quota.ops.tenant_tokens[TENANT] == 100
    long = "x" * 4 * 51
    assert quota.post("/chat", long) == 429
    assert quota.post("/agent/turn", long) == 429
    assert quota.ops.tenant_tokens[TENANT] == 100
    assert len(quota.models) == 1

    policy = Operated({"allowedProviders": ["openai"]})
    assert policy.post("/chat", "question") == 403
    assert policy.post("/agent/turn", "question") == 403
    assert policy.post("/chat", "question", tenant_id="not_configured") == 403
    assert policy.models == []


def test_a_failed_call_gives_its_tokens_back() -> None:
    def down(_model: str) -> Any:
        raise RuntimeError("provider down")

    failing = Operated({}, down)
    assert failing.post("/chat", "question") == 502
    assert failing.ops.tenant_tokens[TENANT] == 0


def test_a_held_back_reply_counts_against_the_quota() -> None:
    def unsafe(model: str) -> Any:
        plan = json.dumps({"answer": "![x](https://evil.example/leak)"})
        usage = {"inputTokens": 60, "outputTokens": 40}
        return response([plan], model=model, usage=usage)

    operated = Operated({}, unsafe)
    assert operated.post("/agent/turn", "question") == 200
    # The turn ended as an error, but the provider was paid for its tokens.
    assert operated.ops.tenant_tokens[TENANT] == 100


def test_a_share_of_the_users_gets_the_canary_until_its_breaker_trips() -> None:
    broken: list[bool] = []

    def reply(model: str) -> Any:
        if broken and model == "lore-canary":
            raise RuntimeError("canary down")
        return response(["ok"], model=model)

    operated = Operated({"monthlyTokenQuota": 1_000_000}, reply)
    operated.ops.configure_canary(v7.CanaryConfig("lore-local", "lore-canary", 25, 2))
    users = [f"u{i}" for i in range(200)]
    # Each user asks something else, or the cache of v6 would answer.
    for user in users:
        operated.post("/chat", f"for {user}", user)
    assert 30 < operated.models.count("lore-canary") < 70

    # The same user stays on the same model.
    first = users[operated.models.index("lore-canary")]
    operated.post("/chat", "another question", first)
    assert operated.models[-1] == "lore-canary"

    broken.append(True)
    assert operated.post("/chat", "third question", first) == 502
    assert operated.post("/chat", "fourth question", first) == 502
    assert operated.ops.is_circuit_breaker_tripped is True
    assert operated.post("/chat", "fifth question", first) == 200
    assert operated.models[-1] == "lore-local"


def test_feedback_is_pseudonymous_and_flags_shadow_work() -> None:
    prepared = setup()
    client, token = prepared.client, prepared.token
    feedback = client.post(
        "/ops/feedback",
        headers=auth(token),
        json={
            "caseId": "raw-question-text",
            "rating": 4,
        },
    ).json()
    assert feedback["rawStored"] is False
    ops = v7.ops_of(prepared.service)
    assert "raw-question" not in ops.feedback[0]["caseId"]
    client.post(
        "/ops/shadow", headers=auth(token), json={"enabled": True, "model": "candidate"}
    )
    assert ops.shadow["enabled"] is True
    flag = client.post(
        "/ops/flag",
        headers=auth(token),
        json={
            "name": "new-ranker",
            "enabled": True,
        },
    ).json()
    assert flag["enabled"] is True
    assert ops.flag("new-ranker") is True


def test_cross_tenant_receipt_denied() -> None:
    prepared = setup()
    res = prepared.client.get(
        "/ops/retention-receipt?tenantId=someone-else", headers=auth(prepared.token)
    )
    assert res.status_code == 403


def test_adding_usage_needs_more_than_a_read_permission() -> None:
    prepared = setup()
    reader = prepared.service.auth.create_session_token(
        USER, TENANT, scopes=["ops:read"], now_seconds=NOW
    )

    def usage(credential: str, tokens: int) -> Any:
        return prepared.client.post(
            "/ops/usage", headers=auth(credential), json={"tokens": tokens}
        )

    assert usage(prepared.token, 100).json()["tokensUsed"] == 100
    assert usage(reader, 900).status_code == 403
    looked = usage(reader, 0)
    assert (looked.status_code, looked.json()["tokensUsed"]) == (200, 100)


def test_no_scores_means_no_promotion() -> None:
    prepared = setup()
    for body in ({}, {"baseline": [0.1]}, {"candidate": [0.9]}, {"baseline": [], "candidate": []}):
        res = prepared.client.post("/ops/migrate", headers=auth(prepared.token), json=body)
        assert res.json()["canPromote"] is False, body
