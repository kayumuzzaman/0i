"""Tests for Exercise 42.3: Multi-Store Tombstone Auditor."""

from typing import Any

from bookrun.target import load

ex = load("index")

VALID_RECEIPT: dict[str, Any] = {
    "userId": "usr_9921",
    "verified": True,
    "completedAt": 1716000100,
    "targets": [
        {"store": "POSTGRES", "tombstoneId": "pg_tb_01", "purgedAt": 1716000090},
        {"store": "VECTOR_INDEX", "tombstoneId": "vec_tb_02", "purgedAt": 1716000095},
        {"store": "REDIS_CACHE", "tombstoneId": "redis_tb_03", "purgedAt": 1716000098},
    ],
}


def test_approves_complete_and_verified_receipts() -> None:
    assert ex.audit_tombstones(VALID_RECEIPT) is True


def test_rejects_unverified_or_incomplete_receipts() -> None:
    unverified = dict(VALID_RECEIPT, verified=False)
    assert ex.audit_tombstones(unverified) is False

    missing_vector = dict(
        VALID_RECEIPT,
        targets=[t for t in VALID_RECEIPT["targets"] if t["store"] != "VECTOR_INDEX"],
    )
    assert ex.audit_tombstones(missing_vector) is False
