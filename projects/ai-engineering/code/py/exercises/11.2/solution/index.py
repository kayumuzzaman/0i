"""Exercise 11.2 · a forgetting rule — the reference solution.

The TypeScript twin lives in ``code/ts/exercises/11.2/solution/index.ts`` and
the two agree name for name and value for value.
"""

from __future__ import annotations

import math
import re
from datetime import date
from typing import TypedDict

#: An ISO date, as ``YYYY-MM-DD``.
ISO_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")


class Memory(TypedDict):
    """One remembered fact."""

    id: str
    userId: str
    text: str
    kind: str
    createdAt: str


class AgedOut(TypedDict):
    """A fact that matched but was aged out by the forgetting rule."""

    id: str
    text: str
    reason: str


class RecallResult(TypedDict):
    """What the recall gives back."""

    memories: list[Memory]
    agedOut: list[AgedOut]


def _parse_date(value: object) -> date:
    """An ISO date. A day that does not exist, such as 31 February, is not one."""
    match = ISO_DATE.match(value) if isinstance(value, str) else None
    if match is None:
        raise ValueError(f"not an ISO date: {value}")
    try:
        return date(*(int(part) for part in match.groups()))
    except ValueError:
        raise ValueError(f"not an ISO date: {value}") from None


def days_between(earlier: str, later: str) -> int:
    """The number of days between two ISO dates, ``later`` minus ``earlier``.

    Negative when ``later`` comes first.
    """
    return (_parse_date(later) - _parse_date(earlier)).days


def _words(text: object) -> list[str]:
    """The words of a text: lowercased, without the characters that are not
    letters or digits."""
    if not isinstance(text, str):
        return []
    out: list[str] = []
    current: list[str] = []
    for character in text.lower():
        if character.isalnum():
            current.append(character)
        elif current:
            out.append("".join(current))
            current = []
    if current:
        out.append("".join(current))
    return out


def recall_with_aging(
    memories: list[Memory],
    userId: str,
    query: str,
    today: str,
    maxAgeDays: object,
) -> RecallResult:
    """Recall the facts about a user that match a query, and age the old ones out."""
    if isinstance(maxAgeDays, bool) or not isinstance(maxAgeDays, (int, float)):
        raise TypeError("the maximum age must be a nonnegative number of days")
    if not math.isfinite(maxAgeDays) or maxAgeDays < 0:
        raise ValueError("the maximum age must be a nonnegative number of days")
    wanted = _words(query)
    matching = [
        memory
        for memory in memories
        if memory["userId"] == userId
        and all(word in _words(memory["text"]) for word in wanted)
    ]
    kept: list[Memory] = []
    aged_out: list[AgedOut] = []
    for memory in matching:
        age = days_between(memory["createdAt"], today)
        if age > maxAgeDays:
            aged_out.append(
                {
                    "id": memory["id"],
                    "text": memory["text"],
                    "reason": f"older than {maxAgeDays} days",
                }
            )
            continue
        kept.append(memory)
    # Newest first; within one date, the later one remembered first.
    kept.reverse()
    kept.sort(key=lambda memory: memory["createdAt"], reverse=True)
    return {"memories": kept, "agedOut": aged_out}


# The plan's spellings, so both tracks read the same at the call site.
daysBetween = days_between
recallWithAging = recall_with_aging
