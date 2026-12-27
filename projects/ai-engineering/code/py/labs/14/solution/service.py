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
part of the prompt the generation step sends. ``buildRequestBody`` is the one
place a request body is built, and a checkpoint test reads it to prove the
gold answer is not in it.

The TypeScript twin is ``code/ts/labs/14/solution/service.ts``. The two agree
name for name, argument for argument, and value for value.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, TypedDict, cast

from retrieval import (
    ScoredId,
    VectorIndex,
    buildCorpusIndex,
    chunk,
    embed,
    loadCorpus,
    retrieve,
)

from shared.live import live_provider
from shared.metrics.metrics import RetrievalMetrics, retrievalMetrics
from shared.prompts.builder import BuiltPrompt, PromptParts, buildPrompt
from shared.retrieval import IndexEntry, RetrieveOptions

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
    #: The prompt the generation step was given.
    prompt: BuiltPrompt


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

    The context section is the retrieved chunks, joined under their ids. The
    **gold answer is not here**: the reference answer is never part of the
    prompt.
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

    The service is constructed once and then answers many questions, because
    the index is the expensive part and it is the same for every question.
    """

    def __init__(self) -> None:
        self.index: VectorIndex = buildCorpusIndex()

    def retrieve(self, question: str, options: RagOptions | None = None) -> list[ScoredId]:
        """The chunks a question retrieves, best first.

        The question is embedded with the shared embedder -- a lookup over the
        corpus's precomputed vectors, not a model running -- and the shared
        search returns the top ``k``. The caller's tenant and groups are part
        of the search, not a later display filter: a document the caller may
        not read is never scored or ranked. With no identity the service
        denies the request rather than failing open.
        """
        opts: RagOptions = options or {}
        tenant = opts.get("tenantId", "")
        groups = opts.get("groups", [])
        if not tenant or not groups:
            raise ValueError("retrieve needs the caller's tenant and groups")
        granted = set(groups)
        k = opts.get("k", DEFAULT_K)
        query = embed(question)

        def _may_read(entry: IndexEntry) -> bool:
            return entry.get("tenantId") == tenant and bool(
                set(entry.get("accessGroups") or []) & granted
            )

        retrieve_opts: RetrieveOptions = {"k": k, "filter": _may_read}
        return retrieve(query, self.index, retrieve_opts)

    def answer(self, question: str, options: RagOptions | None = None) -> RagAnswer:
        """Answer a question.

        The answer comes from the recording, so the lab needs no network and no
        key. The citations come from the retrieval, so they are the chunks this
        question actually found.
        """
        opts: RagOptions = options or {}
        retrieved = self.retrieve(question, opts)
        corpus = loadCorpus()
        citations: list[Citation] = []
        for result in retrieved:
            document = next(
                (entry for entry in corpus["documents"] if entry["id"] == result["id"]),
                None,
            )
            pieces = chunk(
                (document["text"] if document is not None else ""),
                {
                    "chunkSize": CHUNK_SIZE,
                    "overlap": OVERLAP,
                    "documentId": result["id"],
                },
            )
            piece = pieces[0] if pieces else None
            citations.append(
                {
                    "docId": result["id"],
                    "chunkId": piece["id"] if piece is not None else f"{result['id']}-0",
                    "text": (
                        piece["text"]
                        if piece is not None
                        else (document["text"] if document is not None else "")
                    ),
                    "score": result["score"],
                }
            )

        build_options: dict[str, Any] = {}
        price = opts.get("pricePerMillionTokens")
        if price is not None:
            build_options["pricePerMillionTokens"] = price
        prompt = buildPrompt(buildPromptParts(question, citations), build_options)

        reply = next((entry for entry in REPLIES if entry["question"] == question), None)
        live = live_provider()
        if live is not None:
            # LIVE=1: the same request body goes to a local model instead.
            answer_text = live.chat(buildRequestBody(prompt)["messages"])["text"]
        elif reply is None:
            raise ValueError(
                f"no recording for that question: {question}. "
                "The lab replays recordings; run with LIVE=1 against a local model "
                "(see Run the code) to ask a model instead."
            )
        else:
            answer_text = reply["answer"]
        # The relevant documents: the recording's, or the corpus question's.
        relevant: list[str] = (
            [citation["docId"] for citation in reply["citations"]]
            if reply is not None
            else next(
                (
                    [str(doc_id) for doc_id in entry["relevantDocIds"]]
                    for entry in loadCorpus()["questions"]
                    if entry["text"] == question
                ),
                cast(list[str], []),
            )
        )

        return {
            "answer": answer_text,
            "citations": citations,
            "retrieved": retrieved,
            "prompt": prompt,
            "metrics": retrievalMetrics(
                [
                    {
                        "ranked": [result["id"] for result in retrieved],
                        "relevant": relevant,
                    }
                ],
                opts.get("k", DEFAULT_K),
            ),
        }


def measureRetrieval(k: int = DEFAULT_K) -> dict[str, Any]:
    """Measure the retrieval on the held-out test split.

    The test split is the split that was never used to fit anything, so it is
    the split a reader measures on. Every question in it is asked against the
    shared corpus, and the metrics come from the shared measurement layer.
    """
    corpus = loadCorpus()
    index = buildCorpusIndex()
    questions = [question for question in corpus["questions"] if question["split"] == "test"]
    per_question: list[dict[str, Any]] = []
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
                "text": question["text"],
                "relevantDocIds": list(question["relevantDocIds"]),
                "ranked": [result["id"] for result in ranked],
                "hits": hits,
                "reciprocalRank": 0 if first_hit == -1 else 1 / (first_hit + 1),
            }
        )
    queries = [
        {"ranked": row["ranked"], "relevant": row["relevantDocIds"]}
        for row in per_question
    ]
    return {"metrics": retrievalMetrics(queries, k), "perQuestion": per_question}
