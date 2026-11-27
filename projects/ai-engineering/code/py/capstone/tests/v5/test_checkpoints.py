# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v5 = v4 + shared metrics and real GenAI spans."""

from __future__ import annotations

from bookrun.target import load
from capstone.tests._harness import auth, capabilities, prepare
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
