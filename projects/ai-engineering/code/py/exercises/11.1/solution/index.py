"""Exercise 11.1 · watch the packer drop things — the reference solution.

The TypeScript twin lives in ``code/ts/exercises/11.1/solution/index.ts`` and
the two agree name for name and value for value.
"""

from __future__ import annotations

import math
from typing import TypedDict


class Dropped(TypedDict):
    """One source the packer did not fit, and why it did not fit."""

    #: A short name, used in the drop reasons.
    id: str
    #: Why it was dropped: "budget" or "reserve".
    reason: str


def budget_for_percent(window_tokens: object, percent: object) -> int:
    """The budget to hand the packer, in tokens.

    The rounding is down, so the packed context never goes over the percentage.
    """
    if isinstance(window_tokens, bool) or not isinstance(window_tokens, (int, float)):
        raise TypeError("the window must be a nonnegative number of tokens")
    if not math.isfinite(window_tokens) or window_tokens < 0:
        raise ValueError("the window must be a nonnegative number of tokens")
    if isinstance(percent, bool) or not isinstance(percent, (int, float)):
        raise TypeError("the percentage must be between 0 and 100")
    if not math.isfinite(percent) or percent < 0 or percent > 100:
        raise ValueError("the percentage must be between 0 and 100")
    return math.floor((window_tokens * percent) / 100)


def drop_summary(dropped: list[Dropped]) -> list[str]:
    """The dropped sources as one short line each: ``id: reason``."""
    return [f"{item['id']}: {item['reason']}" for item in dropped]


# The plan's spellings, so both tracks read the same at the call site.
budgetForPercent = budget_for_percent
dropSummary = drop_summary
