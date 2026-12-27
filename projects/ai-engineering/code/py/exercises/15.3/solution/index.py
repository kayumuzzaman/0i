"""Exercise 15.3, the reference solution: measure contextual retrieval."""

from __future__ import annotations

import re
from typing import TypedDict

from shared.metrics import RankedQuery, recallAtK
from shared.retrieval import (
    Corpus,
    CorpusDocument,
    VectorIndex,
    buildIndex,
    chunk,
    embed,
    hashVector,
    searchIndex,
)


class ContextualComparisonReport(TypedDict):
    """What ``compareContextualRetrieval`` found."""

    questions: int
    k: int
    plainRecallAtK: float
    contextualRecallAtK: float


class ContextualOptions(TypedDict, total=False):
    k: int
    chunkSize: int
    overlap: int


def _summarize_document(document: CorpusDocument) -> str:
    """The one-line summary of a document: its title and its first sentence.

    The same rule the Chapter 15 lab uses, rebuilt here because this
    exercise is about *measuring* the technique, not about importing the
    lab's own implementation of it.
    """
    title = document["title"]
    body = document["text"].strip()
    without_title = (
        body[len(title) + 1 :].strip() if body.startswith(f"{title}\n") else body
    )
    match = re.search(r"[.!?](?:\s|$)", without_title)
    first_sentence = (
        without_title.strip() if match is None else without_title[: match.start() + 1].strip()
    )
    return f"{title}: {first_sentence}"


def _build_chunk_index(
    documents: list[CorpusDocument],
    chunk_size: int,
    overlap: int,
    contextual: bool,
) -> tuple[VectorIndex, dict[str, str]]:
    """Build a chunk-level index over the corpus, with or without the
    contextual summary."""
    vectors: list[list[float]] = []
    ids: list[str] = []
    doc_id_by_chunk: dict[str, str] = {}
    for document in documents:
        summary = _summarize_document(document) if contextual else ""
        pieces = chunk(
            document["text"],
            {"chunkSize": chunk_size, "overlap": overlap, "documentId": document["id"]},
        )
        for piece in pieces:
            text = f"{summary}\n{piece['text']}" if contextual else piece["text"]
            # Chunk text is not in the corpus. `hashVector` is the documented
            # generator of the corpus vectors, and it is exactly what `embed`
            # returns for a text the corpus does not hold; calling it directly
            # says that a chunk is hashed on its own words. (An earlier
            # `embed` returned the nearest stored vector instead, often the
            # whole document's or a held-out question's.)
            vectors.append(hashVector(text))
            ids.append(piece["id"])
            doc_id_by_chunk[piece["id"]] = document["id"]
    return buildIndex(vectors, ids), doc_id_by_chunk


def _ranked_documents(
    index: VectorIndex,
    doc_id_by_chunk: dict[str, str],
    query: list[float],
    k: int,
) -> list[str]:
    """Search a chunk-level index and return the first ``k`` *distinct
    documents*."""
    hits = searchIndex(index, query, len(index["ids"]))
    seen: set[str] = set()
    ranked: list[str] = []
    for hit in hits:
        doc_id = doc_id_by_chunk.get(hit["id"])
        if doc_id is None or doc_id in seen:
            continue
        seen.add(doc_id)
        ranked.append(doc_id)
        if len(ranked) >= k:
            break
    return ranked


def compareContextualRetrieval(
    corpus: Corpus,
    options: ContextualOptions | None = None,
) -> ContextualComparisonReport:
    """Measure recall@k on the corpus's held-out questions, once with plain
    chunks and once with contextual chunks, and report both.
    """
    opts: ContextualOptions = options or {}
    k = opts.get("k", 5)
    chunk_size = opts.get("chunkSize", 60)
    overlap = opts.get("overlap", 10)

    test_questions = [q for q in corpus["questions"] if q["split"] == "test"]

    plain_index, plain_map = _build_chunk_index(
        corpus["documents"], chunk_size, overlap, False
    )
    contextual_index, contextual_map = _build_chunk_index(
        corpus["documents"], chunk_size, overlap, True
    )

    plain_queries: list[RankedQuery] = []
    contextual_queries: list[RankedQuery] = []
    for question in test_questions:
        query_vector = embed(question["text"])
        plain_queries.append(
            {
                "ranked": _ranked_documents(plain_index, plain_map, query_vector, k),
                "relevant": question["relevantDocIds"],
            }
        )
        contextual_queries.append(
            {
                "ranked": _ranked_documents(
                    contextual_index, contextual_map, query_vector, k
                ),
                "relevant": question["relevantDocIds"],
            }
        )

    return {
        "questions": len(test_questions),
        "k": k,
        "plainRecallAtK": recallAtK(plain_queries, k),
        "contextualRecallAtK": recallAtK(contextual_queries, k),
    }
