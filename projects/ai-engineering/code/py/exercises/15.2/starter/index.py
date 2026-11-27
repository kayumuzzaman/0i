"""Exercise 15.2 (core): migrate the index when the embedding model changes.

Chapter 15 says it plainly: changing the embedding model means re-embedding
every document, and the safe way to do that is **two indexes side by
side** -- the old one keeps serving reads while the new one fills up in
batches -- followed by a **cutover** once the new one is complete.

YOUR TASK: implement ``migrateIndex``, with a report of how many documents
moved, how many batches it took, how long it took, and whether the cutover
is safe to do yet.

This is the same shape of migration the Chapter 15 lab performs; building
it again here, on your own, is the point of the exercise.
"""

from __future__ import annotations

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

    - The source is never modified: the target receives **copies**.
    - Documents move in batches of ``options["batchSize"]`` (10 by default).
    - ``report["cutover"]`` is true only when
      ``report["moved"] == report["total"]``: a migration that stopped
      partway through is not safe to cut over.
    - The source and the target may use **different embedding models**
      (``source["embeddingModel"]`` and ``target["embeddingModel"]`` can
      differ) -- that is the whole reason two indexes exist side by side
      instead of one being edited in place. ``migrateIndex`` does not
      re-embed anything itself: it moves the vectors the caller already
      computed for the target.
    """
    raise NotImplementedError("Implement migrateIndex")
