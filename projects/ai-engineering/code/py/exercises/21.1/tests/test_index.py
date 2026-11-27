"""Tests for Exercise 21.1: Idempotency Key Runner."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_idempotent_runner_executes_once_and_caches():
    runner = ex.IdempotentRunner()
    counter = 0

    def op() -> str:
        nonlocal counter
        counter += 1
        return f"ticket-created-{counter}"

    first = runner.run("key_001", op)
    assert first.result == "ticket-created-1"
    assert first.reused is False
    assert counter == 1

    second = runner.run("key_001", op)
    assert second.result == "ticket-created-1"
    assert second.reused is True
    assert counter == 1  # Not executed again!

    third = runner.run("key_002", op)
    assert third.result == "ticket-created-2"
    assert third.reused is False
    assert counter == 2
