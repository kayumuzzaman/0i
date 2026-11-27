"""Tests for Exercise 39.1: Idempotency Key & Deduplication Store."""

from typing import Any

import pytest

from bookrun.target import load

ex = load("index")


def test_executes_action_once_and_returns_cache_on_replay() -> None:
    store = ex.IdempotencyStore()
    executions = 0

    def action() -> dict[str, Any]:
        nonlocal executions
        executions += 1
        return {"orderId": f"ord_{executions}", "status": "CONFIRMED"}

    now = 10000
    res1 = store.process_action(
        "order-key-1", {"item": "laptop", "qty": 1}, action, 300, now
    )
    assert res1["fromCache"] is False
    assert res1["result"]["orderId"] == "ord_1"
    assert executions == 1

    res2 = store.process_action(
        "order-key-1", {"item": "laptop", "qty": 1}, action, 300, now + 10
    )
    assert res2["fromCache"] is True
    assert res2["result"]["orderId"] == "ord_1"
    assert executions == 1


def test_rejects_payload_mismatch_and_evicts_expired() -> None:
    store = ex.IdempotencyStore()
    executions = 0

    def action() -> dict[str, Any]:
        nonlocal executions
        executions += 1
        return {"count": executions}

    now = 10000
    store.process_action("key-abc", {"amount": 100}, action, 60, now)

    with pytest.raises(ValueError, match="mismatched payload"):
        store.process_action("key-abc", {"amount": 999}, action, 60, now + 10)

    # After expiration, key executes anew
    res3 = store.process_action("key-abc", {"amount": 100}, action, 60, now + 70)
    assert res3["fromCache"] is False
    assert executions == 2
