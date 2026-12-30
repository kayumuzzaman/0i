"""Tests for Exercise 35.2: a retry policy that reads the provider's own signals."""

from __future__ import annotations

import math

from bookrun.target import load

ex = load("index")
half = lambda: 0.5  # a fixed "random" draw keeps the tests exact


def resp(status: int | None, **headers: str) -> object:
    return ex.ProviderResponse(status, {k.replace("_", "-"): v for k, v in headers.items()})


def test_only_retryable_failures_are_retried() -> None:
    policy = ex.RetryPolicy()
    for status in (None, 408, 409, 429, 500, 503, 529):
        assert policy.decide(0, resp(status), half).retry, status
    for status in (200, 400, 401, 403, 404, 413):
        assert not policy.decide(0, resp(status), half).retry, status


def test_the_provider_header_wins() -> None:
    policy = ex.RetryPolicy()
    assert not policy.decide(0, resp(500, x_should_retry="false"), half).retry
    assert policy.decide(0, resp(400, x_should_retry="true"), half).retry


def test_backoff_doubles_with_full_jitter_and_stops_at_the_cap() -> None:
    policy = ex.RetryPolicy(max_retries=10)
    delays = [policy.decide(a, resp(529), half).delay_s for a in range(7)]
    assert delays == [0.25, 0.5, 1.0, 2.0, 4.0, 4.0, 4.0]
    assert policy.decide(3, resp(529), lambda: 0.0).delay_s == 0.0


def test_retry_after_is_obeyed_unless_it_is_too_long() -> None:
    policy = ex.RetryPolicy()
    d = policy.decide(0, resp(429, retry_after="3"), half)
    assert d.retry and math.isclose(d.delay_s, 3.0)
    assert not policy.decide(0, resp(429, retry_after="120"), half).retry
    # HTTP also allows a date here. A value that is not a number of seconds means the usual backoff.
    for value in ("Wed, 21 Oct 2026 07:28:00 GMT", "soon", "", "-5", "nan"):
        d = policy.decide(0, resp(429, retry_after=value), half)
        assert d.retry and math.isclose(d.delay_s, 0.25), value


def test_the_retry_budget_is_respected() -> None:
    policy = ex.RetryPolicy(max_retries=2)
    assert policy.decide(1, resp(529), half).retry
    assert not policy.decide(2, resp(529), half).retry
