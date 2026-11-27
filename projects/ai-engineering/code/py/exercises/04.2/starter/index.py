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
    # TODO: validate the limits, count each part once, then total and compare.
    raise NotImplementedError("Implement budget_report")
