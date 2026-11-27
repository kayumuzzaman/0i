"""Lab 12, checkpoint 2: semantic search over the Kestrel documents.

No private copy of the arithmetic here (R24): ``embed``, ``build_corpus_index``
and ``retrieve`` all come from ``code/py/shared/retrieval``, the same module
Chapter 13, 14, 15 and Project C call into. The Python twin of this file is
``code/ts/labs/12/solution/search.ts``, and the two call the same functions by
the same names.
"""

from __future__ import annotations

from shared.retrieval import ScoredId, build_corpus_index, embed, retrieve


def search(query: str, k: int = 5) -> list[ScoredId]:
    """The top ``k`` Kestrel documents for ``query``, best first.

    ``query`` is embedded with the shared layer's ``embed`` -- a lookup over
    the shipped corpus, not a model running (see the shared module's own
    docstring) -- and then searched with the shared layer's exact top-``k``
    retrieval.

    Raises ``TypeError`` for a query that is not a non-empty string.
    """
    if not isinstance(query, str) or query.strip() == "":  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("query must be a non-empty string")
    vector = embed(query)
    index = build_corpus_index()
    return retrieve(vector, index, {"k": k})
