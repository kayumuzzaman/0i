"""Exercise 11.1's tests, the Python twin of the TypeScript ones."""

from __future__ import annotations

import math
from typing import Any

import pytest

from bookrun.target import load

solution = load("index")
budget_for_percent = solution.budget_for_percent
drop_summary = solution.drop_summary


def test_multiplies_the_window_by_the_percentage() -> None:
    assert budget_for_percent(200, 50) == 100
    assert budget_for_percent(8000, 25) == 2000
    assert budget_for_percent(200, 100) == 200
    assert budget_for_percent(200, 0) == 0


def test_rounds_down_so_the_context_never_goes_over_the_percentage() -> None:
    # 200 * 29% is 58 exactly; 101 * 29% is 29.29, which rounds down to 29.
    assert budget_for_percent(200, 29) == 58
    assert budget_for_percent(101, 29) == 29
    assert budget_for_percent(999, 1) == 9


def test_rejects_a_percentage_outside_zero_to_one_hundred() -> None:
    for percent in (-1, 101, math.nan, math.inf):
        with pytest.raises(ValueError):
            budget_for_percent(200, percent)


def test_rejects_a_negative_window() -> None:
    for window in (-1, math.nan):
        with pytest.raises(ValueError):
            budget_for_percent(window, 50)


def test_gives_the_packer_a_budget_it_can_respect() -> None:
    # The three sources cost 31 (system) + 6 + 11 + 12 = 60 tokens.
    # At a budget of 50 the document does not fit, so the packer drops it.
    budget = budget_for_percent(200, 25)
    assert budget == 50
    assert 31 + 6 + 11 <= budget
    assert 31 + 6 + 11 + 12 > budget


def test_names_the_reason_of_every_dropped_source_in_order() -> None:
    dropped: list[dict[str, Any]] = [
        {"id": "doc", "reason": "budget"},
        {"id": "history", "reason": "reserve"},
    ]
    assert drop_summary(dropped) == ["doc: budget", "history: reserve"]


def test_is_empty_when_nothing_was_dropped() -> None:
    assert drop_summary([]) == []


def test_keeps_an_empty_id_as_an_empty_id() -> None:
    assert drop_summary([{"id": "", "reason": "budget"}]) == [": budget"]
