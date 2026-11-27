# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v4 = v3 + the shared process sandbox and recorded ambient seams."""

from __future__ import annotations

import base64
import sys
from pathlib import Path

import pytest

from bookrun.target import load
from capstone.tests._harness import TENANT, auth, capabilities, prepare, response
from shared.sandbox import TIMEOUT_EXIT_CODE

v4 = load("index")


def test_capabilities_are_cumulative() -> None:
    prepared = prepare(v4, prompt="x", tokens=["y"])
    assert {
        "auth.scoped-sessions",
        "agent.approval",
        "mcp.scoped-oauth",
        "sandbox.process-boundary",
        "ambient.idempotent-digest",
    }.issubset(set(capabilities(prepared.client)))


def test_allowlisted_process_runs_and_denied_binary_does_not() -> None:
    prepared = prepare(v4, prompt="x", tokens=["y"])
    sandbox = v4.sandbox_of(prepared.service)
    ok = sandbox.execute(["echo", "hello-sandbox"])
    assert ok.success is True
    assert ok.stdout.strip() == "hello-sandbox"
    # Seatbelt is macOS-only; elsewhere the sandbox is process-only (Chapter 22).
    assert ok.enforcement == ("seatbelt" if sys.platform == "darwin" else "process-only")
    denied = sandbox.execute(["sh", "-c", "echo should-not-run"])
    assert denied.success is False
    assert denied.exit_code == v4.DENIED_EXIT_CODE
    assert denied.stdout == ""
    sandbox.close()


def test_timeout_kills_a_runaway_process() -> None:
    prepared = prepare(v4, prompt="x", tokens=["y"])
    old = v4.sandbox_of(prepared.service)
    old.close()
    sandbox = v4.LoreSandboxExecutor(timeout_ms=200)
    prepared.service.state["sandbox"] = sandbox
    result = sandbox.execute(["python3", "-c", "while True: pass"])
    assert result.exit_code == TIMEOUT_EXIT_CODE
    assert result.execution_time_ms < 5000
    sandbox.close()


@pytest.mark.skipif(sys.platform != "darwin", reason="Seatbelt is macOS-only")
def test_writes_outside_workdir_and_egress_fail() -> None:
    prepared = prepare(v4, prompt="x", tokens=["y"])
    sandbox = v4.sandbox_of(prepared.service)
    target = Path(f"/tmp/lore-py-sandbox-escape-{__import__('os').getpid()}")
    write = sandbox.execute(["python3", "-c", f"open('{target}', 'w').write('x')"])
    assert write.success is False
    assert not target.exists()
    egress = sandbox.execute(
        [
            "python3",
            "-c",
            "import urllib.request; urllib.request.urlopen('https://example.com', timeout=1)",
        ]
    )
    assert egress.exit_code != 0
    sandbox.close()


def test_media_uses_recorded_fixture() -> None:
    audio = base64.b64encode(b"pcm-bytes").decode("ascii")
    request = v4.ProviderRequest(
        purpose="transcription",
        model="recorded-stt",
        tenant_id="media",
        messages=[{"role": "user", "content": f"en:{len(base64.b64decode(audio))}"}],
    )
    prepared = prepare(
        v4,
        prompt="x",
        tokens=["y"],
        extra=[
            (
                request,
                response(
                    ["Incident report from the recorded fixture"],
                    model="recorded-stt",
                    metadata={"confidence": 0.93},
                ),
            )
        ],
    )
    res = prepared.client.post(
        "/media/transcribe", headers=auth(prepared.token), json={"audioBase64": audio}
    )
    assert res.status_code == 200
    body = res.json()
    assert body["text"] == "Incident report from the recorded fixture"
    assert body["confidence"] == 0.93
    assert body["durationSeconds"] > 0


def test_ambient_digest_filters_events_and_is_idempotent() -> None:
    events = [
        {"source": "pager", "summary": "latency spike", "timestamp": 1},
        {
            "source": "mail",
            "summary": "SECRET root note",
            "timestamp": 2,
            "requiredGroup": "incidents",
        },
    ]
    request = v4.ProviderRequest(
        purpose="ambient-digest",
        model="recorded-summariser",
        tenant_id=TENANT,
        messages=[{"role": "user", "content": "[pager] latency spike"}],
    )
    prepared = prepare(
        v4,
        prompt="x",
        tokens=["y"],
        extra=[
            (
                request,
                response(["Weekly digest: latency spike"], model="recorded-summariser"),
            )
        ],
    )

    def post():
        return prepared.client.post(
            "/ambient/digest",
            headers={**auth(prepared.token), "X-Idempotency-Key": "week-1"},
            json={"events": events},
        )

    first, second = post().json(), post().json()
    assert first["sourcesCount"] == 1
    assert first["summary"] == "Weekly digest: latency spike"
    assert second["digestId"] == first["digestId"]
