"""The RAG service: the lab's whole pipeline, end to end.

A question comes in, the service retrieves the chunks that might answer it,
builds a prompt with the shared prompt builder, replays the recorded
generation, and returns an answer with its citations and the retrieval
metrics for the run.

**Everything here is offline.** There is no network call, no API key and no
provider: ``generate`` replays a recording. The recordings live in
``assets/data/chapter14-generation.js``, the same file the chapter's page
reads, so the page and the lab can never disagree about the answers.

**The gold answer never reaches a model input.** The reference answer -- the
document ids a person wrote down as the ones that answer a question -- is
used to *measure* the retrieval and to *check* the citations. It is never
part of the prompt the generation step sends.

The TypeScript twin is ``code/ts/labs/14/starter/service.ts``. The two agree
name for name, argument for argument, and value for value.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, TypedDict

from retrieval import (
    ScoredId,
    VectorIndex,
    buildCorpusIndex,
)

from shared.metrics.metrics import RetrievalMetrics
from shared.prompts.builder import BuiltPrompt, PromptParts

#: The recorded replies live in the same file the chapter's page reads.
FILE = (
    Path(__file__).resolve().parents[5] / "assets" / "data" / "chapter14-generation.js"
)

#: The classic script assigns the payload to ``window.CH14_GENERATION``.
PREFIX = "window.CH14_GENERATION = "


class Citation(TypedDict):
    """One citation: the chunk the answer came from."""

    docId: str
    chunkId: str
    text: str
    score: float


class RagAnswer(TypedDict):
    """The answer the service returns."""

    answer: str
    citations: list[Citation]
    retrieved: list[ScoredId]
    metrics: RetrievalMetrics


class RagOptions(TypedDict, total=False):
    """How to answer a question.

    ``tenantId`` and ``groups`` are required at run time: without them the
    service denies the request rather than searching every tenant.
    """

    k: int
    tenantId: str
    groups: list[str]
    pricePerMillionTokens: float


class RecordedReply(TypedDict):
    """One recorded reply: the answer and the chunks it cites."""

    questionId: str
    question: str
    answer: str
    citations: list[dict[str, str]]
    retrieved: list[dict[str, Any]]


class GenerationFile(TypedDict):
    """The shape of the recorded replies file."""

    provenance: str
    chunkSize: int
    overlap: int
    replies: list[RecordedReply]


def loadReplies() -> GenerationFile:
    """Read the recorded replies. The file is a classic script; strip the
    assignment to get JSON."""
    source = FILE.read_text(encoding="utf-8").strip()
    start = source.find(PREFIX)
    if start == -1 or not source.endswith(";"):
        raise ValueError("chapter14-generation.js has an unexpected shape")
    payload: GenerationFile = json.loads(source[start + len(PREFIX) : -1])
    return payload


RECORDINGS = loadReplies()

#: Every recorded reply, in question-id order.
REPLIES: list[RecordedReply] = RECORDINGS["replies"]

#: Where the recordings came from, so the lab can say it out loud.
PROVENANCE: str = RECORDINGS["provenance"]

#: The chunk size the lab cuts documents at.
CHUNK_SIZE: int = RECORDINGS["chunkSize"]

#: How many characters two neighbouring chunks share.
OVERLAP: int = RECORDINGS["overlap"]

#: How many chunks the service retrieves by default.
DEFAULT_K = 3


def buildPromptParts(question: str, retrieved: list[Citation]) -> PromptParts:
    """The parts of the prompt the generation step sends.

    **YOUR CHANGE:** the context section is the retrieved chunks. The **gold
    answer is not here**: the reference answer is never part of the prompt.
    """
    context = "\n\n".join(
        f"[{citation['chunkId']}]\n{citation['text']}" for citation in retrieved
    )
    return {
        "role": "You are the Kestrel support assistant.",
        "task": (
            "Answer the question using only the retrieved context. If the "
            "context does not answer it, say so.\n\n"
            f"Question: {question}"
        ),
        "context": context,
        "constraints": [
            "Use only the retrieved context.",
            "Cite the id of every chunk you used, in square brackets.",
            "Say so plainly when the context does not answer the question.",
        ],
        "outputFormat": "A short paragraph, with the chunk ids in square brackets.",
    }


def buildRequestBody(
    prompt: BuiltPrompt, model: str = "kestrel-rag-recording"
) -> dict[str, Any]:
    """The request body the generation step would send.

    This is the one place a request body is built, so it is the one place the
    "the gold answer never reaches a model input" rule can be checked. The body
    carries the prompt and the model name; it carries no reference answer.
    """
    return {
        "model": model,
        "messages": [{"role": "user", "content": prompt["text"]}],
    }


class RagService:
    """The RAG service: retrieve, build the prompt, generate, cite.

    **YOUR CHANGE:** the retrieval is the empty chunker's job now. Fill
    ``retrieve`` in with the shared layer's ``embed`` and ``retrieve``, and the
    citations with the shared layer's ``chunk``.
    """

    def __init__(self) -> None:
        self.index: VectorIndex = buildCorpusIndex()

    def retrieve(self, question: str, options: RagOptions | None = None) -> list[ScoredId]:
        """The chunks a question retrieves, best first.

        **YOUR CHANGE:** embed the question with the shared embedder -- a
        lookup over the corpus's precomputed vectors, not a model running --
        and search the index with the shared search.
        """
        raise NotImplementedError(
            "not implemented yet: use the shared retrieval layer (shared.retrieval)"
        )

    def answer(self, question: str, options: RagOptions | None = None) -> RagAnswer:
        """Answer a question.

        **YOUR CHANGE:** retrieve, cut the retrieved documents into chunks with
        the shared chunker, build the prompt with the shared builder, and
        return the answer with its citations.
        """
        raise NotImplementedError(
            "not implemented yet: use the shared retrieval layer (shared.retrieval)"
        )


def measureRetrieval(k: int = DEFAULT_K) -> dict[str, Any]:
    """Measure the retrieval on the held-out test split.

    **YOUR CHANGE:** ask every test question against the shared corpus and
    measure with the shared metrics.
    """
    raise NotImplementedError(
        "not implemented yet: use the shared retrieval layer (shared.retrieval)"
    )
