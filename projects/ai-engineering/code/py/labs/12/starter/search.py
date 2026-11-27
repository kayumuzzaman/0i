"""Lab 12, checkpoint 2: semantic search over the Kestrel documents.

TODO: embed the query and retrieve the top ``k`` documents from the corpus
index. Reach for the shared retrieval layer's ``embed``, ``build_corpus_index``
and ``retrieve`` -- do not write your own similarity arithmetic.
"""

from __future__ import annotations

from shared.retrieval import ScoredId


def search(query: str, k: int = 5) -> list[ScoredId]:
    """The top ``k`` Kestrel documents for ``query``, best first.

    Raises ``TypeError`` for a query that is not a non-empty string.
    """
    if not isinstance(query, str) or query.strip() == "":  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("query must be a non-empty string")
    # TODO: replace this with a real search.
    return []
