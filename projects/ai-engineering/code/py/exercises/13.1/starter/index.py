"""Exercise 13.1: change the filter and watch the results narrow.

The lab already searches the shipped corpus with the shared retrieval layer.
This exercise puts the **filter** in your hands: you choose the groups the
reader is in, and the report tells you two things at once — how many
documents survived, and which documents did not, and why.

YOUR CHANGE: implement ``filter_search``.

## The contract

``filter_search(index, query, k, groups, options=None)`` returns a report with
four fields:

- ``kept``: the documents the reader may read, best first, each with its
  ``id`` and its ``score``.
- ``dropped``: the documents the reader may **not** read, each with its
  ``id`` and a ``reason`` that says why it went.
- ``countBefore``: how many documents the index holds.
- ``countAfter``: how many survived.

The ``reason`` is one of exactly three strings:

- ``"no shared access group"`` — the reader shares no access group with the
  document.
- ``"another tenant"`` — the document belongs to a different tenant and the
  ``options["tenantId"]`` was given.
- ``"no recorded access groups"`` — the document carries no access groups at
  all, so nothing can be checked against it.

## The rules

1. The reader is in the groups given. A document is kept when it shares
   **at least one** group with the reader.
2. A document with **no** access groups is never kept: unknown permissions
   are not permissions.
3. When ``options["tenantId"]`` is given, a document in another tenant is
   dropped with the reason ``"another tenant"``, and the tenant is checked
   **before** the groups, so a document in another tenant always reports that
   reason.
4. The kept documents come back **best first**, by descending score, and two
   documents with the same score come back in the order they were put in the
   index.
5. The dropped documents come back in the order they were put in the index,
   not by score.
6. At most ``k`` documents are kept. The dropped list holds every document
   that did not survive, however many there are.
7. A reader with no groups is denied everything: ``kept`` is empty and
   ``countAfter`` is 0.
8. A ``k`` below 1 is refused: TypeScript rejects with a ``RangeError``,
   Python raises ``ValueError``.

## Use the shared layer

The similarity and the index come from the shared retrieval layer
(``shared.retrieval``): ``cosine_similarity``, ``build_index`` and
``search_index``. Do not write your own cosine similarity — Chapter 12
embeds, Chapter 13 searches, and both must give the same number for the same
pair or a reader moving between them would meet two different answers.

The TypeScript twin lives in ``code/ts/exercises/13.1/starter/index.ts`` and
the two agree name for name and value for value.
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

    See the module's docstring for the contract.
    """
    raise NotImplementedError("not implemented yet")
