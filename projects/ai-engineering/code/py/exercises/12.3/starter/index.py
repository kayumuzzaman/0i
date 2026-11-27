"""Exercise 12.3: Matryoshka truncation.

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

YOUR CHANGE: implement ``truncate``, ``search_at`` and ``recall_curve``.

- ``truncate`` takes the first ``d`` dimensions of a vector.
- ``search_at`` ranks the documents against one question at ``d``
  dimensions and says how many of that question's relevant documents the
  top ``k`` holds.
- ``recall_curve`` walks a list of dimension counts and reports the
  recall@``k`` and the bytes at each one.

Use the shared layer's ``cosineSimilarity`` for the scoring and the shared
metrics module's ``recallAtK`` for the measurement -- do not write your own
similarity or your own recall.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import TypedDict

from shared.metrics.metrics import RankedQuery, recallAtK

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
    # TODO: return vector[:dimensions], refusing a bad dimension count.
    raise NotImplementedError("not implemented yet: truncate the vector")


def search_at(corpus: Corpus, dimensions: int, k: int = 5) -> list[SearchResult]:
    """Every held-out question, ranked at ``dimensions``, and how many of its
    relevant documents the top ``k`` holds.

    Raises ``ValueError`` for a ``k`` below 1.
    """
    # TODO: truncate the question and every document to `dimensions`, score
    # them with the shared cosineSimilarity, rank them, and count how many
    # of each question's relevant documents the top k holds.
    raise NotImplementedError("not implemented yet: search at a width")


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
    # TODO: for each width, measure the recall and work out the bytes.
    raise NotImplementedError("not implemented yet: the curve")
