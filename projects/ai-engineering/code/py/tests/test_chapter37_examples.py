"""Tests for Chapter 37 examples (Python track)."""

from __future__ import annotations

import hashlib
import hmac
import importlib.util
import json
import subprocess
import sys
import urllib.parse
from pathlib import Path
from types import ModuleType

import pytest

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "37"
TS_DIR = Path(__file__).resolve().parents[2] / "ts" / "examples" / "37"


def _load(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(f"ex37_{name}", EXAMPLES_DIR / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("name", ["stream_server", "channel_adapter"])
def test_example_matches_recording_and_ts_track(name: str) -> None:
    recorded = (EXAMPLES_DIR / f"{name}.txt").read_text(encoding="utf-8")
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / f"{name}.py")],
        capture_output=True, text=True, check=True, timeout=30, cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout == recorded
    assert recorded == (TS_DIR / f"{name}.txt").read_text(encoding="utf-8")


def test_slack_signature_and_window() -> None:
    ca = _load("channel_adapter")
    sig = "v0=" + hmac.new(b"s3cret", b"v0:1000:a=1", hashlib.sha256).hexdigest()
    assert ca.verify_slack("s3cret", "1000", "a=1", sig, 1010) == "valid"
    assert ca.verify_slack("s3cret", "1000", "a=2", sig, 1010) == "bad signature"
    assert ca.verify_slack("s3cret", "1000", "a=1", sig, 1301).startswith("stale")
    # Headers from a stranger: refused, not an exception.
    assert ca.verify_slack("s3cret", "1000", "a=1", "v0=" + "é" * 64, 1010) == "bad signature"
    for bad in ("", "soon", "1e3", "-1000", "9" * 5000):
        assert ca.verify_slack("s3cret", bad, "a=1", sig, 1010) == "bad timestamp"


def test_a_bad_last_event_id_means_from_the_start() -> None:
    mod = _load("stream_server")
    assert [mod.resume_after(h, 15) for h in ("5", "15")] == [5, 15]
    assert [mod.resume_after(h, 15) for h in (None, "", "0", "abc", "-1", "1.5", "16", "9" * 5000)] == [0] * 8


def test_retried_event_is_dropped_and_click_is_checked() -> None:
    ca = _load("channel_adapter")
    body = {"event_id": "EvTEST", "event": {"channel": "C1", "user": "U1", "ts": "1.0", "text": "<@U0BOT> hi"}}
    assert ca.on_event({}, body)["note"] == "queued EvTEST"
    assert ca.on_event({"x-slack-retry-num": "2"}, body)["note"] == "duplicate EvTEST (retry 2), dropped"

    def click(user: str, action: str) -> str:
        return urllib.parse.urlencode({"payload": json.dumps({"user": {"id": user}, "actions": [{"action_id": action, "value": "appr_9"}]})})

    assert ca.on_interaction(click("U2", "deny"), {"U2"}) == {"approvalId": "appr_9", "decision": "denied", "by": "U2"}
    assert ca.on_interaction(click("U3", "approve"), {"U2"})["decision"] == "refused: not an approver"


def test_two_quick_approvals_issue_one_refund() -> None:
    import http.client
    import threading
    from http.server import ThreadingHTTPServer

    mod = _load("stream_server")
    server = ThreadingHTTPServer(("127.0.0.1", 0), mod.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        for n in range(40):
            turn_id = f"race-{n}"
            mod.start_turn(turn_id)
            together = threading.Barrier(2)
            statuses: list[int] = []

            def approve(turn_id: str = turn_id, together: threading.Barrier = together, statuses: list[int] = statuses) -> None:
                conn = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=10)
                together.wait()
                conn.request("POST", f"/turns/{turn_id}/approvals/appr_1", body='{"approved":true,"note":""}')
                statuses.append(conn.getresponse().status)
                conn.close()

            pair = [threading.Thread(target=approve) for _ in range(2)]
            for thread in pair:
                thread.start()
            for thread in pair:
                thread.join(timeout=10)
            turn = mod.TURNS[turn_id]
            with turn.changed:
                assert turn.changed.wait_for(lambda turn=turn: turn.done, timeout=10)
            refunds = [e for e in turn.events if e.get("toolCallId") == "call_2" and e["type"] == "tool-output-available"]
            assert len(refunds) == 1, f"turn {n}"
            assert sorted(statuses) == [204, 404]
    finally:
        server.shutdown()
