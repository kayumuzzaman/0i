"""Exercise 13.1: change the filter and watch the results narrow — the
solution.

The filter runs **before** the ranking is built. A document the reader may
not read is never scored, never ranked and never returned: it is not
retrieved and then hidden, it is never retrieved. That is the whole point of
the exercise, and the reason the report counts the documents before and after.

The similarity comes from the shared retrieval layer, so this exercise cannot
drift from Chapter 12's numbers.
"""

from __future__ import annotations

from typing import Any, TypedDict

from shared.retrieval import cosine_similarity

__all__ = ["DroppedId", "FilterOptions", "FilterReport", "cosine_similarity", "filter_search"]


class DroppedId(TypedDict):
    """One document the reader may not read, and why it went."""

    #: The id of the document that was dropped.
    id: str
    #: Why it was dropped: one of the three reasons named in the contract.
    reason: str


class FilterReport(TypedDict):
    """The report ``filter_search`` returns."""

    #: The documents the reader may read, best first.
    kept: list[dict[str, Any]]
    #: The documents the reader may not read, in index order.
    dropped: list[DroppedId]
    #: How many documents the index holds.
    countBefore: int
    #: How many survived the filter.
    countAfter: int


class FilterOptions(TypedDict, total=False):
    """The options ``filter_search`` accepts."""

    #: The reader's tenant. When it is given, another tenant is dropped.
    tenantId: str


def filter_search(
    index: dict[str, Any],
    query: list[float],
    k: int,
    groups: list[str],
    options: FilterOptions | None = None,
) -> FilterReport:
    """Search an index with a filter, and report what the filter did.

    The filter is applied to every entry in the index, in index order, so the
    dropped list is in index order too. The kept entries are scored and sorted
    by descending score, with the index's own order breaking a tie.
    """
    if not isinstance(index, dict):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("filter_search takes a vector index")
    if not isinstance(query, list):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("the query must be a list of numbers")
    if not isinstance(k, int) or isinstance(k, bool) or k < 1:  # pyright: ignore[reportUnnecessaryIsInstance]
        raise ValueError("k must be a number of at least 1")
    if not isinstance(groups, list):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("groups must be a list of strings")

    settings = options or {}
    tenant_id = settings.get("tenantId")
    granted = set(groups)
    ids: list[str] = index.get("ids", [])
    # The index is a plain dict, so the type system does not know what its
    # vectors are. The `None` check below skips an entry that has no vector.
    vectors: list[Any] = index.get("vectors", [])
    tenants: list[str | None] = index.get("tenants", [])
    document_groups: list[list[str] | None] = index.get("accessGroups", [])

    kept: list[dict[str, Any]] = []
    dropped: list[DroppedId] = []

    for position, entry_id in enumerate(ids):
        vector = vectors[position]
        if vector is None:
            continue
        tenant = tenants[position] if position < len(tenants) else None
        groups_of_document = (
            document_groups[position] if position < len(document_groups) else None
        )

        # The tenant is checked first, so a document in another tenant always
        # reports that reason, whatever its groups say.
        if tenant_id is not None and tenant != tenant_id:
            dropped.append({"id": entry_id, "reason": "another tenant"})
            continue
        # Unknown permissions are not permissions: a document with no recorded
        # access groups is denied to everyone.
        if not groups_of_document:
            dropped.append(
                {"id": entry_id, "reason": "no recorded access groups"}
            )
            continue
        if not any(group in granted for group in groups_of_document):
            dropped.append({"id": entry_id, "reason": "no shared access group"})
            continue

        entry: dict[str, Any] = {
            "id": entry_id,
            "score": cosine_similarity(query, vector),
        }
        if tenant is not None:
            entry["tenantId"] = tenant
        entry["accessGroups"] = list(groups_of_document)
        kept.append(entry)

    # The kept documents come back best first; a tie keeps the index's order.
    order = {entry_id: position for position, entry_id in enumerate(ids)}
    kept.sort(key=lambda entry: (-entry["score"], order[entry["id"]]))

    return {
        "kept": kept[:k],
        "dropped": dropped,
        "countBefore": len(ids),
        "countAfter": len(kept),
    }
