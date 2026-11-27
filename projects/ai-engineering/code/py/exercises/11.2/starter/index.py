"""Exercise 11.2 · a forgetting rule.

A memory that is never forgotten is a liability: the user asked you to stop
remembering something, or the fact is simply out of date. This exercise adds
the second half of memory management: an **ageing rule**.

YOUR TASK: implement ``recallWithAging``. The signatures and the error types
are fixed by the docstrings below and by the tests; the starter raises
``NotImplementedError`` everywhere.

The rule is deliberately simple and deliberately honest: a fact older than
``maxAgeDays`` is not returned in ``memories``; it is reported in ``agedOut``
with the reason ``"older than N days"``. Nothing is deleted — the fact is still
in the store, and a later ``forget`` still removes it.

The TypeScript twin lives in ``code/ts/exercises/11.2/starter/index.ts`` and
the two agree name for name and value for value.
"""

from __future__ import annotations

from typing import TypedDict


class Memory(TypedDict):
    """One remembered fact."""

    #: The fact's identifier.
    id: str
    #: Who the fact is about.
    userId: str
    #: The fact itself, as one sentence.
    text: str
    #: Which kind of memory it is.
    kind: str
    #: When the fact was remembered, as an ISO date such as "2026-11-21".
    createdAt: str


class AgedOut(TypedDict):
    """A fact that matched but was aged out by the forgetting rule."""

    #: The fact's identifier.
    id: str
    #: The fact itself.
    text: str
    #: Why it was aged out.
    reason: str


class RecallResult(TypedDict):
    """What the recall gives back."""

    #: The facts that matched and are still in date, newest first.
    memories: list[Memory]
    #: The facts that matched but were aged out, with the reason.
    agedOut: list[AgedOut]


def days_between(earlier: str, later: str) -> int:
    """The number of days between two ISO dates, ``later`` minus ``earlier``.

    - Both dates are ``YYYY-MM-DD``. A date that is not in that form raises
      ValueError.
    - The result is negative when ``later`` is before ``earlier``.
    """
    _ = (earlier, later)
    raise NotImplementedError("Implement exercise 11.2 days_between")


def recall_with_aging(
    memories: list[Memory],
    userId: str,
    query: str,
    today: str,
    maxAgeDays: float,
) -> RecallResult:
    """Recall the facts about a user that match a query, and age the old ones out.

    - The matching rule is Lab 11's: the query and the fact are compared word
      by word; both are lowercased, every character that is not a letter or a
      digit is removed, and the fact matches when every word of the query is one
      of the fact's words, in any order.
    - An empty query matches every fact for the user.
    - ``maxAgeDays`` is how many days a fact may be old. It must be a
      nonnegative number: else raise ValueError.
    - A matching fact whose ``createdAt`` is **more than** ``maxAgeDays`` old
      (measured from ``today``) goes into ``agedOut``, not into ``memories``.
      The reason is ``"older than N days"``, where N is ``maxAgeDays``.
    - A fact exactly ``maxAgeDays`` old is still in date.
    - The facts in ``memories`` come back newest first. The facts in ``agedOut``
      keep the order they were remembered in.
    """
    _ = (memories, userId, query, today, maxAgeDays)
    raise NotImplementedError("Implement exercise 11.2 recall_with_aging")


# The plan's spellings, so both tracks read the same at the call site.
daysBetween = days_between
recallWithAging = recall_with_aging
