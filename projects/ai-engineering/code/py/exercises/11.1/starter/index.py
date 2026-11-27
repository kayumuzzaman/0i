"""Exercise 11.1 · watch the packer drop things.

The packer from Lab 11 fits sources into a token budget. This exercise asks
you to add the two small pieces a real application puts around it: a way to
size the budget from a **percentage** of the window, and a way to show the drop
reasons.

YOUR TASK: implement ``budgetForPercent`` and ``dropSummary``. The signatures
and the error types are fixed by the docstrings below and by the tests; the
starter raises ``NotImplementedError`` everywhere.

The token count is the shared one from ``code/py/shared/prompts/builder.py``:
``estimateTokens(text) = ceil(utf8 bytes / 4)``. Use it; do not write a second
token counter. The TypeScript twin lives in
``code/ts/exercises/11.1/starter/index.ts`` and the two agree name for name
and value for value.
"""

from __future__ import annotations

from typing import TypedDict


class Dropped(TypedDict):
    """One source the packer did not fit, and why it did not fit."""

    #: A short name, used in the drop reasons.
    id: str
    #: Why it was dropped: "budget" or "reserve".
    reason: str


def budget_for_percent(window_tokens: object, percent: object) -> int:
    """The budget to hand the packer, in tokens.

    - ``window_tokens`` is the size of the whole context window, in tokens. It
      must be a nonnegative number: else raise ValueError.
    - ``percent`` is how much of that window the context may use: a number from
      0 to 100. A value outside that range raises ValueError.
    - The result is ``floor(window_tokens * percent / 100)``. The rounding is
      down, so the packed context never goes over the percentage.
    """
    _ = (window_tokens, percent)
    raise NotImplementedError("Implement exercise 11.1 budget_for_percent")


def drop_summary(dropped: list[Dropped]) -> list[str]:
    """The dropped sources as one short line each: ``id: reason``.

    - The sources keep the order they were given in.
    - A source with no id contributes an empty id, so the line starts with the
      reason: ``": budget"``.
    """
    _ = dropped
    raise NotImplementedError("Implement exercise 11.1 drop_summary")


# The plan's spellings, so both tracks read the same at the call site.
budgetForPercent = budget_for_percent
dropSummary = drop_summary
