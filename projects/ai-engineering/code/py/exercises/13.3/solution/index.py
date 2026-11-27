"""Exercise 13.3: hybrid search — the solution.

Two searches, one ranking. The dense half is the shared layer's cosine
similarity; the keyword half counts the query's words in the document; the
combined score is a weighted sum of the two.

The similarity and the tokeniser come from the shared retrieval layer, and
the metrics come from the shared metrics module, so this exercise cannot
drift from Chapter 12's or Chapter 14's numbers.
"""

from __future__ import annotations

from typing import Any, TypedDict

from shared.metrics import mean_reciprocal_rank, recall_at_k
from shared.retrieval import cosine_similarity, tokenize

__all__ = [
    "DEFAULT_DENSE_WEIGHT",
    "DEFAULT_KEYWORD_WEIGHT",
    "HybridDocument",
    "HybridHit",
    "HybridIndex",
    "HybridOptions",
    "HybridReport",
    "RankingMetrics",
    "build_hybrid_index",
    "cosine_similarity",
    "hybrid_search",
    "keyword_score",
    "mean_reciprocal_rank",
    "measure_hybrid",
    "recall_at_k",
    "tokenize",
]

#: The default weight of the dense half.
DEFAULT_DENSE_WEIGHT = 0.7

#: The default weight of the keyword half.
DEFAULT_KEYWORD_WEIGHT = 0.3


class HybridDocument(TypedDict):
    """One document in a hybrid index: an id, its text and its vector."""

    #: The document's id.
    id: str
    #: The document's text, which the keyword half reads.
    text: str
    #: The document's vector, which the dense half reads.
    vector: list[float]


class HybridIndex(TypedDict):
    """The index ``build_hybrid_index`` returns."""

    #: The document ids, in the order they were given.
    ids: list[str]
    #: The vectors, in the same order.
    vectors: list[list[float]]
    #: Each document's text, keyed by id.
    texts: dict[str, str]


class HybridHit(TypedDict):
    """One hit of a hybrid search."""

    #: The document's id.
    id: str
    #: The combined score: the weighted sum of the two halves.
    score: float
    #: The cosine similarity between the query vector and the document.
    denseScore: float
    #: How many of the query's words the document also has.
    keywordScore: int


class HybridOptions(TypedDict, total=False):
    """The options ``hybrid_search`` accepts."""

    #: The weight of the dense half. Defaults to 0.7.
    denseWeight: float
    #: The weight of the keyword half. Defaults to 0.3.
    keywordWeight: float


class RankingMetrics(TypedDict):
    """The metrics of one ranking."""

    #: ``recall_at_k`` of the ranking.
    recallAtK: float
    #: ``mean_reciprocal_rank`` of the ranking.
    meanReciprocalRank: float


class HybridReport(TypedDict):
    """The report ``measure_hybrid`` returns."""

    #: The metrics of the dense ranking.
    dense: RankingMetrics
    #: The metrics of the hybrid ranking.
    hybrid: RankingMetrics
    #: The change: hybrid minus dense, for each metric.
    change: RankingMetrics


def keyword_score(query: str, text: str) -> int:
    """How many of the query's words the text also has.

    The count is over the query's words, so a word the query uses twice still
    counts once, and a document that repeats a word is not rewarded for it.
    The tokens come from the shared layer's ``tokenize``, which lowercases
    and keeps runs of letters and digits, so punctuation and case never
    change the answer.
    """
    if not isinstance(query, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("the query must be a string")
    if not isinstance(text, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("the text must be a string")
    words = set(tokenize(query))
    if not words:
        return 0
    document_words = set(tokenize(text))
    return len(words & document_words)


def build_hybrid_index(documents: list[HybridDocument]) -> HybridIndex:
    """Build the hybrid index from a list of documents.

    Two documents with the same id would make the text lookup ambiguous, and
    a document with no text would be invisible to the keyword half, so both
    are refused.
    """
    if not isinstance(documents, list):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("build_hybrid_index takes a list of documents")
    ids: list[str] = []
    vectors: list[list[float]] = []
    texts: dict[str, str] = {}
    for document in documents:
        if not isinstance(document, dict):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise TypeError("every document must be a dict")
        entry_id = document.get("id")
        if not isinstance(entry_id, str):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise TypeError("every document needs a string id")
        if entry_id in texts:
            raise ValueError(f"two documents share the id {entry_id}")
        text = document.get("text")
        if not isinstance(text, str) or not text:  # pyright: ignore[reportUnnecessaryIsInstance]
            raise ValueError(f"{entry_id} has no text for the keyword half")
        vector = document.get("vector")
        if not isinstance(vector, list):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise TypeError(f"{entry_id} needs a vector")
        ids.append(entry_id)
        vectors.append(list(vector))
        texts[entry_id] = text
    return {"ids": ids, "vectors": vectors, "texts": texts}


def hybrid_search(
    index: HybridIndex,
    query_text: str,
    query_vector: list[float],
    k: int,
    options: HybridOptions | None = None,
) -> list[HybridHit]:
    """Search the hybrid index and return the ``k`` best documents.

    Every document in the index is scored on both halves, and the combined
    score decides the order. A tie keeps the index's own order, so the same
    inputs always give the same answer.
    """
    if not isinstance(index, dict):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("hybrid_search takes a hybrid index")
    if not isinstance(query_text, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("the query text must be a string")
    if not isinstance(query_vector, list):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("the query vector must be a list of numbers")
    if not isinstance(k, int) or isinstance(k, bool) or k < 1:  # pyright: ignore[reportUnnecessaryIsInstance]
        raise ValueError("k must be a number of at least 1")
    settings = options or {}
    dense_weight = settings.get("denseWeight", DEFAULT_DENSE_WEIGHT)
    keyword_weight = settings.get("keywordWeight", DEFAULT_KEYWORD_WEIGHT)
    if not isinstance(dense_weight, (int, float)) or isinstance(  # pyright: ignore[reportUnnecessaryIsInstance]
        dense_weight, bool
    ):
        raise TypeError("the weights must be numbers")
    if not isinstance(keyword_weight, (int, float)) or isinstance(  # pyright: ignore[reportUnnecessaryIsInstance]
        keyword_weight, bool
    ):
        raise TypeError("the weights must be numbers")

    ids: list[str] = list(index.get("ids", []))
    # The index's vectors are read as they are: the `None` check below skips
    # an entry whose vector is missing.
    vectors: list[Any] = list(index.get("vectors", []))
    texts: dict[str, str] = dict(index.get("texts", {}))

    hits: list[HybridHit] = []
    for position, entry_id in enumerate(ids):
        vector = vectors[position]
        if vector is None:
            continue
        dense_score = cosine_similarity(query_vector, vector)
        keyword = keyword_score(query_text, texts.get(entry_id, ""))
        hits.append(
            {
                "id": entry_id,
                "score": dense_weight * dense_score + keyword_weight * keyword,
                "denseScore": dense_score,
                "keywordScore": keyword,
            }
        )
    order = {entry_id: position for position, entry_id in enumerate(ids)}
    hits.sort(key=lambda hit: (-float(hit["score"]), order[str(hit["id"])]))
    return hits[:k]


def measure_hybrid(
    dense: list[dict[str, Any]],
    hybrid: list[dict[str, Any]],
    k: int,
) -> HybridReport:
    """Measure the dense ranking and the hybrid ranking, and report the change.

    The two rankings are the same queries, ranked two ways, so the change is
    the difference between the two measurements and nothing else.
    """
    if not isinstance(dense, list) or not isinstance(hybrid, list):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("measure_hybrid takes two lists of ranked queries")
    dense_metrics: RankingMetrics = {
        "recallAtK": recall_at_k(dense, k),
        "meanReciprocalRank": mean_reciprocal_rank(dense),
    }
    hybrid_metrics: RankingMetrics = {
        "recallAtK": recall_at_k(hybrid, k),
        "meanReciprocalRank": mean_reciprocal_rank(hybrid),
    }
    return {
        "dense": dense_metrics,
        "hybrid": hybrid_metrics,
        "change": {
            "recallAtK": hybrid_metrics["recallAtK"] - dense_metrics["recallAtK"],
            "meanReciprocalRank": hybrid_metrics["meanReciprocalRank"]
            - dense_metrics["meanReciprocalRank"],
        },
    }
