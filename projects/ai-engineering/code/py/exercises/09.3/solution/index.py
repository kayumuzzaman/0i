import math
from collections.abc import Callable
from typing import TypedDict


class Reply(TypedDict):
    text: str
    eval_count: int
    eval_duration_ns: float


Chat = Callable[[str, str], Reply]


class Case(TypedDict):
    prompt: str
    expect: str


class Row(TypedDict):
    tag: str
    accuracy: float
    tokens_per_second: float


def _blank(value: object) -> bool:
    return not isinstance(value, str) or value.strip() == ""


def benchmark(tags: list[str], cases: list[Case], chat: Chat) -> list[Row]:
    if not tags or any(_blank(t) for t in tags):
        raise ValueError("tags must be nonblank strings")
    if len(set(tags)) != len(tags):
        raise ValueError("tags must be unique")
    if not cases or any(_blank(c["prompt"]) or _blank(c["expect"]) for c in cases):
        raise ValueError("every case needs a prompt and an expected answer")
    rows: list[Row] = []
    for tag in tags:
        correct = 0
        tokens = 0
        nanoseconds = 0.0
        for case in cases:
            reply = chat(tag, case["prompt"])
            count = reply["eval_count"]
            if type(count) is not int or count < 0:
                raise ValueError(f"{tag}: eval_count must be a nonnegative integer")
            duration = reply["eval_duration_ns"]
            if isinstance(duration, bool) or not math.isfinite(duration) or duration <= 0:
                raise ValueError(f"{tag}: eval_duration_ns must be positive")
            if case["expect"].strip().lower() in reply["text"].lower():
                correct += 1
            tokens += count
            nanoseconds += duration
        rows.append(
            {
                "tag": tag,
                "accuracy": correct / len(cases),
                "tokens_per_second": tokens / (nanoseconds / 1e9),
            }
        )
    return rows
