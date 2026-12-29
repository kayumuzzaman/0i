# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Capstone v4 = v3 + the shared process sandbox and recorded ambient seams."""

from __future__ import annotations

import base64
import sys
from pathlib import Path
from typing import Any

import pytest

from bookrun.target import load
from capstone.tests._harness import (
    TENANT,
    USER,
    auth,
    capabilities,
    prepare,
    response,
    session_for,
)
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


def test_enforcement_level_is_reported_to_the_caller_only() -> None:
    prepared = prepare(v4, prompt="x", tokens=["y"])
    run = prepared.client.post(
        "/sandbox/run", headers=auth(prepared.token), json={"argv": ["true"]}
    ).json()
    assert run["success"] is True
    assert run["enforcement"] == ("seatbelt" if sys.platform == "darwin" else "process-only")

    def events(credential: str) -> list[str]:
        res = prepared.client.get("/events", headers=auth(credential))
        return [e["event"] for e in res.json()["events"]]

    assert events(prepared.token) == ["sandbox"]
    assert events(session_for(prepared, tenant_id="team_other")) == []


def test_a_run_starts_in_an_empty_directory_that_is_gone_afterwards() -> None:
    prepared = prepare(v4, prompt="x", tokens=["y"])

    def run(credential: str, code: str) -> str:
        res = prepared.client.post(
            "/sandbox/run",
            headers=auth(credential),
            json={"argv": ["python3", "-c", code]},
        )
        assert res.json()["success"] is True, res.json()
        return res.json()["stdout"].strip()

    workdir = run(
        prepared.token,
        "import os; open('notes.txt', 'w').write('team_sre only'); print(os.getcwd())",
    )
    assert not Path(workdir).exists()
    # Nobody finds the file: not another tenant, and not the next run of the same user.
    listing = "import os; print(os.listdir('.'))"
    assert run(session_for(prepared, tenant_id="team_other"), listing) == "[]"
    assert run(prepared.token, listing) == "[]"


def test_timeout_kills_a_runaway_process() -> None:
    prepared = prepare(v4, prompt="x", tokens=["y"])
    sandbox = v4.LoreSandboxExecutor(timeout_ms=200)
    prepared.service.state["sandbox"] = sandbox
    result = sandbox.execute(["python3", "-c", "while True: pass"])
    assert result.exit_code == TIMEOUT_EXIT_CODE
    assert result.execution_time_ms < 5000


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


def test_media_uses_recorded_fixture() -> None:
    audio = base64.b64encode(b"pcm-bytes").decode("ascii")
    request = v4.ProviderRequest(
        purpose="transcription",
        model="recorded-stt",
        tenant_id=TENANT,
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


def test_a_failed_provider_is_502_for_media_and_digests() -> None:
    # No recording for either request: the provider raises.
    prepared = prepare(v4, prompt="x", tokens=["y"])
    headers = {**auth(prepared.token), "X-Idempotency-Key": "run-1"}
    audio = base64.b64encode(b"not recorded").decode()
    for path, body in [
        ("/media/transcribe", {"audioBase64": audio}),
        ("/ambient/digest", {"events": []}),
    ]:
        res = prepared.client.post(path, headers=headers, json=body)
        assert res.status_code == 502, path
        assert res.json() == {"error": "upstream provider unavailable"}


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


def test_a_digest_stays_inside_its_tenant_and_its_access_groups() -> None:
    def digest_request(tenant_id: str, content: str) -> Any:
        return v4.ProviderRequest(
            purpose="ambient-digest",
            model="recorded-summariser",
            tenant_id=tenant_id,
            messages=[{"role": "user", "content": content}],
        )

    prepared = prepare(
        v4,
        prompt="x",
        tokens=["y"],
        extra=[
            (
                digest_request(TENANT, "[mail] SECRET of team_sre"),
                response(["secret digest"]),
            ),
            (digest_request(TENANT, ""), response(["nothing to report"])),
            (
                digest_request("team_other", "[pager] our own event"),
                response(["other digest"]),
            ),
        ],
    )

    # The key names the job and the hour, so it is the same for everybody.
    def post(credential: str, event: dict[str, Any]) -> dict[str, Any]:
        headers = {
            **auth(credential),
            "X-Idempotency-Key": "weekly-digest:2026-12-21T08:00Z",
        }
        body = {"events": [{"timestamp": 1, **event}]}
        return prepared.client.post(
            "/ambient/digest", headers=headers, json=body
        ).json()

    secret = {
        "source": "mail",
        "summary": "SECRET of team_sre",
        "requiredGroup": "incidents",
    }
    first = post(session_for(prepared, USER, TENANT, ["incidents", "sre"]), secret)
    assert first["summary"] == "secret digest"
    # The order of the groups does not matter for a retry.
    retry = session_for(prepared, USER, TENANT, ["sre", "incidents"])
    assert post(retry, secret) == first

    outside = post(session_for(prepared, "usr_bob", TENANT, ["sre"]), secret)
    assert outside["summary"] == "nothing to report"
    assert outside["digestId"] != first["digestId"]

    stranger = session_for(prepared, USER, "team_other", ["incidents", "sre"])
    own = post(stranger, {"source": "pager", "summary": "our own event"})
    assert own["summary"] == "other digest"
