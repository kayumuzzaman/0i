"""Exercise 15.2, the reference solution: migrate the index when the
embedding model changes.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import TypedDict


class MigrationEntry(TypedDict):
    """One entry of an index that can be migrated."""

    id: str
    vector: list[float]
    tenantId: str
    accessGroups: list[str]


class MigrationIndex(TypedDict):
    """One index, in the shape ``migrateIndex`` moves between."""

    name: str
    embeddingModel: str
    entries: list[MigrationEntry]


class MigrationOptions(TypedDict, total=False):
    """How ``migrateIndex`` should migrate."""

    batchSize: int
    now: Callable[[], float]


class MigrationReport(TypedDict):
    """What a migration did."""

    source: str
    target: str
    total: int
    moved: int
    batches: int
    durationMs: float
    cutover: bool


def migrateIndex(
    source: MigrationIndex,
    target: MigrationIndex,
    options: MigrationOptions | None = None,
) -> MigrationReport:
    """Move every document of one index into another, in backfill batches,
    and report what happened.
    """
    opts: MigrationOptions = options or {}
    batch_size = opts.get("batchSize", 10)
    if (
        not isinstance(batch_size, (int, float))  # pyright: ignore[reportUnnecessaryIsInstance]
        or isinstance(batch_size, bool)
        or batch_size < 1
    ):
        raise ValueError("batchSize must be a number of at least 1")
    now = opts.get("now") or (lambda: time.time() * 1000)
    started = now()
    moved = 0
    batches = 0
    entries = source["entries"]
    for start in range(0, len(entries), int(batch_size)):
        batch = entries[start : start + int(batch_size)]
        for entry in batch:
            target["entries"].append(
                {
                    "id": entry["id"],
                    "vector": list(entry["vector"]),
                    "tenantId": entry["tenantId"],
                    "accessGroups": list(entry["accessGroups"]),
                }
            )
        moved += len(batch)
        batches += 1
    duration_ms = now() - started
    return {
        "source": source["name"],
        "target": target["name"],
        "total": len(entries),
        "moved": moved,
        "batches": batches,
        "durationMs": duration_ms,
        "cutover": moved == len(entries),
    }
