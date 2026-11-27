import json
from collections.abc import Callable
from typing import TypedDict, cast


class Completion(TypedDict):
    text: str
    reason: str


class Answer(TypedDict):
    answer: str
    sources: list[str]


def parse_answer(text: str) -> Answer:
    value: object = json.loads(text)
    if not isinstance(value, dict):
        raise ValueError("schema")  # noqa: TRY004 - the contract is ValueError
    item = cast(dict[str, object], value)
    answer, sources = item.get("answer"), item.get("sources")
    if (
        set(item) != {"answer", "sources"}
        or not isinstance(answer, str)
        or not answer.strip()
        or not isinstance(sources, list)
        or not sources
    ):
        raise ValueError("schema")
    source_items = cast(list[object], sources)
    if any(not isinstance(s, str) or not s.strip() for s in source_items):
        raise ValueError("schema")
    return {"answer": answer, "sources": cast(list[str], sources)}


def recover(
    complete: Callable[[int], Completion], initial: int, ceiling: int
) -> Answer:
    """Retry only a length stop, once, from the original prompt."""
    if (
        any(type(n) is not int or not 0 < n <= 2**53 - 1 for n in [initial, ceiling])
        or initial > ceiling
    ):
        raise ValueError("invalid budget")
    limit = initial
    for attempt in range(2):
        response = complete(limit)
        if response["reason"] == "stop":
            return parse_answer(response["text"])
        if response["reason"] != "length":
            raise ValueError(f"not complete: {response['reason']}")
        if attempt == 1 or limit == ceiling:
            raise ValueError("truncated: budget exhausted")
        limit = min(limit * 2, ceiling)
    raise AssertionError("unreachable")
