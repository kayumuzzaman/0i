"""Lab 15 - advanced RAG and document ingestion - the solution.

The starter is the plain retrieval pipeline of Chapter 14. This file adds
the four steps Chapter 15 teaches:

1. **Parsing** -- ``parse_document`` splits a document into chunks and gives
   each chunk a one-line summary of the document it came from, before the
   chunk is embedded. That is contextual retrieval.
2. **Query rewriting** -- ``rewrite_query`` turns one question into several
   search queries: the original, a recorded multi-query paraphrase, and a
   recorded instruction-following HyDE response. Both come from a fixture
   whose prompt holds the question only; no gold answer reaches either.
3. **Reranking** -- ``rerank_candidates`` re-orders the retrieved candidates
   with the trained ``shared.reranker`` model: a feature-based learning-to-rank
   model, not a transformer cross-encoder.
4. **Permission-aware retrieval** -- ``retrieve_for_user`` never returns a
   document the user may not read.

Plus the two operations the chapter needs on top of the pipeline:
``migrate_index`` moves an index into a new one in batches, and ``evaluate``
measures the before-and-after on the labelled questions.

Every number here comes from shipped data or the trained model's pinned
weights, and the lab runs **offline**: no network call, no API key and no
model download anywhere in it.

The TypeScript twin lives in ``code/ts/labs/15/solution/index.ts``; the two
agree name for name, argument for argument and value for value.
"""

from __future__ import annotations

import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any, TypedDict, cast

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

from shared.live import LiveProvider, chat_text, live_provider
from shared.metrics import RankedQuery, retrievalMetrics
from shared.reranker import rerank as learnedRerank
from shared.retrieval import (
    Chunk,
    CorpusDocument,
    CorpusQuestion,
    IndexEntry,
    ScoredId,
    VectorIndex,
    applyAccessFilter,
    buildCorpusIndex,
    embed,
    loadCorpus,
    retrieve,
)
from shared.retrieval import (
    chunk as chunkText,
)
from shared.retrieval import (
    rerank as rerankWith,
)

__all__ = [
    "CHECKED",
    "PROVENANCE",
    "AccessCase",
    "LabUser",
    "RankedQuery",
    "RecordedScoreTable",
    "RecordedScores",
    "ScoredId",
    "accessCases",
    "compareWithManagedFileSearch",
    "corpus",
    "corpusDocuments",
    "documents",
    "evaluate",
    "loadAccessCases",
    "loadManagedFileSearchRecording",
    "loadRecordedScores",
    "loadUsers",
    "mayRead",
    "migrateIndex",
    "parseDocument",
    "questions",
    "recordedScores",
    "recordedScoresFor",
    "recordedScoresForId",
    "rerankCandidates",
    "retrieveForUser",
    "rewriteQuery",
    "summarize",
    "users",
]

# ---------------------------------------------------------------------------
# The recorded rewrites.
# ---------------------------------------------------------------------------

#: Where the recorded rewrites live. Not duplicated: both language tracks
#: read ``code/ts/labs/15/rewrites.json``.
_CODE_ROOT = Path(__file__).resolve().parents[4]
_REWRITES_FILE = _CODE_ROOT / "ts" / "labs" / "15" / "rewrites.json"

_cached_rewrites: dict[str, dict[str, str]] | None = None


def _load_rewrites() -> dict[str, dict[str, str]]:
    """The recorded rewrites, read once and cached.

    The file is ``code/ts/labs/15/rewrites.json``: the recorded multi-query
    paraphrases and instruction-following HyDE responses for the corpus's 100
    labelled questions, with the exact question-only prompt used for each.
    They are **recorded, not generated live**, so the lab runs offline and
    gives the same answer on every run. No gold answer or relevant id reaches
    a rewrite.

    This Python track reads the exact same file the TypeScript track reads,
    so the two languages cannot disagree about a rewrite.
    """
    global _cached_rewrites
    if _cached_rewrites is not None:
        return _cached_rewrites
    import json

    payload = json.loads(_REWRITES_FILE.read_text(encoding="utf-8"))
    _cached_rewrites = cast(dict[str, dict[str, str]], payload["questions"])
    return _cached_rewrites


#: The instructions a live model gets for the two rewrites (``LIVE=1`` only).
#: The HyDE instruction is the one the recordings were made with.
LIVE_MULTI_QUERY_INSTRUCTION = (
    "Rewrite this question as one search query that asks the same thing in other "
    "words. Answer with the query only."
)


def _live_rewrites(query: str, live: LiveProvider) -> dict[str, str]:
    """The two rewrites, asked of a live model from the question alone."""
    import json

    instruction = json.loads(_REWRITES_FILE.read_text(encoding="utf-8"))["_hydeInstruction"]
    return {
        "question": query,
        "multiQuery": chat_text(live, query, LIVE_MULTI_QUERY_INSTRUCTION).strip(),
        "hyde": chat_text(live, query, instruction).strip(),
    }


def _rewrites_for(query: str) -> dict[str, str] | None:
    """The recorded rewrites for one question.

    The lookup is by the question's **text**, because the lab's caller has
    text and not ids. A question that is not in the table has no rewrites,
    and the pipeline then searches with the question alone.
    """
    for entry in _load_rewrites().values():
        if entry["question"] == query:
            return entry
    return None


# ---------------------------------------------------------------------------
# The corpus index, built once.
# ---------------------------------------------------------------------------

_cached_index: VectorIndex | None = None


def _corpus_index() -> VectorIndex:
    """The corpus index: every document, with its vector, tenant and groups."""
    global _cached_index
    if _cached_index is not None:
        return _cached_index
    _cached_index = buildCorpusIndex()
    return _cached_index


# ---------------------------------------------------------------------------
# 1. Parsing.
# ---------------------------------------------------------------------------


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


def summarize(document: dict[str, str]) -> str:
    """The one-line summary of a document: its title and its first sentence.

    The corpus's documents are a title line and one contract sentence, so
    the summary is the title, a colon, and that sentence. It is deliberately
    short: it is prepended to **every** chunk, so a long summary would be
    paid for once per chunk.
    """
    title = document["title"]
    body = document["text"].strip()
    # The title may already be the first line of the text; when it is, the
    # summary starts at the second line.
    without_title = (
        body[len(title) + 1 :].strip() if body.startswith(f"{title}\n") else body
    )
    first_sentence = _split_first_sentence(without_title)
    return f"{title}: {first_sentence}"


def _split_first_sentence(text: str) -> str:
    """The text up to the first sentence boundary, with the boundary included."""
    import re

    match = re.search(r"[.!?](?:\s|$)", text)
    if match is None:
        return text.strip()
    return text[: match.start() + 1].strip()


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
    opts: ParseOptions = options or {}
    chunk_size = opts.get("chunkSize", 320)
    overlap = opts.get("overlap", 40)
    contextual = opts.get("contextual", True)
    summary = summarize({"title": document["title"], "text": document["text"]})
    pieces: list[Chunk] = chunkText(
        document["text"],
        {"chunkSize": chunk_size, "overlap": overlap, "documentId": document["id"]},
    )
    chunks = [
        {
            "id": piece["id"],
            "text": f"{summary}\n{piece['text']}" if contextual else piece["text"],
        }
        for piece in pieces
    ]
    return {
        "id": document["id"],
        "title": document["title"],
        "tenantId": document.get("tenantId", ""),
        "accessGroups": document.get("accessGroups", []),
        "summary": summary,
        "chunks": chunks,
    }


# ---------------------------------------------------------------------------
# 2. Query rewriting.
# ---------------------------------------------------------------------------


class RewriteOptions(TypedDict, total=False):
    """How ``rewrite_query`` should rewrite."""

    limit: int
    mode: str


def rewriteQuery(query: str, options: RewriteOptions | None = None) -> list[str]:
    """Rewrite one question into the queries the pipeline actually searches
    with.

    The rewrites are **recorded from the question alone**, so the step runs
    offline: the lab ships a table of rewrites for the corpus's questions, and
    a question that is not in the table is returned unchanged. Each HyDE entry
    records an instruction-following prompt (question only) and its recorded
    response; no gold answer or relevant id contributed to either rewrite.

    - ``"multi"``: the question, and a framed paraphrase of it.
    - ``"hyde"``: the question, and the recorded hypothetical document.
    - ``"both"``: the question, the paraphrase and the hypothetical document.

    The original question is always first. The rewrites come back in a
    stable order, and the list never holds the same string twice.
    """
    if not isinstance(query, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("rewriteQuery takes a string")
    opts: RewriteOptions = options or {}
    limit = opts.get("limit", 3)
    if not isinstance(limit, (int, float)) or isinstance(limit, bool) or limit < 1:  # pyright: ignore[reportUnnecessaryIsInstance]
        raise ValueError("limit must be a number of at least 1")
    mode = opts.get("mode", "both")
    if mode not in ("multi", "hyde", "both"):
        raise ValueError("mode must be 'multi', 'hyde' or 'both'")
    live = live_provider()
    # LIVE=1: a local model writes both rewrites from the question alone.
    recorded = _live_rewrites(query, live) if live is not None else _rewrites_for(query)
    out = [query]
    if recorded is not None:
        if mode in ("multi", "both"):
            out.append(recorded["multiQuery"])
        if mode in ("hyde", "both"):
            out.append(recorded["hyde"])
    # The list never holds the same string twice, and the original question
    # is always first.
    seen: set[str] = set()
    unique: list[str] = []
    for item in out:
        if item in seen:
            continue
        seen.add(item)
        unique.append(item)
    return unique[: int(limit)]


# ---------------------------------------------------------------------------
# 3. Reranking.
# ---------------------------------------------------------------------------


def rerankCandidates(
    query: str,
    candidates: list[ScoredId],
    options: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Re-order the retrieved candidates with the trained learning-to-rank model.

    The scores come from a small logistic-regression model fitted offline from
    the Kestrel labels over six lexical and semantic features. It lives in
    ``shared.reranker`` with its weights pinned in ``model.json``; no
    transformer cross-encoder is downloaded or run. Both language tracks load
    the same artifact, so this step is deterministic and offline.

    - The candidates come back ordered by the model's score, highest first.
    - Every candidate is scored, including one the corpus does not hold.
    - ``options["topK"]`` keeps the first *k* results. The default is 5.
    """
    opts = options or {}
    top_k = opts.get("topK", 5)
    if not isinstance(top_k, (int, float)) or isinstance(top_k, bool) or top_k < 1:
        raise ValueError("topK must be a number of at least 1")
    scores = learnedRerank(query, candidates)
    score_by_id = {
        candidate["id"]: scores[i] for i, candidate in enumerate(candidates)
    }
    reranked = rerankWith(query, candidates, {"scores": score_by_id})
    results: list[dict[str, Any]] = []
    for candidate in reranked[: int(top_k)]:
        entry: dict[str, Any] = {
            "id": candidate["id"],
            "score": candidate["score"],
            "rerankScore": candidate["rerankScore"],
            "originalRank": candidate["originalRank"],
        }
        if "tenantId" in candidate:
            entry["tenantId"] = candidate["tenantId"]
        if "accessGroups" in candidate:
            entry["accessGroups"] = candidate["accessGroups"]
        results.append(entry)
    return results


# ---------------------------------------------------------------------------
# 4. Permission-aware retrieval.
# ---------------------------------------------------------------------------


class RetrieveForUserOptions(TypedDict, total=False):
    """How ``retrieve_for_user`` should retrieve."""

    candidateCount: int
    topK: int


# region retrieve-for-user
def retrieveForUser(
    query: str,
    user: dict[str, Any],
    options: RetrieveForUserOptions | None = None,
) -> list[ScoredId]:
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
    if not isinstance(query, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("retrieveForUser takes a string")
    opts: RetrieveForUserOptions = options or {}
    candidate_count = opts.get("candidateCount", 20)
    top_k = opts.get("topK", 5)
    groups: list[str] = user["accessGroups"]
    tenant_id: str = user["tenantId"]

    def predicate(entry: IndexEntry) -> bool:
        if entry.get("tenantId") != tenant_id:
            return False
        entry_groups: list[str] = entry.get("accessGroups") or []
        if not entry_groups:
            return False
        return any(group in groups for group in entry_groups)

    # The filter is a *predicate on the index entry*, so it runs inside the
    # search: a forbidden document is never scored and never enters the
    # ranking. That is the difference between "never retrieved" and
    # "retrieved and then hidden".
    candidates = retrieve(
        embed(query), _corpus_index(), {"k": int(candidate_count), "filter": predicate}
    )
    # The shared filter is applied again on the survivors, so the rule lives
    # in one place -- the shared module -- and the lab cannot drift away from
    # it.
    filtered = applyAccessFilter(candidates, groups, {"tenantId": tenant_id})
    return filtered[: int(top_k)]
# endregion retrieve-for-user


# ---------------------------------------------------------------------------
# 5. Index migration.
# ---------------------------------------------------------------------------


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


# region migrate-index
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
    opts: MigrationOptions = options or {}
    batch_size = opts.get("batchSize", 10)
    if (
        not isinstance(batch_size, (int, float))  # pyright: ignore[reportUnnecessaryIsInstance]
        or isinstance(batch_size, bool)
        or batch_size < 1
    ):
        raise ValueError("batchSize must be a number of at least 1")
    now = opts.get("now")
    if now is None:
        import time

        now = lambda: time.time() * 1000
    started = now()
    moved = 0
    batches = 0
    entries = source["entries"]
    for start in range(0, len(entries), int(batch_size)):
        batch = entries[start : start + int(batch_size)]
        for entry in batch:
            target["entries"].append(
                {
                    "id": entry["id"],
                    "vector": list(entry["vector"]),
                    "tenantId": entry["tenantId"],
                    "accessGroups": list(entry["accessGroups"]),
                }
            )
        moved += len(batch)
        batches += 1
    duration_ms = now() - started
    return {
        "source": source["name"],
        "target": target["name"],
        "total": len(entries),
        "moved": moved,
        "batches": batches,
        "durationMs": duration_ms,
        "cutover": moved == len(entries),
    }
# endregion migrate-index


# ---------------------------------------------------------------------------
# 6. Evaluation.
# ---------------------------------------------------------------------------


class EvaluationSplitMetrics(TypedDict):
    """The three retrieval metrics, measured on one split."""

    recallAtK: float
    meanReciprocalRank: float
    ndcg: float


class EvaluationReport(TypedDict):
    """What an evaluation of the pipeline found."""

    split: str
    questions: int
    before: EvaluationSplitMetrics
    after: EvaluationSplitMetrics
    k: int


def evaluate(options: dict[str, Any] | None = None) -> EvaluationReport:
    """Measure the pipeline on the labelled questions of one split.

    - The "before" numbers are the plain vector search: ``embed`` the
      question, search the index, take the top *k*.
    - The "after" numbers are the same search with the trained reranker applied.
    - The metrics are the shared ones: recall@k, MRR and nDCG.
    - The split defaults to ``"test"``, which is held out: the model was fitted
      on ``"train"`` only, and ``"validation"`` and ``"test"`` were never trained on.
    """
    opts = options or {}
    split = opts.get("split", "test")
    if split not in ("train", "validation", "test"):
        raise ValueError("split must be 'train', 'validation' or 'test'")
    k = opts.get("k", 5)
    if not isinstance(k, (int, float)) or isinstance(k, bool) or k < 1:
        raise ValueError("k must be a number of at least 1")

    labelled = _labelled_questions(split)
    index = _corpus_index()

    before: list[RankedQuery] = []
    after: list[RankedQuery] = []
    for question in labelled:
        candidates = retrieve(embed(question["text"]), index, {"k": int(k)})
        before.append(
            {
                "ranked": [c["id"] for c in candidates],
                "relevant": question["relevantDocIds"],
            }
        )
        scores = learnedRerank(question["text"], candidates)
        score_by_id = {
            candidate["id"]: scores[i] for i, candidate in enumerate(candidates)
        }
        reranked = rerankWith(question["text"], candidates, {"scores": score_by_id})
        after.append(
            {
                "ranked": [c["id"] for c in reranked],
                "relevant": question["relevantDocIds"],
            }
        )

    return {
        "split": split,
        "questions": len(labelled),
        "before": cast(EvaluationSplitMetrics, retrievalMetrics(before, int(k))),
        "after": cast(EvaluationSplitMetrics, retrievalMetrics(after, int(k))),
        "k": int(k),
    }


def _labelled_questions(split: str) -> list[CorpusQuestion]:
    """The labelled questions of one split, in id order."""
    return [q for q in loadCorpus()["questions"] if q["split"] == split]


class ManagedComparisonReport(TypedDict):
    """What comparing this lab's pipeline with the recorded managed file search found."""

    ours: EvaluationSplitMetrics
    managed: EvaluationSplitMetrics
    betterOn: str


def compareWithManagedFileSearch() -> ManagedComparisonReport:
    """Compare this lab's own pipeline with the recorded managed-file-search
    numbers, on the same held-out split and the same ``k``.

    **The managed side is a synthetic recording, not a live benchmark** -- see
    ``loadManagedFileSearchRecording``'s docstring. The comparison is a
    discussion starter: it is only a fair comparison in the first place
    because both sides are measured against the same held-out questions.
    """
    recording = loadManagedFileSearchRecording()
    ours = evaluate({"split": recording["split"], "k": recording["k"]})["after"]
    managed = cast(EvaluationSplitMetrics, recording["managed"])
    return {
        "ours": ours,
        "managed": managed,
        "betterOn": "ours" if ours["ndcg"] >= managed["ndcg"] else "managed",
    }


# ---------------------------------------------------------------------------
# The helpers the lab's own checks use.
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
