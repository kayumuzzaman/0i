# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v5 = v4 + shared metrics and real GenAI spans."""

from __future__ import annotations

from typing import Any

from bookrun.target import load
from capstone.tests._harness import auth, capabilities, prepare, session_for
from shared.metrics import recallAtKFromLists

v5 = load("index")


def test_capabilities_are_cumulative() -> None:
    prepared = prepare(v5, prompt="x", tokens=["y"])
    assert {
        "sandbox.process-boundary",
        "evals.shared-metrics",
        "telemetry.genai-spans",
    }.issubset(set(capabilities(prepared.client)))


def test_metrics_use_shared_layer() -> None:
    prepared = prepare(v5, prompt="x", tokens=["y"])
    retrieved = [["a", "b"], ["c"]]
    relevant = [["b", "z"], ["c"]]
    body = prepared.client.post(
        "/evals/run",
        headers=auth(prepared.token),
        json={
            "retrieved": retrieved,
            "relevant": relevant,
            "k": 2,
            "claims": ["latency spike after deploy", "unrelated nonsense"],
            "context": "A latency spike after the deploy was recorded.",
            "trials": [[True, True, True], [True, False, True]],
        },
    ).json()
    assert body["recallAtK"] == recallAtKFromLists(retrieved, relevant, 2)
    assert body["passAtK"] == 0.5
    assert body["faithfulness"]["score"] == 0.5
    assert body["faithfulness"]["ungroundedClaims"] == ["unrelated nonsense"]


def test_chat_produces_a_genai_span() -> None:
    prepared = prepare(v5, prompt="status", tokens=["one", "two"])
    chat = prepared.client.post(
        "/chat", headers=auth(prepared.token), json={"prompt": "status"}
    )
    assert chat.status_code == 200
    spans = prepared.client.get(
        "/telemetry?traceId=tr_0", headers=auth(prepared.token)
    ).json()["spans"]
    assert len(spans) == 1
    assert spans[0]["attributes"]["gen_ai.operation.name"] == "chat"
    assert spans[0]["attributes"]["gen_ai.usage.output_tokens"] == 2
    assert spans[0]["durationMs"] >= 0


def test_every_call_leaves_a_span_and_a_tenant_sees_its_own() -> None:
    prepared = prepare(v5, prompt="status", tokens=["ok"])

    def chat(prompt: str) -> int:
        return prepared.client.post(
            "/chat", headers=auth(prepared.token), json={"prompt": prompt}
        ).status_code

    # There is no recording for the third prompt, so the provider raises.
    assert [chat(p) for p in ("status", "status", "no recording")] == [200, 200, 502]

    def spans_of(credential: str) -> list[dict[str, Any]]:
        return prepared.client.get("/telemetry", headers=auth(credential)).json()[
            "spans"
        ]

    spans = spans_of(prepared.token)
    assert [s["traceId"] for s in spans] == ["tr_0", "tr_1", "tr_2"]
    assert [s["attributes"].get("error.type") for s in spans] == [
        None,
        None,
        "ProviderFixtureMissingError",
    ]
    assert spans_of(session_for(prepared, tenant_id="team_other")) == []


def test_a_claim_with_a_wrong_number_is_not_grounded() -> None:
    context = (
        "The ingestion queue batch size is capped at 200 records per worker thread."
    )
    wrong = "The batch size is 500 records."
    right = "The batch size is 200 records."
    result = v5.LoreEvalSuite().faithfulness([wrong, right], context)
    assert result.score == 0.5
    assert result.ungrounded_claims == [wrong]


def test_a_drop_is_drift_and_an_improvement_is_a_negative_one() -> None:
    telemetry = v5.LoreTelemetryCollector()
    drop = telemetry.drift(0.8, [0.6, 0.6])
    assert drop["hasDrift"] is True
    assert abs(drop["driftPercentage"] - 0.25) < 1e-9
    better = telemetry.drift(0.8, [0.95])
    assert better["hasDrift"] is False
    assert abs(better["driftPercentage"] + 0.1875) < 1e-9


def test_drift_and_scope_denial() -> None:
    limited = prepare(v5, prompt="x", tokens=["y"], scopes=["chat:read"])
    assert (
        limited.client.get(
            "/evals/drift?baseline=0.8&recent=0.6", headers=auth(limited.token)
        ).status_code
        == 403
    )
    prepared = prepare(v5, prompt="x", tokens=["y"])
    body = prepared.client.get(
        "/evals/drift?baseline=0.8&recent=0.6,0.6", headers=auth(prepared.token)
    ).json()
    assert body["hasDrift"] is True
    assert abs(body["driftPercentage"] - 0.25) < 1e-9


def test_a_bad_number_in_the_drift_address_is_a_400() -> None:
    prepared = prepare(v5, prompt="x", tokens=["y"])
    for query in (
        "recent=abc",
        "recent=0.5,nan",
        "baseline=0.8&recent=0.6,inf",
        "baseline=x",
        "baseline=",
        "baseline=0x1",
        "recent=1_0",
        "recent=0.5,%20,0.6",
    ):
        res = prepared.client.get(f"/evals/drift?{query}", headers=auth(prepared.token))
        assert res.status_code == 400, query
        assert "numbers" in res.json()["error"]
