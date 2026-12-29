"""Exercise 38.1 Solution: Zero-Downtime Dual Index Migration."""

from typing import Any


class DualIndexMigrator:
    def __init__(self) -> None:
        self.primary_store: dict[str, list[float]] = {}
        self.shadow_store: dict[str, list[float]] = {}
        self.active_model: str = "v1"

    def insert(
        self,
        doc_id: str,
        v1_vec: list[float] | None = None,
        v2_vec: list[float] | None = None,
    ) -> None:
        if v1_vec is not None:
            self.primary_store[doc_id] = v1_vec
        if v2_vec is not None:
            self.shadow_store[doc_id] = v2_vec

    def migrate_batch(self, batch: list[dict[str, Any]]) -> None:
        for item in batch:
            self.shadow_store[item["docId"]] = item["v2Vec"]

    def progress(self) -> dict[str, Any]:
        total_docs = len(self.primary_store)
        # Count the primary ids, not the shadow map: that may hold documents deleted since.
        shadow_migrated = len(self.primary_store.keys() & self.shadow_store.keys())
        pct = (shadow_migrated / total_docs * 100) if total_docs > 0 else 100.0
        return {
            "totalDocs": total_docs,
            "shadowMigrated": shadow_migrated,
            "percentage": pct,
        }

    def promote_shadow(self) -> None:
        prog = self.progress()
        pct = prog["percentage"]
        if pct < 100.0:
            raise RuntimeError(
                f"Cannot promote shadow index before 100% migration. Current: {pct:.1f}%"
            )
        self.active_model = "v2"

    def search(self, query_vec: list[float]) -> list[str]:
        target = self.primary_store if self.active_model == "v1" else self.shadow_store
        scored: list[tuple[str, float]] = []
        for doc_id, vec in target.items():
            dot = sum(
                query_vec[i] * vec[i]
                for i in range(min(len(query_vec), len(vec)))
            )
            scored.append((doc_id, dot))
        scored.sort(key=lambda s: s[1], reverse=True)
        return [s[0] for s in scored]
