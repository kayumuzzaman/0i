"""Exercise 11.2 · a forgetting rule — the reference solution.

The TypeScript twin lives in ``code/ts/exercises/11.2/solution/index.ts`` and
the two agree name for name and value for value.
"""

from __future__ import annotations

import math
import re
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


def _parse_date(value: object) -> tuple[int, int, int]:
    """An ISO date as the year, the month and the day."""
    match = ISO_DATE.match(value) if isinstance(value, str) else None
    if match is None:
        raise ValueError(f"not an ISO date: {value}")
    year, month, day = (int(part) for part in match.groups())
    if month < 1 or month > 12 or day < 1 or day > 31:
        raise ValueError(f"not an ISO date: {value}")
    return year, month, day


def _is_leap(year: int) -> bool:
    """Whether a year is a leap year in the Gregorian calendar."""
    if year % 4 != 0:
        return False
    if year % 100 != 0:
        return True
    return year % 400 == 0


def days_between(earlier: str, later: str) -> int:
    """The number of days between two ISO dates, ``later`` minus ``earlier``.

    The arithmetic is the one everybody writes by hand: count the days from the
    start of the year, take the difference, and add one year for every leap
    year in between.
    """
    from_year, from_month, from_day = _parse_date(earlier)
    to_year, to_month, to_day = _parse_date(later)

    def day_of_year(year: int, month: int, day: int) -> int:
        lengths = [31, 29 if _is_leap(year) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
        total = day - 1
        for index in range(month - 1):
            total += lengths[index]
        return total

    total = day_of_year(to_year, to_month, to_day) - day_of_year(
        from_year, from_month, from_day
    )
    for year in range(from_year, to_year):
        total += 366 if _is_leap(year) else 365
    return total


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
