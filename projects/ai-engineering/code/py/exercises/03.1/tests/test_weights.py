import pytest

from bookrun.target import load

target = load("index")
WEIGHTS, weighted_score = target.WEIGHTS, target.weighted_score


def test_raises_only_the_ci_gate_weight() -> None:
    assert WEIGHTS["ci-static-analysis"] == 30
    assert sum(WEIGHTS.values()) == 120
    assert WEIGHTS["agents-md"] == 20
    assert WEIGHTS["test-command"] == 15


def test_score_stays_a_rounded_share() -> None:
    assert weighted_score(["ci-static-analysis"]) == 25
    assert weighted_score(["agents-md"]) == 17
    assert weighted_score([]) == 0
    assert weighted_score(list(WEIGHTS)) == 100
    assert weighted_score(["agents-md", "agents-md"]) == 17


def test_rejects_an_unknown_check() -> None:
    with pytest.raises(ValueError, match="unknown check"):
        weighted_score(["readme"])
