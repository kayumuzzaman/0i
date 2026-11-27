# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v7 = v6 + operating the cumulative service."""

from __future__ import annotations

from bookrun.target import load
from capstone.tests._harness import TENANT, USER, auth, capabilities, prepare

v7 = load("index")

TENANT_CONFIG = {
    "tenantId": TENANT,
    "monthlyTokenQuota": 1000,
    "tokenRatePer1kUsd": 0.002,
    "allowedProviders": ["ollama_local"],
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
    route = client.post(
        "/ops/route",
        headers=auth(token),
        json={
            "provider": "ollama_local",
            "retained": True,
        },
    ).json()
    assert route["routeApproved"] is False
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
        "/ops/retention-receipt?provider=ollama_local&retained=true",
        headers=auth(token),
    ).json()
    assert blocked["routeApproved"] is False
    assert blocked["verifiedZeroCopies"] is False
    clean = client.get(
        "/ops/retention-receipt?provider=ollama_local&retained=false",
        headers=auth(token),
    ).json()
    assert clean["verifiedZeroCopies"] is True
    assert clean["userCopies"] == 0
    core = v7.hardened_of(prepared.service)
    core.gateway_cache.set("gw:survivor", "raw prompt", USER)
    dirty = client.get(
        "/ops/retention-receipt?provider=ollama_local&retained=false",
        headers=auth(token),
    ).json()
    assert dirty["userCopies"] > 0
    assert dirty["verifiedZeroCopies"] is False
    core.gateway_cache.delete_user(USER)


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
