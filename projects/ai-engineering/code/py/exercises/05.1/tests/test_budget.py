import pytest

from bookrun.target import load

budget = load("index").budget


def test_counts_every_reservation():
    assert budget(4096, [300, 900, 1400], 1000, 200) == {
        "used": 3800,
        "remaining": 296,
        "fits": True,
    }


def test_boundary_and_deficit():
    assert budget(100, [60], 30, 10) == {"used": 100, "remaining": 0, "fits": True}
    assert budget(100, [61], 30, 10) == {"used": 101, "remaining": -1, "fits": False}
    assert budget(100, [], 0, 0)["remaining"] == 100


def test_invalid_counts():
    for n in [-1, 0.5, float("nan"), float("inf"), 2**53, True]:
        with pytest.raises(ValueError):
            budget(100, [n], 1, 0)
        with pytest.raises(ValueError):
            budget(100, [], n, 0)
        with pytest.raises(ValueError):
            budget(100, [], 1, n)
    with pytest.raises(ValueError):
        budget(0, [], 0, 0)
    with pytest.raises(ValueError):
        budget(2**53 - 1, [2**53 - 1], 1, 0)


def test_components_unchanged():
    parts = [10, 20]
    assert budget(200, parts, 40, 5)["remaining"] == 125
    assert parts == [10, 20]
    assert budget(200, [*parts, 8], 40, 5)["remaining"] == 117
