"""Exercise 38.1 Starter: Zero-Downtime Dual Index Migration."""

from typing import Any


class DualIndexMigrator:
    def __init__(self) -> None:
        self.active_model: str = "v1"

    def insert(
        self,
        doc_id: str,
        v1_vec: list[float] | None = None,
        v2_vec: list[float] | None = None,
    ) -> None:
        # TODO: store vectors in primary and shadow stores
        pass

    def migrate_batch(self, batch: list[dict[str, Any]]) -> None:
        # TODO: update shadow store with migrated vectors
        pass

    def progress(self) -> dict[str, Any]:
        # TODO: return totalDocs, shadowMigrated, percentage
        return {"totalDocs": 0, "shadowMigrated": 0, "percentage": 0.0}

    def promote_shadow(self) -> None:
        # TODO: verify 100% migrated before promoting to v2
        pass

    def search(self, query_vec: list[float]) -> list[str]:
        # TODO: search active store
        return []
