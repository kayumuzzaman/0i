"""Tests for Exercise 22.2: Resource-Bounded Execution Guard (Python track)."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_bounded_guard_normal():
    guard = ex.BoundedExecutionGuard(max_output_bytes=50, timeout_ms=200)
    res = guard.run(["echo", "normal short output"])
    assert res.output.strip() == "normal short output"
    assert res.truncated is False
    assert res.timed_out is False


def test_bounded_guard_kills_oversized_output():
    guard = ex.BoundedExecutionGuard(max_output_bytes=10, timeout_ms=200)
    res = guard.run(["python3", "-c", "print('0123456789extra_characters')"])
    assert res.output == "0123456789"
    assert res.truncated is True
    assert res.timed_out is False


def test_bounded_guard_kills_slow_execution():
    guard = ex.BoundedExecutionGuard(max_output_bytes=100, timeout_ms=50)
    res = guard.run(["python3", "-c", "import time; time.sleep(1)"])
    assert res.timed_out is True
    assert res.output == ""
