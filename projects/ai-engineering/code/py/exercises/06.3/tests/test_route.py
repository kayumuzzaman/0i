import copy
import math
from typing import Any

import pytest

from bookrun.target import load

route = load("index").route

USAGE = {"inputTokens": 1000, "outputTokens": 1000}


# Scores are EXAMPLE values from an imagined eval of your own task, not real model results.
def m(
    id: str, price_in: float, price_out: float, scores: dict[str, float]
) -> dict[str, Any]:
    return {"id": id, "priceIn": price_in, "priceOut": price_out, "scores": scores}


MODELS = [
    m("small", 0.1, 0.5, {"extract": 70, "code": 40}),
    m("mid", 1, 4, {"extract": 88, "code": 75}),
    m("big", 5, 20, {"extract": 95, "code": 92}),
]


def pick(
    models: list[dict[str, Any]],
    category: str,
    min_score: float,
    usage: dict[str, int] = USAGE,
) -> str | None:
    found = route(models, category, min_score, usage)
    return found["id"] if found else None


def test_cheapest_model_that_meets_the_threshold():
    assert pick(MODELS, "extract", 80) == "mid"
    assert pick(MODELS, "code", 90) == "big"
    assert pick(MODELS, "extract", 60) == "small"


def test_a_score_exactly_at_the_threshold_is_good_enough():
    assert pick(MODELS, "extract", 88) == "mid"


def test_none_when_nothing_qualifies():
    assert route(MODELS, "code", 99, USAGE) is None
    assert route([], "code", 10, USAGE) is None


def test_a_model_with_no_score_for_the_category_is_not_eligible():
    models = [m("cheap", 0.01, 0.01, {"extract": 99}), m("other", 1, 1, {"code": 99})]
    assert pick(models, "code", 50) == "other"
    assert route(models, "translate", 0, USAGE) is None


def test_ranks_by_the_cost_of_this_usage_not_output_price_alone():
    models = [
        m("cheap-out", 10, 1, {"t": 90}),  # dear input, cheap output
        m("cheap-in", 1, 5, {"t": 90}),
    ]
    assert (
        pick(models, "t", 50, {"inputTokens": 100_000, "outputTokens": 100})
        == "cheap-in"
    )
    assert (
        pick(models, "t", 50, {"inputTokens": 100, "outputTokens": 100_000})
        == "cheap-out"
    )


def test_cost_tie_goes_to_the_higher_score_then_the_id():
    models = [m("b", 1, 1, {"t": 80}), m("a", 1, 1, {"t": 80}), m("c", 1, 1, {"t": 90})]
    assert pick(models, "t", 50) == "c"
    assert pick(models[:2], "t", 50) == "a"


def test_does_not_modify_input_and_rejects_a_bad_threshold():
    before = copy.deepcopy(MODELS)
    route(MODELS, "extract", 80, USAGE)
    assert MODELS == before
    for bad in [math.nan, math.inf]:
        with pytest.raises(ValueError):
            route(MODELS, "extract", bad, USAGE)
