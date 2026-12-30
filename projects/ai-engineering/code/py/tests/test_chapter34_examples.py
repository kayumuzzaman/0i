"""Tests for Chapter 34 examples (Python track). The TypeScript twin is in code/ts/examples/34/."""

from __future__ import annotations

import importlib.util
import math
import subprocess
import sys
from pathlib import Path
from types import ModuleType

import pytest

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES_DIR = ROOT / "examples" / "34"


def _load(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        f"chapter34_{name}", EXAMPLES_DIR / f"{name}.py"
    )
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules[f"chapter34_{name}"] = mod
    spec.loader.exec_module(mod)
    return mod


def _recorded(name: str, lang: str = "py") -> str:
    base = ROOT if lang == "py" else ROOT.parent / "ts"
    return (base / "examples" / "34" / f"{name}.txt").read_text(encoding="utf-8")


@pytest.mark.parametrize(
    ("txt", "file", "section"),
    [
        ("cost", "cost", None),
        ("caching-key", "caching", "key"),
        ("caching-prefix", "caching", "prefix"),
        ("latency-percentiles", "latency", "percentiles"),
        ("latency-budget", "latency", "budget"),
        ("latency-capacity", "latency", "capacity"),
        ("reliability-retry", "reliability", "retry"),
        ("reliability-breaker", "reliability", "breaker"),
        ("reliability-fallback", "reliability", "fallback"),
    ],
)
def test_recorded_output_and_track_parity(
    txt: str, file: str, section: str | None
) -> None:
    args = [
        sys.executable,
        str(EXAMPLES_DIR / f"{file}.py"),
        *([section] if section else []),
    ]
    result = subprocess.run(
        args, capture_output=True, text=True, timeout=20, check=True, cwd=ROOT
    )
    assert not result.stderr
    assert result.stdout == _recorded(txt)
    assert _recorded(txt) == _recorded(txt, "ts")


def test_the_groups_a_b_and_one_group_called_a_comma_b_have_their_own_keys() -> None:
    key = _load("caching").answer_cache_key
    assert key("x", "t", ["a", "b"], "m", "p") != key("x", "t", ["a,b"], "m", "p")


def test_prices_and_caches() -> None:
    cost = _load("cost")
    u = cost.Usage(5000, 1500, 350)
    assert math.isclose(cost.request_cost(u, cost.PRICES["sonnet"], "none"), 0.0165)
    assert math.isclose(cost.request_cost(u, cost.PRICES["sonnet"], "hit"), 0.007)
    assert math.isclose(
        cost.request_cost(u, cost.PRICES["sonnet"], "none", batch=True), 0.00825
    )
    caching = _load("caching")
    key = caching.answer_cache_key
    assert key("x", "t", ["a", "b"], "m", "v1") == key("x", "t", ["b", "a"], "m", "v1")
    assert key("x", "t", ["a", "b"], "m", "v1") != key("x", "t", ["a"], "m", "v1")
    assert caching.simulate(caching.layout_a, 60, 20)[0] == 0
    assert caching.simulate(caching.layout_b, 60, 20)[0] == 19
    assert caching.simulate(caching.layout_b, 400, 20)[0] == 0


def test_percentiles_retries_breaker_and_idempotency() -> None:
    lat = _load("latency")
    assert lat.percentile(list(range(1, 11)), 95) == 10
    assert lat.percentile(list(range(1, 11)), 50) == 5
    rel = _load("reliability")
    assert rel.retryable(529) and not rel.retryable(400)
    p = rel.ScriptedProvider("p", [rel.Outcome(400, 10)])
    policy = rel.RetryPolicy(4, 500, 8000, 5000, 15000)
    assert rel.call_with_retries(p, policy, lat.mulberry32(1), []) is False
    assert p.calls == 1
    br = rel.CircuitBreaker(2, 1000)
    br.failure(0)
    br.failure(10)
    assert br.state == "OPEN"
    assert not br.allow(500)
    assert br.allow(1010)
    assert not br.allow(1011)  # only one probe in flight
    mail = rel.EmailService()
    assert mail.send("x", "k") == mail.send("x", "k")
    assert mail.sent == 1


def test_a_bad_request_goes_back_to_the_caller_and_leaves_the_breaker_closed() -> None:
    rel = _load("reliability")
    breaker = rel.CircuitBreaker(3, 1000)
    primary = rel.ScriptedProvider("a", [rel.Outcome(400, 50)] * 5 + [rel.Outcome(200, 700)])
    fallback = rel.ScriptedProvider("b", [rel.Outcome(200, 450)])
    for t in range(5):
        assert "400" in rel.serve(t, breaker, primary, fallback)
    assert breaker.state == "CLOSED"
    assert fallback.calls == 0
    assert rel.serve(6, breaker, primary, fallback) == "a (700ms)"
