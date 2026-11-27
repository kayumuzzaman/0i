from typing import Any
from unittest.mock import Mock

import pytest

from bookrun.target import load

benchmark = load("index").benchmark

# EXAMPLE replies: fake models, not measurements.
CASES = [
    {"prompt": "Capital of France?", "expect": "Paris"},
    {"prompt": "2 + 2?", "expect": " 4 "},
]
SCRIPT = {
    "m:big": {"Capital of France?": "It is PARIS.", "2 + 2?": "The answer is 4."},
    "m:small": {"Capital of France?": "Lyon, I think.", "2 + 2?": "4"},
}


def fake(tag: str, prompt: str) -> dict[str, Any]:
    fast = tag == "m:small"
    return {"text": SCRIPT[tag][prompt], "eval_count": 10, "eval_duration_ns": 100_000_000 if fast else 250_000_000}


def test_accuracy_is_case_insensitive_and_speed_comes_from_totals():
    rows = benchmark(["m:big", "m:small"], CASES, fake)
    assert rows == [
        {"tag": "m:big", "accuracy": 1, "tokens_per_second": pytest.approx(40)},
        {"tag": "m:small", "accuracy": 0.5, "tokens_per_second": pytest.approx(100)},
    ]


def test_speed_is_weighted_by_tokens():
    def chat(tag: str, prompt: str) -> dict[str, Any]:
        return {"text": "x", "eval_count": 10 if prompt == "a" else 90, "eval_duration_ns": 1_000_000_000}

    rows = benchmark(["t"], [{"prompt": "a", "expect": "x"}, {"prompt": "b", "expect": "x"}], chat)
    assert rows[0]["tokens_per_second"] == pytest.approx(50)


def test_calls_are_sequential_and_in_order():
    chat = Mock(return_value={"text": "Paris 4", "eval_count": 1, "eval_duration_ns": 1})
    benchmark(["m:small", "m:big"], CASES, chat)
    assert [c.args for c in chat.call_args_list] == [
        ("m:small", "Capital of France?"),
        ("m:small", "2 + 2?"),
        ("m:big", "Capital of France?"),
        ("m:big", "2 + 2?"),
    ]


def test_validates_before_any_call():
    chat = Mock()
    for tags, cases in (
        ([], CASES),
        (["a", "a"], CASES),
        (["a", " "], CASES),
        (["a"], []),
        (["a"], [{"prompt": "", "expect": "x"}]),
        (["a"], [{"prompt": "p", "expect": "  "}]),
    ):
        with pytest.raises(ValueError):
            benchmark(tags, cases, chat)
    chat.assert_not_called()


def test_unusable_timing_data_names_the_tag():
    for bad in (
        {"text": "Paris", "eval_count": -1, "eval_duration_ns": 5},
        {"text": "Paris", "eval_count": 1.5, "eval_duration_ns": 5},
        {"text": "Paris", "eval_count": True, "eval_duration_ns": 5},
        {"text": "Paris", "eval_count": 1, "eval_duration_ns": 0},
        {"text": "Paris", "eval_count": 1, "eval_duration_ns": float("nan")},
        {"text": "Paris", "eval_count": 1, "eval_duration_ns": float("inf")},
    ):
        with pytest.raises(ValueError, match="tag-x"):
            benchmark(["tag-x"], [CASES[0]], Mock(return_value=bad))


def test_first_failure_stops_the_run_and_passes_through():
    failure = RuntimeError("model not pulled")

    def chat(tag: str, prompt: str) -> dict[str, Any]:
        calls.append(tag)
        if tag == "b":
            raise failure
        return {"text": "Paris 4", "eval_count": 1, "eval_duration_ns": 1}

    calls: list[str] = []
    with pytest.raises(RuntimeError) as caught:
        benchmark(["a", "b", "c"], CASES, chat)
    assert caught.value is failure
    assert calls == ["a", "a", "b"]
