"""Exercise 42.3 Solution: Multi-Store Tombstone Auditor."""

from __future__ import annotations

from typing import Literal, TypedDict


class TombstoneTarget(TypedDict):
    store: Literal["POSTGRES", "VECTOR_INDEX", "REDIS_CACHE"]
    tombstoneId: str
    purgedAt: int


class DeletionReceipt(TypedDict):
    userId: str
    targets: list[TombstoneTarget]
    verified: bool
    completedAt: int


def audit_tombstones(receipt: DeletionReceipt) -> bool:
    if not receipt.get("verified"):
        return False
    if not receipt.get("userId") or receipt.get("completedAt", 0) <= 0:
        return False

    required_stores = {"POSTGRES", "VECTOR_INDEX", "REDIS_CACHE"}
    seen_stores: set[str] = set()

    completed_at = receipt["completedAt"]
    for target in receipt.get("targets", []):
        t_id = target.get("tombstoneId", "")
        if not t_id or not t_id.strip():
            return False
        purged_at = target.get("purgedAt", 0)
        if purged_at <= 0 or purged_at > completed_at:
            return False
        store = target.get("store")
        if store:
            seen_stores.add(store)

    return required_stores.issubset(seen_stores)
