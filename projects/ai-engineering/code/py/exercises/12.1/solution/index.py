"""Exercise 12.1, the reference solution: change the query, then change how a
vector is stored.

``storage_cost`` uses 1 byte per dimension when ``quantised`` is true, and 4
(32-bit floats) otherwise.
"""

from __future__ import annotations

from shared.retrieval import ScoredId, build_corpus_index, embed, retrieve

#: Bytes per dimension for an ordinary 32-bit float vector.
FLOAT32_BYTES = 4

#: Bytes per dimension for an int8-quantised vector.
INT8_BYTES = 1


def rank_for_query(query: str, k: int = 5) -> list[ScoredId]:
    """The top ``k`` Kestrel documents for ``query``, best first."""
    vector = embed(query)
    index = build_corpus_index()
    return retrieve(vector, index, {"k": k})


def storage_cost(document_count: int, dimensions: int, quantised: bool = False) -> int:
    """The bytes a corpus of ``document_count`` vectors of ``dimensions`` floats takes.

    YOUR CHANGE: when ``quantised`` is true, use :data:`INT8_BYTES` per
    dimension instead of :data:`FLOAT32_BYTES`.

    Raises ``ValueError`` for a negative ``document_count`` or ``dimensions``.
    """
    if document_count < 0 or dimensions < 0:
        raise ValueError("document_count and dimensions must not be negative")
    bytes_per_dimension = INT8_BYTES if quantised else FLOAT32_BYTES
    return document_count * dimensions * bytes_per_dimension
