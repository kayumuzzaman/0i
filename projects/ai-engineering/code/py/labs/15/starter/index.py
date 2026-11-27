"""Lab 15 · advanced RAG and document ingestion.

This is the **catch-up starter**: the plain retrieval pipeline of Chapter 14,
shipped so a reader can start Chapter 15 without having finished Chapter 14.
It embeds a question, searches the index and returns the top *k* documents.
That is the "before" of this chapter.

YOUR TASK: add the four steps Chapter 15 teaches.

1. **Parsing.** ``parse_document`` splits a document into chunks and gives
   each chunk a one-line summary of the document it came from, before the
   chunk is embedded. That is contextual retrieval.
2. **Query rewriting.** ``rewrite_query`` turns one question into several
   search queries: the original, a recorded multi-query paraphrase, and a
   recorded instruction-following HyDE response (prompt: the question only).
3. **Reranking.** ``rerank_candidates`` re-orders the retrieved candidates
   with the trained ``shared.reranker`` model: a feature-based learning-to-rank
   model, not a transformer cross-encoder.
4. **Permission-aware retrieval.** ``retrieve_for_user`` must never return a
   document the user may not read. Not "return it and hide it": never return
   it.

The signatures and the error types are fixed by the docstrings below and by
the checkpoint tests; the starter raises ``NotImplementedError`` for the four
steps above.

The retrieval and the reranking are **not** yours to write. They are the
shared layers: ``embed``, ``retrieve``, ``apply_access_filter`` and ``rerank``
from ``shared.retrieval``, and the trained ``rerank`` from ``shared.reranker``.
The TypeScript twins live under ``code/ts/shared/`` and the two agree name for
name and value for value.

The lab runs **offline**: there is no network call, no API key and no model
download anywhere in it.
"""

from __future__ import annotations

import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any, TypedDict

# The lab's own fixtures live two levels up (``code/py/labs/15/lab.py``).
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from lab import (
    CHECKED,
    PROVENANCE,
    AccessCase,
    LabUser,
    RecordedScores,
    RecordedScoreTable,
    corpus,
    documents,
    loadAccessCases,
    loadManagedFileSearchRecording,
    loadRecordedScores,
    loadUsers,
    questions,
    recordedScoresFor,
    recordedScoresForId,
)

# The shared layer is **not** yours to write: ``embed``, ``retrieve``,
# ``applyAccessFilter`` and ``rerank`` all live in ``shared.retrieval``, and
# the shared metrics live in ``shared.metrics``. The TypeScript twin lives in
# ``code/ts/shared/retrieval/index.ts`` and the two agree name for name and
# value for value. They are re-exported here so the reader has them to hand.
from shared.metrics import (
    RankedQuery,
    meanReciprocalRank,
    ndcg,
    recallAtK,
    retrievalMetrics,
)
from shared.reranker import (
    extractFeatures,
    heldOutMetrics,
    loadModel,
    rerankScored,
)
from shared.reranker import (
    rerank as learnedRerank,
)
from shared.reranker import (
    score as learnedScore,
)
from shared.retrieval import (
    AccessFilterOptions,
    Chunk,
    ChunkOptions,
    Corpus,
    CorpusDocument,
    CorpusQuestion,
    RerankedId,
    RerankOptions,
    RetrieveOptions,
    ScoredId,
    VectorIndex,
    applyAccessFilter,
    buildCorpusIndex,
    buildIndex,
    chunk,
    cosineSimilarity,
    embed,
    embedBatch,
    hashVector,
    loadCorpus,
    rerank,
    retrieve,
    searchIndex,
    tokenize,
)

__all__ = [
    "CHECKED",
    "PROVENANCE",
    "AccessCase",
    "AccessFilterOptions",
    "Chunk",
    "ChunkOptions",
    "Corpus",
    "CorpusDocument",
    "CorpusQuestion",
    "LabUser",
    "RankedQuery",
    "RecordedScoreTable",
    "RecordedScores",
    "RerankOptions",
    "RerankedId",
    "RetrieveOptions",
    "ScoredId",
    "VectorIndex",
    "accessCases",
    "applyAccessFilter",
    "buildCorpusIndex",
    "buildIndex",
    "chunk",
    "compareWithManagedFileSearch",
    "corpus",
    "corpusDocuments",
    "cosineSimilarity",
    "documents",
    "embed",
    "embedBatch",
    "evaluate",
    "extractFeatures",
    "hashVector",
    "heldOutMetrics",
    "learnedRerank",
    "learnedScore",
    "loadAccessCases",
    "loadCorpus",
    "loadManagedFileSearchRecording",
    "loadModel",
    "loadRecordedScores",
    "loadUsers",
    "mayRead",
    "meanReciprocalRank",
    "migrateIndex",
    "ndcg",
    "parseDocument",
    "questions",
    "recallAtK",
    "recordedScores",
    "recordedScoresFor",
    "recordedScoresForId",
    "rerank",
    "rerankCandidates",
    "rerankScored",
    "retrievalMetrics",
    "retrieve",
    "retrieveForUser",
    "rewriteQuery",
    "searchIndex",
    "summarize",
    "tokenize",
    "users",
]


class ParsedDocument(TypedDict):
    """One parsed document: the summary its chunks carry, and the chunks."""

    id: str
    title: str
    tenantId: str
    accessGroups: list[str]
    summary: str
    chunks: list[dict[str, str]]


class ParseOptions(TypedDict, total=False):
    """How ``parse_document`` should split a document."""

    chunkSize: int
    overlap: int
    contextual: bool


class RewriteOptions(TypedDict, total=False):
    """How ``rewrite_query`` should rewrite."""

    limit: int
    mode: str


class RetrieveForUserOptions(TypedDict, total=False):
    """How ``retrieve_for_user`` should retrieve."""

    candidateCount: int
    topK: int


class MigrationEntry(TypedDict):
    """One entry of a :class:`MigrationIndex`."""

    id: str
    vector: list[float]
    tenantId: str
    accessGroups: list[str]


class MigrationIndex(TypedDict):
    """One index, in the shape ``migrate_index`` moves between."""

    name: str
    entries: list[MigrationEntry]


class MigrationOptions(TypedDict, total=False):
    """How ``migrate_index`` should migrate."""

    batchSize: int
    now: Callable[[], float]


class MigrationReport(TypedDict):
    """What a migration did."""

    source: str
    target: str
    total: int
    moved: int
    batches: int
    durationMs: float
    cutover: bool


class EvaluationReport(TypedDict):
    """What an evaluation of the pipeline found."""

    split: str
    questions: int
    before: dict[str, float]
    after: dict[str, float]
    k: int


def summarize(document: dict[str, Any]) -> str:
    """The one-line summary of a document: its title and its first sentence.

    The corpus's documents are a title line and one contract sentence, so the
    summary is the title, a colon, and that sentence. It is deliberately
    short: it is prepended to **every** chunk, so a long summary would be
    paid for once per chunk.

    The summary is what ``parseDocument`` prepends to each chunk before the
    chunk is embedded. That is contextual retrieval.
    """
    raise NotImplementedError("Implement summarize")


def parseDocument(
    document: dict[str, Any], options: ParseOptions | None = None
) -> ParsedDocument:
    """Split a document into chunks, each carrying the document's summary.

    - The document's summary is its title and its first sentence, joined
      with a colon: ``"Platform service map: Relay delivers webhooks; ..."``.
    - Each chunk's text is the summary, a newline, and the chunk's own text,
      when ``contextual`` is on (the default). When it is off, the chunk's
      text is the chunk alone.
    - The chunks are cut with the shared ``chunk``, so the two languages cut
      the same way.

    The chunk ids are ``<documentId>-<index>``, counting from 0.
    """
    raise NotImplementedError("Implement parseDocument")


def rewriteQuery(query: str, options: RewriteOptions | None = None) -> list[str]:
    """Rewrite one question into the queries the pipeline actually searches
    with.

    The rewrites are **recorded from the question alone**, so the step runs
    offline: the lab ships a table of rewrites for the corpus's questions, and
    a question that is not in the table is returned unchanged. Each HyDE entry
    holds the exact instruction-following prompt (question only) and its
    recorded response; no gold answer or relevant id reaches either.

    - ``"multi"``: the question, and a paraphrase of it.
    - ``"hyde"``: the question, and the recorded hypothetical document.
    - ``"both"``: the question, the paraphrase and the hypothetical document.

    The original question is always first. The rewrites come back in a
    stable order, and the list never holds the same string twice.
    """
    raise NotImplementedError("Implement rewriteQuery")


def rerankCandidates(
    query: str,
    candidates: list[dict[str, Any]],
    options: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Re-order the retrieved candidates with the trained learning-to-rank model.

    Call ``shared.reranker.rerank(query, candidates)`` for the scores: it
    returns one number per candidate, in the same order. A logistic-regression
    model trained offline from the Kestrel labels produces them from six text
    features; its weights are pinned in ``shared/reranker/model.json``. This is
    not a transformer cross-encoder, and nothing is downloaded or run live.

    - The candidates come back ordered by the model's score, highest first.
    - Every candidate is scored, even one outside the shipped corpus.
    - ``options["topK"]`` keeps the first *k* results. The default is 5.
    """
    raise NotImplementedError("Implement rerankCandidates")


def retrieveForUser(
    query: str,
    user: dict[str, Any],
    options: RetrieveForUserOptions | None = None,
) -> list[dict[str, Any]]:
    """Retrieve for one user, and never return a document they may not read.

    The order of the steps is the whole point:

    1. Retrieve candidates from the index.
    2. Apply the shared access filter, **before** the ranking is built.
    3. Return the survivors.

    The filter runs inside the retrieval, so a document the user may not
    read is never scored, never ranked and never returned. A pipeline that
    retrieved it and then hid it would still have put it in the process's
    memory, and still have logged its id.

    The Kestrel rule is **deny by default**: a document is allowed when the
    user is in the document's tenant **and** shares at least one access
    group with it. There is no wildcard group and no global administrator.
    """
    raise NotImplementedError("Implement retrieveForUser")


def migrateIndex(
    source: MigrationIndex,
    target: MigrationIndex,
    options: MigrationOptions | None = None,
) -> MigrationReport:
    """Move every document of one index into another.

    Two indexes live side by side while the migration runs: the source keeps
    serving reads, and the target fills up in backfill batches.

    - The documents are moved in batches of ``options["batchSize"]``, 10 by
      default.
    - ``report["moved"]`` is how many documents reached the target.
    - ``report["batches"]`` is how many batches it took.
    - ``report["durationMs"]`` is how long it took, measured with
      ``options["now"]``.
    - ``report["cutover"]`` is true when every source document is in the
      target.

    The source index is not modified: the target is a copy, and the cutover
    is the moment the caller switches reads over to it.
    """
    raise NotImplementedError("Implement migrateIndex")


def evaluate(options: dict[str, Any] | None = None) -> EvaluationReport:
    """Measure the pipeline on the labelled questions of one split.

    - The "before" numbers are the plain vector search: ``embed`` the
      question, search the index, take the top *k*.
    - The "after" numbers are the same search with the reranker applied.
    - The metrics are the shared ones: recall@k, MRR and nDCG.
    - The split defaults to ``"test"``, which is held out: nothing in the lab
      is fitted on it.
    """
    raise NotImplementedError("Implement evaluate")


class ManagedComparisonReport(TypedDict):
    """What comparing this lab's pipeline with the recorded managed file search found."""

    ours: dict[str, float]
    managed: dict[str, float]
    betterOn: str


def compareWithManagedFileSearch() -> ManagedComparisonReport:
    """Compare this lab's own pipeline with the recorded managed-file-search
    numbers, on the same held-out split and the same ``k``.

    **The managed side is a synthetic recording, not a live benchmark** -- see
    ``loadManagedFileSearchRecording``'s docstring. The comparison is a
    discussion starter: it is only a fair comparison in the first place
    because both sides are measured against the same held-out questions.
    """
    raise NotImplementedError("Implement compareWithManagedFileSearch")


# ---------------------------------------------------------------------------
# The helpers the lab's own checks use. These are **given**: they read the
# shipped fixtures and apply the Kestrel rule, so a starter that is missing
# them would fail for the wrong reason. The reader's work is the five steps
# above.
# ---------------------------------------------------------------------------


def mayRead(user: dict[str, Any], document: dict[str, Any]) -> bool:
    """Whether a user may read a document, by the Kestrel rule.

    The rule is **deny by default**: the user must be in the document's
    tenant **and** share at least one access group with it. The helper
    exists so the lab's tests can check the rule itself, and so the 400
    shipped access cases can be checked against it.
    """
    if user["tenantId"] != document["tenantId"]:
        return False
    if not document["accessGroups"]:
        return False
    return any(group in user["accessGroups"] for group in document["accessGroups"])


def users() -> list[LabUser]:
    """The corpus's users, read from the shipped fixture."""
    return loadUsers()


def accessCases() -> list[AccessCase]:
    """The 400 shipped access cases."""
    return loadAccessCases()


def recordedScores() -> RecordedScoreTable:
    """The recorded reranker's scores, read from the shipped fixture."""
    return loadRecordedScores()


def corpusDocuments() -> list[CorpusDocument]:
    """The corpus's documents, in id order."""
    return loadCorpus()["documents"]
