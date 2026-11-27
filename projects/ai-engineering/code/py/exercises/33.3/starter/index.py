"""Exercise 33.3 Starter: Data Lineage & Deletion Audit Coordinator."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class DeletionSummary:
    purged_by_sink: dict[str, int] = field(default_factory=dict[str, int])
    tombstone_id: str = ""


class DeletionCoordinator:
    def register_sink(self, _sink: str) -> None:
        # TODO: Register sink
        pass

    def record_user_object(self, _user_id: str, _sink: str, _item_id: str) -> None:
        # TODO: Track user object lineage in sink
        pass

    def delete_user(self, _user_id: str) -> DeletionSummary:
        # TODO: Purge across all sinks and generate tombstone
        return DeletionSummary()
