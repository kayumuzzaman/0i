import math

import pytest

from bookrun.target import load

estimate = load("index").estimate

PLAIN = {"priceIn": 2, "priceOut": 10, "priceCachedIn": 0.1, "longContext": None}
TIERED = {
    "priceIn": 0.1,
    "priceOut": 0.5,
    "priceCachedIn": 0.01,
    "longContext": {
        "aboveTokens": 100_000,
        "priceIn": 0.5,
        "priceOut": 2.5,
        "priceCachedIn": 0.05,
    },
}
USAGE = {
    "inputTokens": 20_000,
    "cachedInputTokens": 15_000,
    "outputTokens": 600,
    "thinkingTokens": 0,
}


def test_keeps_the_per_request_price():
    # 5,000 x $2 + 15,000 x $0.10 + 600 x $10, per million tokens
    assert estimate(PLAIN, USAGE, 1)["perRequestUsd"] == pytest.approx(0.0175)


def test_monthly_is_per_request_times_requests_per_day_times_30():
    e = estimate(PLAIN, USAGE, 200)
    assert e["perRequestUsd"] == pytest.approx(0.0175)
    assert e["monthlyUsd"] == pytest.approx(0.0175 * 200 * 30)


def test_zero_requests_is_zero():
    assert estimate(PLAIN, USAGE, 0)["monthlyUsd"] == 0


def test_each_request_is_priced_on_its_own_prompt():
    usage = {**USAGE, "inputTokens": 90_000, "cachedInputTokens": 0}
    e = estimate(TIERED, usage, 5_000)
    assert e["perRequestUsd"] == pytest.approx(90_000 / 1e6 * 0.1 + 600 / 1e6 * 0.5)


def test_long_context_rates_apply_over_the_threshold():
    usage = {**USAGE, "inputTokens": 150_000, "cachedInputTokens": 120_000}
    e = estimate(TIERED, usage, 10)
    per_request = 30_000 / 1e6 * 0.5 + 120_000 / 1e6 * 0.05 + 600 / 1e6 * 2.5
    assert e["perRequestUsd"] == pytest.approx(per_request)
    assert e["monthlyUsd"] == pytest.approx(per_request * 10 * 30)


def test_requests_per_day_must_be_a_nonnegative_whole_number():
    for bad in [-1, 0.5, math.nan, math.inf, True]:
        with pytest.raises(ValueError):
            estimate(PLAIN, USAGE, bad)
