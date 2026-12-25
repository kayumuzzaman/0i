"""Chapter 14's example: the RAG pipeline, end to end, in one file.

Run it with ``uv run python examples/14/pipeline.py``. The output is
recorded in ``pipeline.txt``, and the TypeScript twin prints the same lines.

The pipeline is the lab's, without the lab's ceremony: a question comes in,
the shared retrieval layer finds the documents that might answer it, the
shared chunker cuts them, the shared prompt builder assembles the prompt, and
the recorded generation replays the answer.

**Everything here is offline.** The generation step replays a recording from
``assets/data/chapter14-generation.js``; there is no network call, no key and
no provider. The retrieval is the shared layer's, and the vectors it searches
are the precomputed ones the shipped corpus holds: the embedding is a
**lookup** over them, not a model running in-process.

The measurement at the end is the shared measurement layer's, over the
**held-out test split** of the 100 Kestrel questions: the split that was
never used to fit or select anything.

The TypeScript twin is ``code/ts/examples/14/pipeline.ts``.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

# code/py goes on the path so `shared.prompts` imports by name when the
# example is run directly instead of through pytest.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.metrics import RetrievalMetrics, retrievalMetrics
from shared.prompts import BuiltPrompt, PromptParts, buildPrompt
from shared.retrieval import (
    IndexEntry,
    RetrieveOptions,
    ScoredId,
    buildCorpusIndex,
    chunk,
    embed,
    loadCorpus,
    retrieve,
)

GENERATION_FILE = (
    Path(__file__).resolve().parents[4]
    / "assets"
    / "data"
    / "chapter14-generation.js"
)

PREFIX = "window.CH14_GENERATION = "

# The chunk size the pipeline cuts documents at.
CHUNK_SIZE = 400

# How many characters two neighbouring chunks share.
OVERLAP = 80

# How many documents the retrieval keeps.
K = 3

#: The reader this example answers for: ``kestrel-platform-reader`` from the
#: shipped users dataset (tenant ``kestrel-platform``, groups ``engineering``
#: and ``support``). A RAG service must know who is asking; a reader with no
#: identity is denied instead of seeing every tenant's documents.
READER = {"tenantId": "kestrel-platform", "groups": ["engineering", "support"]}


def load_replies() -> list[dict[str, Any]]:
    source = GENERATION_FILE.read_text(encoding="utf-8").strip()
    start = source.find(PREFIX)
    if start == -1 or not source.endswith(";"):
        raise ValueError("chapter14-generation.js has an unexpected shape")
    payload = json.loads(source[start + len(PREFIX) : -1])
    return payload["replies"]


REPLIES: list[dict[str, Any]] = load_replies()


def retrieve_citations(question: str) -> tuple[list[ScoredId], list[dict[str, Any]]]:
    """Retrieve, chunk and cite, for one question."""
    corpus = loadCorpus()
    index = buildCorpusIndex()
    if not READER["groups"]:
        raise ValueError("no reader identity: deny rather than search every tenant")
    granted = set(READER["groups"])

    def _may_read(entry: IndexEntry) -> bool:
        # The filter is inside the search: a denied document is never scored,
        # never ranked and never enters the prompt.
        return entry.get("tenantId") == READER["tenantId"] and bool(
            set(entry.get("accessGroups") or []) & granted
        )

    opts: RetrieveOptions = {"k": K, "filter": _may_read}
    retrieved = retrieve(embed(question), index, opts)
    citations: list[dict[str, Any]] = []
    for result in retrieved:
        document = next(
            (entry for entry in corpus["documents"] if entry["id"] == result["id"]),
            None,
        )
        if document is None:
            continue
        pieces = chunk(
            document["text"],
            {
                "chunkSize": CHUNK_SIZE,
                "overlap": OVERLAP,
                "documentId": document["id"],
            },
        )
        first = pieces[0] if pieces else None
        citations.append(
            {
                "docId": result["id"],
                "chunkId": first["id"] if first else f"{result['id']}-0",
                "text": first["text"] if first else document["text"],
                "score": result["score"],
            }
        )
    return retrieved, citations


def build_parts(question: str, citations: list[dict[str, Any]]) -> PromptParts:
    """Build the prompt the generation step would send."""
    return {
        "role": "You are the Kestrel support assistant.",
        "task": (
            "Answer the question using only the retrieved context. If the "
            "context does not answer it, say so.\n\n"
            f"Question: {question}"
        ),
        "context": "\n\n".join(
            f"[{citation['chunkId']}]\n{citation['text']}" for citation in citations
        ),
        "constraints": [
            "Use only the retrieved context.",
            "Cite the id of every chunk you used, in square brackets.",
            "Say so plainly when the context does not answer the question.",
        ],
        "outputFormat": "A short paragraph, with the chunk ids in square brackets.",
    }


def answer(question: str) -> tuple[str, list[dict[str, Any]], list[ScoredId], BuiltPrompt]:
    """The whole pipeline for one question."""
    retrieved, citations = retrieve_citations(question)
    prompt = buildPrompt(build_parts(question, citations))
    reply = next((entry for entry in REPLIES if entry["question"] == question), None)
    if reply is None:
        raise ValueError(
            f"no recording for that question: {question}. "
            "The example replays recordings; it does not call a model."
        )
    return reply["answer"], citations, retrieved, prompt


def measure(k: int = K) -> tuple[RetrievalMetrics, list[dict[str, Any]]]:
    """Measure the raw retrieval on the held-out test split.

    This is a property of the index and the queries, not a served answer: no
    reader is being answered here, so no access filter is applied. The served
    path above is always tenant- and group-scoped.
    """
    corpus = loadCorpus()
    index = buildCorpusIndex()
    questions = [q for q in corpus["questions"] if q["split"] == "test"]
    per_question: list[dict[str, Any]] = []
    queries: list[dict[str, Any]] = []
    for question in questions:
        ranked = retrieve(embed(question["text"]), index, {"k": k})
        relevant = set(question["relevantDocIds"])
        hits = sum(1 for result in ranked if result["id"] in relevant)
        first_hit = next(
            (position for position, result in enumerate(ranked) if result["id"] in relevant),
            -1,
        )
        per_question.append(
            {
                "id": question["id"],
                "hits": hits,
                "reciprocalRank": 0 if first_hit == -1 else 1 / (first_hit + 1),
            }
        )
        queries.append(
            {
                "ranked": [result["id"] for result in ranked],
                "relevant": question["relevantDocIds"],
            }
        )
    return retrievalMetrics(queries, k), per_question


question = REPLIES[0]["question"] if REPLIES else ""
the_answer, citations, retrieved, prompt = answer(question)

print("Question")
print("--------")
print(question)
print()
print(f"Reader: {READER['tenantId']} / {', '.join(READER['groups'])}")
print()
print("Retrieved")
print("---------")
for entry in retrieved:
    print(f"{entry['id']}\t{entry['score']:.6f}")
print()
print("Context sent to the model")
print("------------------------")
print(f"{prompt['tokens']} tokens")
print()
print("Answer")
print("------")
print(the_answer)
print()
print("Chunks given to the model")
print("-------------------------")
for citation in citations:
    print(f"{citation['chunkId']}\t{citation['text'][:60]}")
print()
print("Measured on the held-out test split")
print("-----------------------------------")
metrics, per_question = measure(K)
print(f"Questions: {len(per_question)}")
print(f"Recall@{K}: {metrics['recallAtK']:.4f}")
print(f"MRR: {metrics['meanReciprocalRank']:.4f}")
print(f"nDCG: {metrics['ndcg']:.4f}")
