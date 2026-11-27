"""Exercise 12.1: change the query, then change how a vector is stored.

``rank_for_query`` already works: it embeds a query with the shared
retrieval layer and ranks the shipped Kestrel documents against it. Run it
with a few different questions (see the chapter's lab) and watch which
document comes first change.

YOUR CHANGE: ``storage_cost`` computes the bytes a corpus of vectors would
take at 4 bytes per dimension (32-bit floats), which is what every example
elsewhere in this chapter uses. Real vector stores often *quantise* a vector
to 1 byte per dimension (int8) to save space. Add a ``quantised`` option: when
it is true, use 1 byte per dimension instead of 4.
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
    # TODO: use INT8_BYTES per dimension when quantised is true.
    bytes_per_dimension = FLOAT32_BYTES
    return document_count * dimensions * bytes_per_dimension
