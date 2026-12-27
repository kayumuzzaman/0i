"""Exercise 33.3 Starter: a deletion coordinator that deletes, verifies and keeps no name.

Each sink is a real store (a dict of item id to record). Refuse to track a copy in a sink
you do not know, delete a user's records from every registered sink, re-read each sink to
verify, and return a receipt that names the user only by a keyed hash.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class StoredRecord:
    user_id: str
    data: str


Sink = dict[str, StoredRecord]


@dataclass
class DeletionReceipt:
    subject_ref: str = ""
    purged_by_sink: dict[str, int] = field(default_factory=dict[str, int])
    failed_sinks: list[str] = field(default_factory=list[str])
    verified: bool = False


def subject_ref(key: str, user_id: str) -> str:
    """First 16 hex characters of HMAC-SHA256(key, user_id)."""
    # TODO: use hmac and hashlib.sha256.
    return ""


class DeletionCoordinator:
    def __init__(self, key: str) -> None:
        self._key = key

    def register_sink(self, name: str, sink: Sink) -> None:
        # TODO: remember the sink by name.
        pass

    def record_user_object(
        self, sink_name: str, item_id: str, record: StoredRecord
    ) -> None:
        # TODO: write the record into the sink; raise KeyError for a sink never registered.
        pass

    def delete_user(self, user_id: str) -> DeletionReceipt:
        # TODO: delete from every sink, re-read each one, and fill in the rest of the receipt.
        return DeletionReceipt(subject_ref(self._key, user_id))
