"""Chapter 35's recorded examples. The TypeScript twin is in ``code/ts/examples/35/``."""

from __future__ import annotations

import http.client
import runpy
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "examples" / "35"
NAMES = [
    "config_check",
    "release_gate",
    "deployment_operations",
    "outage_fallback",
    "regression_monitor",
    "health_server",
]


def run(name: str) -> str:
    return subprocess.run(
        [sys.executable, str(EXAMPLES / f"{name}.py")],
        capture_output=True,
        text=True,
        check=True,
        timeout=60,
        cwd=ROOT,
    ).stdout


@pytest.mark.parametrize("name", NAMES)
def test_example_matches_its_recording_and_the_typescript_track(name: str) -> None:
    expected = (EXAMPLES / f"{name}.txt").read_text(encoding="utf-8")
    assert run(name) == expected
    assert expected == (ROOT.parent / "ts" / "examples" / "35" / f"{name}.txt").read_text(
        encoding="utf-8"
    )


def test_the_release_id_ignores_the_secret_and_the_timeout() -> None:
    mod = runpy.run_path(str(EXAMPLES / "config_check.py"))
    env = {
        "LLM_PROVIDER": "openai",
        "LLM_MODEL_ID": "gpt-example-2026-01-01",
        "PROMPT_VERSION": "v1.0.0",
        "LLM_TEMPERATURE": "0",
        "LLM_MAX_TOKENS": "256",
        "LLM_TIMEOUT_MS": "5000",
        "LLM_API_KEY": "sk-EXAMPLEaaaaaaaa",
    }
    a, _ = mod["load_config"](env)
    b, _ = mod["load_config"]({**env, "LLM_API_KEY": "sk-EXAMPLEbbbbbbbb", "LLM_TIMEOUT_MS": "9000"})
    c, _ = mod["load_config"]({**env, "LLM_TEMPERATURE": "0.5"})
    assert a.release_id() == b.release_id() != c.release_id()
    assert "sk-EXAMPLEaaaaaaaa" not in mod["redact"](f"key={a.api_key}", [a.api_key])


def test_the_gate_holds_a_slice_regression_even_when_the_total_improves() -> None:
    mod = runpy.run_path(str(EXAMPLES / "release_gate.py"))
    run_ = mod["EvalRun"]
    base = run_("b", {"x": "P" * 30 + "F" * 4, "y": "P" * 6}, [100] * 40, 1.0)
    cand = run_("c", {"x": "P" * 34, "y": "PPPFFF"}, [100] * 40, 1.0)
    reasons = mod["gate"](base, cand, mod["GatePolicy"]())
    assert reasons == ["slice y dropped 50.0 points"]
    assert mod["sign_test"](0, 0) == 1.0
    assert round(mod["sign_test"](10, 2), 4) == 0.0386


def test_the_canary_never_sends_a_tenant_where_its_policy_forbids() -> None:
    mod = runpy.run_path(str(EXAMPLES / "deployment_operations.py"))
    release, tenant = mod["Release"], mod["Tenant"]
    base = release("v1", ("eu",), True, 0.0)
    cand = release("v2", ("eu",), False, 0.0)
    rollout = mod["Rollout"](base, cand)
    rollout.stage = 4  # 100%
    assert rollout.choose("anyone", tenant("t", "eu", True)) is base
    assert rollout.choose("anyone", tenant("t", "eu", False)) is cand
    assert rollout.choose("anyone", tenant("t", "us", False)) is None


def test_the_breaker_stops_calling_a_dead_provider() -> None:
    mod = runpy.run_path(str(EXAMPLES / "outage_fallback.py"))
    dead = mod["Provider"]("p", [(0.0, 1000.0)], 1.0)
    breaker = mod["Breaker"]()
    rng = mod["Rng"](1)
    for n in range(20):
        mod["call_with_retries"](dead, n * 2.0, rng, breaker)
    assert breaker.state == "OPEN"
    # five failed attempts open it; one probe after the 30 s cooldown fails again
    assert dead.calls == 6


def test_after_the_cooldown_the_breaker_lets_one_probe_through() -> None:
    breaker = runpy.run_path(str(EXAMPLES / "outage_fallback.py"))["Breaker"](1, 30.0)
    breaker.failure(0.0)
    assert [breaker.allow(31.0) for _ in range(4)] == [True, False, False, False]
    breaker.failure(32.0)
    assert [breaker.allow(63.0) for _ in range(2)] == [True, False]
    breaker.success(64.0)
    assert [breaker.allow(65.0) for _ in range(2)] == [True, True]


def test_health_server_finishes_requests_in_flight_before_it_exits() -> None:
    mod = runpy.run_path(str(EXAMPLES / "health_server.py"))
    started, done = threading.Event(), threading.Event()

    class Slow(mod["Handler"]):
        def do_GET(self) -> None:
            started.set()
            time.sleep(1)  # longer than shutdown() needs
            done.set()

    server = mod["DrainingServer"](("127.0.0.1", 0), Slow)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    conn = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=5)
    conn.request("GET", "/")
    assert started.wait(5)
    server.shutdown()
    server.server_close()  # must wait for the request that is still running
    assert done.is_set()
    conn.close()
