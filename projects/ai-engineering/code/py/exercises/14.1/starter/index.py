"""Exercise 14.1 · change the chunk size and watch the citation move.

Lab 14 retrieves documents, cuts them into chunks and hands the chunks to
the model as the context. The chunk size is the one knob that changes what
the model actually sees, and this exercise is about what that costs.

The claim the exercise makes is a two-part one, and both halves are measured
here:

1. **Document recall does not move.** The retrieval ranks *documents*, so the
   chunk size cannot change which documents come back. Recall@k is a
   property of the ranking, not of the cut.
2. **Evidence coverage does move.** The chunk the model is handed is the
   *first* chunk of the retrieved document, and a smaller chunk holds less
   text. When the sentence that answers the question falls outside the first
   chunk, the answer is gone even though the right document is still at the
   top of the ranking. This is the failure RAG systems have that a
   document-level metric cannot see.

Both are measured on the **held-out test split** of the 100 Kestrel
questions, the same twelve questions Lab 14 measures on, and with the shared
retrieval layer's chunker (``chunk``, from ``code/py/shared/retrieval/``) and
the shared measurement layer's ``retrievalMetrics`` -- never a private copy.

**YOUR CHANGE:** implement ``chunk_size_report`` and
``compare_chunk_sizes``.

The starter raises ``NotImplementedError`` everywhere, and it raises it from
the function bodies, so a reader who has not done the work yet sees the
exercise's own TODO rather than an import error.

The TypeScript twin is ``code/ts/exercises/14.1/starter/index.ts`` and the
two agree name for name and value for value.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, TypedDict

from shared.metrics import RetrievalMetrics, retrievalMetrics
from shared.retrieval import (
    buildCorpusIndex,
    chunk,
    embed,
    loadCorpus,
    retrieve,
)

QUESTIONS_FILE = (
    Path(__file__).resolve().parents[4]
    / "shared"
    / "kestrel"
    / "full"
    / "questions.jsonl"
)

# The chunk size the lab cuts documents at.
DEFAULT_CHUNK_SIZE = 400

# The overlap the lab cuts documents at.
DEFAULT_OVERLAP = 80

# How many documents the retrieval keeps.
DEFAULT_K = 3


class ChunkSizeRow(TypedDict):
    """One question's row of the report."""

    id: str
    text: str
    ranked: list[str]
    relevantDocIds: list[str]
    documentHit: bool
    citationChunkId: str | None
    citationText: str
    evidenceInCitation: bool


class ChunkSizeReport(TypedDict):
    """The whole report for one chunk size."""

    chunkSize: int
    overlap: int
    k: int
    documentRecall: RetrievalMetrics
    evidenceCoverage: float
    questionCount: int
    rows: list[ChunkSizeRow]


def load_evidence_quotes() -> dict[str, str]:
    """The Kestrel questions' own evidence quote.

    The quote is a verbatim span of the source document, written down by a
    person. It is what a correct answer has to be findable in, so it is what
    this exercise measures coverage against. It is read from the full dataset
    directly, bypassing the retrieval layer on purpose: the retrieval layer's
    corpus carries no answer field at all, so it cannot leak what it never
    loads.
    """
    quotes: dict[str, str] = {}
    for line in QUESTIONS_FILE.read_text(encoding="utf-8").splitlines():
        trimmed = line.strip()
        if not trimmed or trimmed.startswith("#"):
            continue
        row: dict[str, Any] = json.loads(trimmed)
        evidence: list[dict[str, Any]] = row.get("evidence") or []
        first_quote = evidence[0].get("quote") if evidence else None
        if isinstance(first_quote, str) and first_quote:
            quotes[str(row["id"])] = first_quote
    return quotes


def chunk_size_report(
    chunk_size: int = DEFAULT_CHUNK_SIZE,
    overlap: int = DEFAULT_OVERLAP,
    k: int = DEFAULT_K,
) -> ChunkSizeReport:
    """The report for one chunk size.

    - ``chunk_size`` and ``overlap`` are the shared chunker's options. An
      overlap at or above the chunk size raises a ``ValueError``, because the
      window would never advance.
    - The retrieval is the shared layer's: embed the question, search the
      corpus index, keep the top ``k``.
    - The document-level metric is the shared ``retrievalMetrics`` over the
      twelve held-out test questions.
    - The citation is the **first** chunk of the **best** retrieved document,
      which is what Lab 14 hands the model.
    - ``evidenceCoverage`` counts the questions whose first chunk carries the
      evidence quote.
    """
    raise NotImplementedError(
        "not implemented yet: retrieve with shared.retrieval.retrieve, cut "
        "with shared.retrieval.chunk, and measure with "
        "shared.metrics.retrievalMetrics"
    )


def compare_chunk_sizes(
    sizes: list[int] | None = None,
    overlap: int = DEFAULT_OVERLAP,
    k: int = DEFAULT_K,
) -> list[ChunkSizeReport]:
    """The report at several chunk sizes, so they can be compared side by side.

    The sizes are given in ascending order and the report keeps that order.
    """
    raise NotImplementedError(
        "not implemented yet: call chunk_size_report for each size"
    )


# Keep the imports the reader needs visible in the starter: the shared
# chunker, the shared retrieval and the shared metrics are the tools.
__all__ = [
    "DEFAULT_CHUNK_SIZE",
    "DEFAULT_K",
    "DEFAULT_OVERLAP",
    "ChunkSizeReport",
    "ChunkSizeRow",
    "buildCorpusIndex",
    "chunk",
    "chunk_size_report",
    "compare_chunk_sizes",
    "embed",
    "loadCorpus",
    "load_evidence_quotes",
    "retrievalMetrics",
    "retrieve",
]
