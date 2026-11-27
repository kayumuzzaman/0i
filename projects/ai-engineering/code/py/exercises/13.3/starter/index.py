"""Exercise 13.3: hybrid search — the starter.

Chapter 13's lab searched the corpus with a dense vector search. That is
what a vector database does, and it is very good at finding documents that
*mean* the same thing. It is not so good at finding the document that
contains the exact word the reader typed: a dense vector has no words in it,
so a rare term like ``idempotency`` gets averaged into the same 64 numbers as
everything else.

**Hybrid search** is the fix. You run two searches — one dense, one by
keyword — and combine their scores. The dense half finds the paraphrase; the
keyword half finds the exact term. The combined ranking gets the best of
both.

YOUR CHANGE: implement ``keyword_score``, ``build_hybrid_index``,
``hybrid_search`` and ``measure_hybrid``.

## The mental model

- The **dense score** is the cosine similarity from the shared retrieval
  layer: between the query's vector and the document's vector.
- The **keyword score** is a count: how many of the query's words the
  document also has. It is 0 for a document with none of them.
- The **combined score** is the weighted sum of the two:

  > ``score = dense_weight * dense_score + keyword_weight * keyword_score``

  The default weights are ``0.7`` for the dense half and ``0.3`` for the
  keyword half. The weights are what you tune: the more the query looks like
  a keyword query, the more weight the keyword half gets.

## The contract

``keyword_score(query, text)`` returns the number of the query's words the
text also has. It is case-insensitive, it ignores punctuation, and it is 0
when the query has no words or the text is empty.

``build_hybrid_index(documents)`` takes a list of ``{"id", "text",
"vector"}`` and returns the hybrid index:

- ``ids``: the document ids, in the order they were given.
- ``vectors``: the vectors, in the same order.
- ``texts``: each document's text, keyed by id.

It refuses two documents with the same id, and a document with no text: both
are ``ValueError``s.

``hybrid_search(index, query_text, query_vector, k, options=None)`` searches:

- ``hits``: the ``k`` best documents, best first. Each hit has:
  - ``id``: the document's id;
  - ``score``: the combined score;
  - ``denseScore``: the cosine similarity;
  - ``keywordScore``: the keyword count.
- The ``options`` are ``denseWeight`` and ``keywordWeight``; both default to
  ``0.7`` and ``0.3``.

``measure_hybrid(dense, hybrid, k)`` measures both rankings and reports the
change. Each of ``dense`` and ``hybrid`` is a list of ``{"ranked",
"relevant"}`` — the shape the shared metrics module takes. The report has:

- ``dense``: ``{"recallAtK", "meanReciprocalRank"}`` for the dense ranking;
- ``hybrid``: ``{"recallAtK", "meanReciprocalRank"}`` for the hybrid ranking;
- ``change``: the difference, hybrid minus dense, for each of the two.

## The rules

1. The keyword score counts a query word once, however many times it appears
   in the document.
2. The combined score is exactly ``dense_weight * dense + keyword_weight *
   keyword``, with the weights as given.
3. The weights default to ``0.7`` and ``0.3``.
4. The ranking is by the combined score, and a tie keeps the index's own
   order.
5. A ``k`` below 1 is refused: TypeScript rejects with a ``RangeError``,
   Python raises ``ValueError``.
6. The same inputs always give the same answer.

## Use the shared layer

The similarity comes from the shared retrieval layer
(``shared.retrieval``): use ``cosine_similarity`` for the dense half, and
``tokenize`` for the keyword half. The metrics come from the shared metrics
module (``shared.metrics``): use ``recall_at_k`` and
``mean_reciprocal_rank``.

Do not write your own cosine similarity, your own tokeniser or your own
recall: Chapter 12 embeds, Chapter 13 searches, and Chapter 14 measures, and
they must all give the same number for the same query or a reader moving
between them would meet two different answers.

The TypeScript twin lives in ``code/ts/exercises/13.3/starter/index.ts`` and
the two agree name for name and value for value.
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
    """
    raise NotImplementedError("not implemented yet")


def build_hybrid_index(documents: list[HybridDocument]) -> HybridIndex:
    """Build the hybrid index from a list of documents."""
    raise NotImplementedError("not implemented yet")


def hybrid_search(
    index: HybridIndex,
    query_text: str,
    query_vector: list[float],
    k: int,
    options: HybridOptions | None = None,
) -> list[HybridHit]:
    """Search the hybrid index and return the ``k`` best documents."""
    raise NotImplementedError("not implemented yet")


def measure_hybrid(
    dense: list[dict[str, Any]],
    hybrid: list[dict[str, Any]],
    k: int,
) -> HybridReport:
    """Measure the dense ranking and the hybrid ranking, and report the change."""
    raise NotImplementedError("not implemented yet")
