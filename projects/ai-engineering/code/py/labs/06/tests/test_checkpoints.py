import importlib.util
import socket
from pathlib import Path
from typing import Any

import pytest

from bookrun.target import load

target = load("index")
compare, table = target.compare, target.table
spec = importlib.util.spec_from_file_location(
    "chapter06_recorded", Path(__file__).parents[1] / "recorded.py"
)
assert spec and spec.loader
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)

PRICES = {
    "a": {"priceIn": 1, "priceOut": 10},
    "b": {"priceIn": 2, "priceOut": 4},
    "c": {"priceIn": 0.5, "priceOut": 1},
}


def reply(**over: Any) -> dict[str, Any]:
    base = {
        "text": "billing",
        "inputTokens": 1000,
        "outputTokens": 10,
        "latencyMs": 100,
        "stopReason": "stop",
    }
    return {**base, **over}


def test_checkpoint_one_rows_follow_the_order_given_and_cost_uses_each_price():
    def call(model_id: str, _prompt: str) -> dict[str, Any]:
        return reply(
            text=f"  answer\n  from {model_id} ",
            inputTokens=1_000_000,
            outputTokens=500_000,
        )

    rows = compare("p", ["c", "a", "b"], call, PRICES)
    assert [r["model"] for r in rows] == ["c", "a", "b"]
    assert [r["ok"] for r in rows] == [True, True, True]
    assert rows[1]["costUsd"] == pytest.approx(1 + 5)  # 1M in at $1 + 0.5M out at $10
    assert rows[2]["costUsd"] == pytest.approx(2 + 2)
    assert rows[1]["text"] == "answer from a"  # trimmed, inner whitespace collapsed
    assert rows[1]["error"] is None and rows[1]["stopReason"] == "stop"


def test_checkpoint_two_a_failing_call_becomes_an_error_row():
    def call(model_id: str, _prompt: str) -> dict[str, Any]:
        if model_id == "b":
            raise RuntimeError("HTTP 429: slow down")
        return reply()

    rows = compare("p", ["a", "b", "c"], call, PRICES)
    assert [r["ok"] for r in rows] == [True, False, True]
    assert rows[1] == {
        "model": "b",
        "ok": False,
        "text": "",
        "inputTokens": 0,
        "outputTokens": 0,
        "latencyMs": 0,
        "stopReason": "error",
        "costUsd": None,
        "error": "HTTP 429: slow down",
    }


def always_ok(_model_id: str, _prompt: str) -> dict[str, Any]:
    return reply()


def test_checkpoint_two_missing_price_is_unknown_cost_and_bad_input_is_rejected():
    rows = compare("p", ["a", "zzz"], always_ok, PRICES)
    assert rows[1]["ok"] is True and rows[1]["costUsd"] is None
    assert rows[0]["costUsd"] is not None
    with pytest.raises(ValueError):
        compare("p", [], always_ok, PRICES)
    with pytest.raises(ValueError):
        compare("p", ["a", "a"], always_ok, PRICES)


def test_lab_outputs_comparison_table():
    def call(model_id: str, _prompt: str) -> dict[str, Any]:
        if model_id == "c":
            raise RuntimeError("boom")
        if model_id == "a":
            return reply(
                text="x" * 40, inputTokens=2_000_000, outputTokens=0, latencyMs=1234
            )
        return reply(
            text="ok",
            inputTokens=500_000 if model_id == "b" else 1_000_000,
            outputTokens=0,
            latencyMs=5,
        )

    rows = compare("p", ["a", "c", "b", "unpriced"], call, dict(PRICES))
    assert table(rows) == [
        ["model", "status", "latency ms", "tokens in/out", "cost USD", "answer"],
        ["b", "ok", "5", "500000/0", "1.000000", "ok"],
        ["a", "ok", "1234", "2000000/0", "2.000000", "x" * 30 + "…"],
        ["unpriced", "ok", "5", "1000000/0", "n/a", "ok"],
        ["c", "error: boom", "-", "-", "n/a", "-"],
    ]


def test_lab_handles_model_errors_in_the_recording():
    ids = ["example-small", "example-flaky"]
    rows = compare(helper.PROMPT, ids, helper.recorded_call, helper.PRICES)
    assert [r["ok"] for r in rows] == [True, False]
    assert rows[1]["error"] == "HTTP 429: rate limit reached"


def test_lab_works_with_recordings_only(monkeypatch: pytest.MonkeyPatch):
    def no_network(*_a: Any, **_k: Any) -> None:
        raise AssertionError("network forbidden")

    monkeypatch.setattr(socket, "socket", no_network)
    monkeypatch.setenv("OPENAI_API_KEY", "unused")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "unused")
    ids = ["example-small", "example-medium", "example-large", "example-flaky"]
    rows = compare(helper.PROMPT, ids, helper.recorded_call, helper.PRICES)
    assert "not model output" in helper.PROVENANCE
    assert [r["ok"] for r in rows] == [True, True, True, False]
    assert rows[0]["text"] == "billing"
    assert rows[0]["costUsd"] == pytest.approx(0.000121)
    assert rows[2]["costUsd"] == pytest.approx(0.006775)
    assert [r[0] for r in table(rows)] == ["model", *ids]
    with pytest.raises(ValueError, match="no recording"):
        helper.recorded_call("example-small", "another prompt")
    with pytest.raises(ValueError, match="no recording"):
        helper.recorded_call("gpt-anything", helper.PROMPT)
