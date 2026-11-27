"""EXAMPLE: Matryoshka truncation, and what it costs you.

Some embedding models are trained so that the **first** ``d`` dimensions of
their vector are, on their own, a good embedding of the text. Take the first
64 dimensions of a 384-dimensional vector and you still have a usable vector
-- just a smaller one, and a quarter of the storage.

This example measures the trade on the book's own held-out split: the 12
Kestrel questions in the ``test`` split, the 40 Kestrel documents, and the
pinned model's 384-dimensional vectors, all shipped. The scoring is the
shared layer's ``cosineSimilarity`` and the measurement is the shared metrics
module's ``recallAtK`` -- no private copy of either.

Run it with ``uv run python examples/12/matryoshka.py``. The output is
recorded in ``matryoshka.txt``, and the TypeScript twin prints the same lines.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import TypedDict

#: ``code/py`` itself, so ``shared.retrieval`` imports by name.
PY_ROOT = Path(__file__).resolve().parent.parents[1]
if str(PY_ROOT) not in sys.path:
    sys.path.insert(0, str(PY_ROOT))

from shared.metrics.metrics import RankedQuery, recallAtK
from shared.retrieval import cosineSimilarity

#: The book's own Kestrel fixtures, one level up from ``code/py``.
KESTREL_ROOT = PY_ROOT.parent / "shared" / "kestrel" / "full"
EMBEDDINGS_FILE = KESTREL_ROOT / "embeddings.json"
QUESTIONS_FILE = KESTREL_ROOT / "questions.jsonl"

WIDTHS = [384, 256, 128, 96, 64, 32, 16, 8]
K = 5
#: Bytes per dimension for an ordinary 32-bit float vector.
FLOAT32_BYTES = 4


class Question(TypedDict):
    id: str
    vector: list[float]
    relevant: list[str]


class Document(TypedDict):
    id: str
    vector: list[float]


def load_test_questions() -> list[Question]:
    """The held-out questions and their vectors, from the shipped files."""
    payload = json.loads(EMBEDDINGS_FILE.read_text(encoding="utf-8"))
    vectors = {
        row["id"]: row["vector"]
        for row in payload["records"]
        if row["kind"] == "questions"
    }
    questions: list[Question] = []
    for line in QUESTIONS_FILE.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        row = json.loads(line)
        if row["split"] != "test":
            continue
        questions.append(
            {
                "id": row["id"],
                "vector": vectors[row["id"]],
                "relevant": list(row["relevant_doc_ids"]),
            }
        )
    return questions


def load_documents() -> list[Document]:
    """The document vectors, from the shipped file."""
    payload = json.loads(EMBEDDINGS_FILE.read_text(encoding="utf-8"))
    return [
        {"id": row["id"], "vector": row["vector"]}
        for row in payload["records"]
        if row["kind"] == "documents"
    ]


# region curve
documents = load_documents()
questions = load_test_questions()

print(
    f"Held-out split: {len(questions)} questions, {len(documents)} documents, "
    f"recall@{K}."
)
print()
print("dims  recall@5  bytes   KiB")

for width in WIDTHS:
    queries: list[RankedQuery] = []
    for question in questions:
        query = question["vector"][:width]
        scored = [
            (cosineSimilarity(query, document["vector"][:width]), document["id"])
            for document in documents
        ]
        scored.sort(key=lambda pair: (-pair[0], pair[1]))
        queries.append(
            {
                "ranked": [doc_id for _score, doc_id in scored[:K]],
                "relevant": question["relevant"],
            }
        )
    recall = recallAtK(queries, K)
    bytes_ = len(documents) * width * FLOAT32_BYTES
    print(
        f"{width:>4}  {recall:.4f}  {bytes_:>6}  {bytes_ / 1024 + 1e-9:>6.1f}"
    )
# endregion curve
