import math

import pytest

from bookrun.target import load

estimate_cost = load("index").estimate_cost
PRICE = {"input_per_mtok": 2.0, "output_per_mtok": 10.0}


def test_reads_prices_quoted_per_million_tokens():
    assert math.isclose(estimate_cost(1_000_000, 0, PRICE), 2, abs_tol=1e-12)
    assert math.isclose(estimate_cost(0, 1_000_000, PRICE), 10, abs_tol=1e-12)
    assert math.isclose(estimate_cost(1200, 300, PRICE), 0.0054, abs_tol=1e-12)
    assert estimate_cost(0, 0, PRICE) == 0


def test_prices_input_and_output_separately():
    price = {"input_per_mtok": 1.0, "output_per_mtok": 0.0}
    assert math.isclose(estimate_cost(500_000, 500_000, price), 0.5, abs_tol=1e-12)


def test_rejects_invalid_counts_and_prices():
    for n in [-1, 0.5, float("nan"), float("inf"), True]:
        with pytest.raises(ValueError):
            estimate_cost(n, 0, PRICE)
        with pytest.raises(ValueError):
            estimate_cost(0, n, PRICE)
    for p in [-1.0, float("nan"), float("inf")]:
        with pytest.raises(ValueError):
            estimate_cost(1, 1, {"input_per_mtok": p, "output_per_mtok": 1.0})
        with pytest.raises(ValueError):
            estimate_cost(1, 1, {"input_per_mtok": 1.0, "output_per_mtok": p})
