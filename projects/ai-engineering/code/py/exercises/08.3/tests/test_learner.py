import math
from typing import Any

import pytest

from bookrun.target import load

EffortLearner = load("index").EffortLearner


def learner() -> Any:
    return EffortLearner(["low", "medium", "high"], 0.8, 2)


def record_many(l: Any, category: str, effort: str, results: list[bool]) -> None:
    for r in results:
        l.record(category, effort, r)


def test_explores_cheapest_level_first():
    l = learner()
    assert l.choose("math") == "low"
    l.record("math", "low", True)
    assert l.stats("math", "low") == {"trials": 1, "successes": 1}
    assert l.choose("math") == "low"


def test_moves_up_then_stays_where_good_enough():
    l = learner()
    record_many(l, "math", "low", [True, False])
    assert l.choose("math") == "medium"
    record_many(l, "math", "medium", [True, True])
    assert l.choose("math") == "medium"


def test_steps_back_down_when_cheap_level_proves_good():
    l = learner()
    record_many(l, "math", "low", [True, False])
    record_many(l, "math", "medium", [True, True])
    record_many(l, "math", "low", [True] * 6)
    assert l.stats("math", "low") == {"trials": 8, "successes": 7}
    assert l.choose("math") == "low"


def test_categories_are_independent():
    l = learner()
    record_many(l, "math", "low", [False, False])
    assert l.choose("math") == "medium"
    assert l.choose("chat") == "low"
    assert l.stats("chat", "low") == {"trials": 0, "successes": 0}


def test_falls_back_to_best_rate_cheaper_on_tie():
    l = learner()
    for effort in ("low", "medium", "high"):
        record_many(l, "plan", effort, [True, False])
    assert l.choose("plan") == "low"
    l.record("plan", "high", True)
    assert l.choose("plan") == "high"


@pytest.mark.parametrize(
    ("efforts", "target", "min_trials"),
    [
        ([], 0.8, 2),
        (["low", "low"], 0.8, 2),
        (["low", "max"], 0.8, 2),
        (["low", "high"], 0, 2),
        (["low", "high"], 1.1, 2),
        (["low", "high"], math.nan, 2),
        (["low", "high"], 0.8, 0),
        (["low", "high"], 0.8, 1.5),
        (["low", "high"], 0.8, True),
    ],
)
def test_validates_options(efforts: Any, target: Any, min_trials: Any):
    with pytest.raises(ValueError):
        EffortLearner(efforts, target, min_trials)


def test_validates_efforts_on_use():
    EffortLearner(["low", "high"], 1, 2)
    l = EffortLearner(["low", "high"], 0.8, 2)
    with pytest.raises(ValueError):
        l.record("math", "medium", True)
    with pytest.raises(ValueError):
        l.stats("math", "none")
