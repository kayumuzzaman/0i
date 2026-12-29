"""Exercise 11.2's tests, the Python twin of the TypeScript ones."""

from __future__ import annotations

import math
from typing import Any

import pytest

from bookrun.target import load

solution = load("index")
days_between = solution.days_between
recall_with_aging = solution.recall_with_aging

TODAY = "2026-11-21"

#: EXAMPLE facts, dated so the ageing rule has something to act on.
MEMORIES: list[dict[str, Any]] = [
    {
        "id": "mem-1",
        "userId": "sam",
        "text": "Prefers dark mode.",
        "kind": "semantic",
        "createdAt": "2026-11-21",
    },
    {
        "id": "mem-2",
        "userId": "sam",
        "text": "Deploys on Fridays.",
        "kind": "procedural",
        "createdAt": "2026-11-11",
    },
    {
        "id": "mem-3",
        "userId": "sam",
        "text": "Used the old cache layout.",
        "kind": "episodic",
        "createdAt": "2026-08-01",
    },
    {
        "id": "mem-4",
        "userId": "alex",
        "text": "Prefers dark mode.",
        "kind": "semantic",
        "createdAt": "2026-11-20",
    },
]


def test_counts_the_days_in_a_month() -> None:
    assert days_between("2026-11-01", "2026-11-21") == 20
    assert days_between("2026-11-21", "2026-11-22") == 1
    assert days_between("2026-11-21", "2026-11-21") == 0


def test_counts_the_days_across_a_month_boundary() -> None:
    assert days_between("2026-10-31", "2026-11-01") == 1
    assert days_between("2026-01-31", "2026-02-01") == 1
    assert days_between("2026-12-31", "2027-01-01") == 1


def test_counts_the_days_across_a_year_boundary() -> None:
    assert days_between("2025-12-31", "2026-01-01") == 1
    # A fact dated tomorrow is one day in the future, not a year old.
    assert days_between("2027-01-01", "2026-12-31") == -1
    assert days_between("2028-03-01", "2024-03-01") == -1461
    assert days_between("2026-01-01", "2026-12-31") == 364
    assert days_between("2026-01-01", "2027-01-01") == 365


def test_knows_about_leap_years() -> None:
    # 2024 is a leap year; 2026 is not.
    assert days_between("2024-02-28", "2024-03-01") == 2
    assert days_between("2026-02-28", "2026-03-01") == 1
    assert days_between("2026-01-01", "2027-01-01") == 365
    # 1900 was not a leap year; 2000 was.
    assert days_between("1900-02-28", "1900-03-01") == 1
    assert days_between("2000-02-28", "2000-03-01") == 2


def test_counts_backwards_when_the_dates_are_the_other_way_round() -> None:
    assert days_between("2026-11-21", "2026-11-01") == -20


def test_rejects_a_date_that_is_not_in_the_iso_form() -> None:
    for bad in ("2026-1-1", "21-11-2026", "2026/11/21", "today", ""):
        with pytest.raises(ValueError):
            days_between(bad, TODAY)
        with pytest.raises(ValueError):
            days_between(TODAY, bad)


def test_returns_the_facts_that_are_still_in_date() -> None:
    result = recall_with_aging(MEMORIES, "sam", "dark", TODAY, 30)
    assert [m["id"] for m in result["memories"]] == ["mem-1"]
    assert result["agedOut"] == []


def test_ages_out_the_facts_that_are_too_old_and_says_why() -> None:
    # mem-3 was created on 2026-08-01, which is 112 days before 2026-11-21.
    result = recall_with_aging(MEMORIES, "sam", "cache", TODAY, 30)
    assert result["memories"] == []
    assert result["agedOut"] == [
        {
            "id": "mem-3",
            "text": "Used the old cache layout.",
            "reason": "older than 30 days",
        }
    ]


def test_keeps_a_fact_that_is_exactly_max_age_days_old() -> None:
    # mem-2 was created on 2026-11-11, which is exactly 10 days before.
    result = recall_with_aging(MEMORIES, "sam", "deploys", TODAY, 10)
    assert [m["id"] for m in result["memories"]] == ["mem-2"]
    assert result["agedOut"] == []


def test_ages_out_a_fact_one_day_past_the_limit() -> None:
    result = recall_with_aging(MEMORIES, "sam", "deploys", TODAY, 9)
    assert result["memories"] == []
    assert [a["id"] for a in result["agedOut"]] == ["mem-2"]
    assert result["agedOut"][0]["reason"] == "older than 9 days"


def test_matches_the_query_word_by_word_as_lab_11_does() -> None:
    result = recall_with_aging(MEMORIES, "sam", "fridays", TODAY, 30)
    assert [m["id"] for m in result["memories"]] == ["mem-2"]
    # "dark mode" needs both words, and mem-1 has both.
    both = recall_with_aging(MEMORIES, "sam", "dark mode", TODAY, 30)
    assert [m["id"] for m in both["memories"]] == ["mem-1"]
    # "dark fridays" needs both words, and no fact has both.
    neither = recall_with_aging(MEMORIES, "sam", "dark fridays", TODAY, 30)
    assert neither["memories"] == []


def test_recalls_every_fact_for_the_user_when_the_query_is_empty() -> None:
    result = recall_with_aging(MEMORIES, "sam", "", TODAY, 30)
    assert [m["id"] for m in result["memories"]] == ["mem-1", "mem-2"]
    assert [a["id"] for a in result["agedOut"]] == ["mem-3"]


def test_never_returns_another_users_facts() -> None:
    result = recall_with_aging(MEMORIES, "alex", "", TODAY, 30)
    assert [m["id"] for m in result["memories"]] == ["mem-4"]


def test_does_not_delete_the_fact_it_aged_out() -> None:
    # The rule only changes what a recall returns; the store still holds it.
    recall_with_aging(MEMORIES, "sam", "cache", TODAY, 30)
    assert "mem-3" in [m["id"] for m in MEMORIES]


def test_rejects_a_negative_maximum_age() -> None:
    for max_age in (-1, math.nan):
        with pytest.raises(ValueError):
            recall_with_aging(MEMORIES, "sam", "", TODAY, max_age)
