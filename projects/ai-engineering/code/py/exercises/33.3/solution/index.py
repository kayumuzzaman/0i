"""Exercise 33.3 Solution: a deletion coordinator that deletes, verifies and keeps no name.

Each sink is a real store (a dict of item id to record). The coordinator refuses to track
a copy in a sink it does not know, deletes a user's records from every registered sink,
re-reads each sink to verify, and returns a receipt that names the user only by a keyed hash.
"""

from __future__ import annotations

import hashlib
import hmac
from dataclasses import dataclass


@dataclass(frozen=True)
class StoredRecord:
    user_id: str
    data: str


Sink = dict[str, StoredRecord]


@dataclass
class DeletionReceipt:
    subject_ref: str
    purged_by_sink: dict[str, int]
    failed_sinks: list[str]
    verified: bool


def subject_ref(key: str, user_id: str) -> str:
    """First 16 hex characters of HMAC-SHA256(key, user_id)."""
    return hmac.new(key.encode(), user_id.encode(), hashlib.sha256).hexdigest()[:16]


class DeletionCoordinator:
    def __init__(self, key: str) -> None:
        self._key = key
        self._sinks: dict[str, Sink] = {}

    def register_sink(self, name: str, sink: Sink) -> None:
        self._sinks[name] = sink

    def record_user_object(
        self, sink_name: str, item_id: str, record: StoredRecord
    ) -> None:
        if sink_name not in self._sinks:
            raise KeyError(f"unknown sink: {sink_name}")
        self._sinks[sink_name][item_id] = record

    def delete_user(self, user_id: str) -> DeletionReceipt:
        purged: dict[str, int] = {}
        failed: list[str] = []
        for name in sorted(self._sinks):
            sink = self._sinks[name]
            ids = [item_id for item_id, r in sink.items() if r.user_id == user_id]
            for item_id in ids:
                del sink[item_id]
            purged[name] = len(ids)
            if any(r.user_id == user_id for r in sink.values()):
                failed.append(name)
        return DeletionReceipt(
            subject_ref(self._key, user_id), purged, failed, not failed
        )
