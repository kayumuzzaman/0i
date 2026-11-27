from collections.abc import Callable
from typing import TypedDict


class Part(TypedDict):
    name: str
    text: str


class Row(TypedDict):
    name: str
    tokens: int


class Report(TypedDict):
    rows: list[Row]
    input: int
    reserve: int
    remaining: int
    fits: bool
    largest: str | None


def _count(value: object) -> bool:
    return type(value) is int and 0 <= value <= 2**53 - 1


def budget_report(
    parts: list[Part], count: Callable[[str], int], window: int, reserve: int
) -> Report:
    """A token-budget report: how much of a context window each part of a request uses.

    `count` returns the token count of one text (in the chapter, the teaching tokenizer).
    Call it once per part. `rows` keep the input order. `input` is the sum of the rows,
    `remaining` is window - input - reserve (negative when over), and `fits` is true exactly
    when `remaining` is zero or more. `largest` names the part with the most tokens (the
    first one on a tie), or is None when there are no parts.

    Contract (the tests check exactly this): raise ValueError when the window is not a
    positive int, the reserve is not a nonnegative int (a bool is neither), a name is blank
    or repeated, or `count` returns anything but a nonnegative int. As in the TypeScript
    track, every one of those numbers must be at most 2**53 - 1 (a "safe integer").
    """
    if not _count(window) or window < 1:
        raise ValueError("window must be a positive integer")
    if not _count(reserve):
        raise ValueError("reserve must be a nonnegative integer")
    seen: set[str] = set()
    rows: list[Row] = []
    for part in parts:
        name = part["name"]
        if not name.strip() or name in seen:
            raise ValueError("each part needs a unique, nonblank name")
        seen.add(name)
        tokens = count(part["text"])
        if not _count(tokens):
            raise ValueError(f"count returned {tokens!r} for {name}")
        rows.append({"name": name, "tokens": tokens})
    total = sum(row["tokens"] for row in rows)
    remaining = window - total - reserve
    largest: Row | None = None
    for row in rows:
        if largest is None or row["tokens"] > largest["tokens"]:
            largest = row
    return {
        "rows": rows,
        "input": total,
        "reserve": reserve,
        "remaining": remaining,
        "fits": remaining >= 0,
        "largest": largest["name"] if largest else None,
    }
