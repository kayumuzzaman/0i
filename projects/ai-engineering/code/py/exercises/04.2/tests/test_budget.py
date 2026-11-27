from unittest.mock import Mock

import pytest

from bookrun.target import load

budget_report = load("index").budget_report


def words(text: str) -> int:
    """A stand-in counter for the tests: one token per whitespace-separated word."""
    return len(text.split())


PARTS = [
    {"name": "instructions", "text": "You answer questions about the docs."},
    {"name": "history", "text": "one two three"},
    {"name": "documents", "text": "a b c d e f g h"},
]


def test_counts_each_part_in_order():
    assert budget_report(PARTS, words, 30, 5) == {
        "rows": [
            {"name": "instructions", "tokens": 6},
            {"name": "history", "tokens": 3},
            {"name": "documents", "tokens": 8},
        ],
        "input": 17,
        "reserve": 5,
        "remaining": 8,
        "fits": True,
        "largest": "documents",
    }


def test_deficit_and_exact_fit():
    exact = budget_report(PARTS, words, 22, 5)
    assert (exact["remaining"], exact["fits"]) == (0, True)
    over = budget_report(PARTS, words, 20, 5)
    assert (over["remaining"], over["fits"]) == (-2, False)


def test_ties_and_no_parts():
    tied = [{"name": "a", "text": "x y"}, {"name": "b", "text": "p q"}]
    assert budget_report(tied, words, 10, 0)["largest"] == "a"
    assert budget_report([], words, 10, 0) == {
        "rows": [],
        "input": 0,
        "reserve": 0,
        "remaining": 10,
        "fits": True,
        "largest": None,
    }


def test_counter_called_once_per_part():
    counter = Mock(side_effect=words)
    budget_report(PARTS, counter, 30, 5)
    assert counter.call_count == 3


def test_accepts_the_largest_safe_integer():
    biggest = 2**53 - 1
    huge = [{"name": "big", "text": "x"}]

    def constant(_text: str) -> int:
        return biggest

    result = budget_report(huge, constant, biggest, 0)
    assert (result["input"], result["remaining"], result["fits"]) == (biggest, 0, True)
    assert budget_report([], words, biggest, biggest)["remaining"] == 0


def test_rejects_invalid_limits_names_and_counts():
    for bad in [0, -1, 1.5, float("nan"), True, 2**53]:
        with pytest.raises(ValueError):
            budget_report(PARTS, words, bad, 0)
    for bad in [-1, 1.5, float("nan"), True, 2**53]:
        with pytest.raises(ValueError):
            budget_report(PARTS, words, 10, bad)
    with pytest.raises(ValueError):
        budget_report([{"name": " ", "text": "x"}], words, 10, 0)
    with pytest.raises(ValueError):
        budget_report([{"name": "a", "text": "x"}, {"name": "a", "text": "y"}], words, 10, 0)
    for bad in [-1, 0.5, float("nan"), True, 2**53]:
        with pytest.raises(ValueError):
            budget_report(PARTS, lambda _text, b=bad: b, 10, 0)  # pyright: ignore[reportUnknownLambdaType]
