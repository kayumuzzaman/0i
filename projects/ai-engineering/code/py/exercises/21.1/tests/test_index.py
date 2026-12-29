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


def test_rejects_a_key_reused_with_a_different_payload():
    import pytest

    runner = ex.IdempotentRunner()
    runner.run("refund-77", lambda: "refunded 40", {"invoice": "INV-77", "amount": 40})
    again = runner.run("refund-77", lambda: "refunded 40", {"amount": 40, "invoice": "INV-77"})
    assert again.reused is True
    with pytest.raises(ValueError, match="different payload"):
        runner.run("refund-77", lambda: "refunded 400", {"invoice": "INV-77", "amount": 400})


def test_does_not_record_a_key_whose_action_failed():
    import pytest

    runner = ex.IdempotentRunner()
    calls = 0

    def flaky() -> str:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise TimeoutError("timeout")
        return "posted"

    with pytest.raises(TimeoutError):
        runner.run("post-1", flaky)
    second = runner.run("post-1", flaky)
    assert (second.result, second.reused) == ("posted", False)
    assert calls == 2
