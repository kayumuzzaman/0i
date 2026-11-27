"""Exercise 12.3, the reference solution: Matryoshka truncation.

Some embedding models are trained so that the **first** ``d`` dimensions of
their vector are, on their own, a good embedding of the text. The shape is
named after the Russian nesting dolls: the big vector contains the small one,
which contains a smaller one still. Take the first 64 dimensions of a
384-dimensional vector and you still have a usable vector -- just a smaller
one, and four times less to store.

That is the trade this exercise measures. The vectors are the book's own,
produced by the pinned model and shipped in
``code/shared/kestrel/full/embeddings.json``, so nothing is downloaded and
nothing is embedded here.

``truncate`` cuts the vector, ``search_at`` ranks at that width, and
``recall_curve`` walks the widths. The scoring is the shared layer's
``cosineSimilarity`` and the measurement is the shared metrics module's
``recallAtK``: no private copy of either (R24, R25).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import TypedDict

from shared.metrics.metrics import RankedQuery, recallAtK
from shared.retrieval import cosineSimilarity

EMBEDDINGS_FILE = (
    Path(__file__).resolve().parents[4] / "shared" / "kestrel" / "full" / "embeddings.json"
)
QUESTIONS_FILE = (
    Path(__file__).resolve().parents[4] / "shared" / "kestrel" / "full" / "questions.jsonl"
)

#: Bytes per dimension for an ordinary 32-bit float vector.
FLOAT32_BYTES = 4


class CorpusEntry(TypedDict):
    id: str
    vector: list[float]


class CorpusQuestion(TypedDict):
    id: str
    vector: list[float]
    relevant: list[str]


class Corpus(TypedDict):
    documents: list[CorpusEntry]
    questions: list[CorpusEntry]
    testQuestions: list[CorpusQuestion]


class SearchResult(TypedDict):
    id: str
    ranked: list[str]
    relevant: list[str]
    found: int


class CurvePoint(TypedDict):
    dimensions: int
    recallAtK: float
    bytes: int


def load_corpus() -> Corpus:
    """The shipped corpus: the documents, the questions and the test split.

    The documents and the questions come from the pinned model's vectors in
    ``embeddings.json``; the relevance labels and the split come from
    ``questions.jsonl``. Only the ``test`` split is returned in
    ``testQuestions``: a measurement on the training split is not a result.
    """
    payload = json.loads(EMBEDDINGS_FILE.read_text(encoding="utf-8"))
    documents: list[CorpusEntry] = [
        {"id": row["id"], "vector": row["vector"]}
        for row in payload["records"]
        if row["kind"] == "documents"
    ]
    vectors = {
        row["id"]: row["vector"]
        for row in payload["records"]
        if row["kind"] == "questions"
    }
    all_questions: list[CorpusQuestion] = []
    test_questions: list[CorpusQuestion] = []
    for line in QUESTIONS_FILE.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        row = json.loads(line)
        question: CorpusQuestion = {
            "id": row["id"],
            "vector": vectors[row["id"]],
            "relevant": list(row["relevant_doc_ids"]),
        }
        all_questions.append(question)
        if row["split"] == "test":
            test_questions.append(question)
    questions_list: list[CorpusEntry] = [
        {"id": question["id"], "vector": question["vector"]}
        for question in all_questions
    ]
    return {
        "documents": documents,
        "questions": questions_list,
        "testQuestions": test_questions,
    }


def truncate(vector: list[float], dimensions: int) -> list[float]:
    """The first ``dimensions`` dimensions of ``vector``.

    Raises ``ValueError`` for a ``dimensions`` below 1 or above the vector's
    own length.
    """
    if dimensions < 1:
        raise ValueError("dimensions must be at least 1")
    if dimensions > len(vector):
        raise ValueError(f"the vector has only {len(vector)} dimensions")
    return vector[:dimensions]


def search_at(corpus: Corpus, dimensions: int, k: int = 5) -> list[SearchResult]:
    """Every held-out question, ranked at ``dimensions``, and how many of its
    relevant documents the top ``k`` holds.

    The ranking is by descending cosine similarity, with the document id in
    ascending order as the tie-break, so two runs give the same list.

    Raises ``ValueError`` for a ``k`` below 1.
    """
    if k < 1:
        raise ValueError("k must be at least 1")
    results: list[SearchResult] = []
    for question in corpus["testQuestions"]:
        query = truncate(question["vector"], dimensions)
        scored: list[tuple[float, str]] = []
        for document in corpus["documents"]:
            score = cosineSimilarity(query, truncate(document["vector"], dimensions))
            scored.append((score, document["id"]))
        scored.sort(key=lambda pair: (-pair[0], pair[1]))
        ranked = [doc_id for _score, doc_id in scored[:k]]
        relevant = list(question["relevant"])
        found = len(set(ranked) & set(relevant))
        results.append(
            {
                "id": question["id"],
                "ranked": ranked,
                "relevant": relevant,
                "found": found,
            }
        )
    return results


def recall_at(corpus: Corpus, dimensions: int, k: int = 5) -> float:
    """The recall@``k`` of the held-out split at ``dimensions``.

    Uses the shared metrics module's ``recallAtK``.
    """
    queries: list[RankedQuery] = [
        {"ranked": entry["ranked"], "relevant": entry["relevant"]}
        for entry in search_at(corpus, dimensions, k)
    ]
    return recallAtK(queries, k)


def recall_curve(corpus: Corpus, dimensions: list[int], k: int = 5) -> list[CurvePoint]:
    """The recall@``k`` and the storage cost at each width.

    The bytes are the whole corpus at 4 bytes per dimension: ``40
    documents x dimensions x 4``.
    """
    curve: list[CurvePoint] = []
    for width in dimensions:
        curve.append(
            {
                "dimensions": width,
                "recallAtK": recall_at(corpus, width, k),
                "bytes": len(corpus["documents"]) * width * FLOAT32_BYTES,
            }
        )
    return curve
