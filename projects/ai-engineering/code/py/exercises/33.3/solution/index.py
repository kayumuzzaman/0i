"""Exercise 33.3 Solution: Data Lineage & Deletion Audit Coordinator."""

from __future__ import annotations

import time
from dataclasses import dataclass


@dataclass
class DeletionSummary:
    purged_by_sink: dict[str, int]
    tombstone_id: str


class DeletionCoordinator:
    def __init__(self) -> None:
        self.sinks: set[str] = set()
        self.inventory: dict[str, dict[str, set[str]]] = {}

    def register_sink(self, sink: str) -> None:
        self.sinks.add(sink)

    def record_user_object(self, user_id: str, sink: str, item_id: str) -> None:
        if user_id not in self.inventory:
            self.inventory[user_id] = {}
        if sink not in self.inventory[user_id]:
            self.inventory[user_id][sink] = set()
        self.inventory[user_id][sink].add(item_id)

    def delete_user(self, user_id: str) -> DeletionSummary:
        user_map = self.inventory.pop(user_id, {})
        purged: dict[str, int] = {}

        for sink in sorted(self.sinks):
            purged[sink] = len(user_map.get(sink, set()))

        now = int(time.time() * 1000)
        return DeletionSummary(
            purged_by_sink=purged,
            tombstone_id=f"tombstone_{user_id}_{now}",
        )
