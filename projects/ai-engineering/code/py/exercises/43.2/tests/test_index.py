"""Tests for Exercise 43.2: Canary Circuit Breaker."""

from bookrun.target import load

ex = load("index")


def test_trips_circuit_breaker_on_consecutive_errors() -> None:
    breaker = ex.CanaryCircuitBreaker(3)
    assert breaker.is_tripped() is False

    breaker.record_outcome(False)
    breaker.record_outcome(False)
    assert breaker.is_tripped() is False

    breaker.record_outcome(True)  # reset
    assert breaker.is_tripped() is False

    breaker.record_outcome(False)
    breaker.record_outcome(False)
    breaker.record_outcome(False)  # 3 consecutive errors
    assert breaker.is_tripped() is True

    breaker.reset()
    assert breaker.is_tripped() is False
