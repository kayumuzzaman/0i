"""The shared retrieval layer: the one place in the book that turns text into
a vector, a vector into a ranking, and a ranking into something a user is
allowed to read.

Chapter 12 embeds, Chapter 13 stores and searches, Chapter 14 retrieves and
generates, Chapter 15 reranks and filters, and Project C does all of it. They
all call this module, so they all produce the same numbers for the same query.
If each chapter wrote its own chunker or its own recall@k, a reader moving
between them would meet two different answers.

The TypeScript twin lives in ``code/ts/shared/retrieval/retrieval.py``'s
neighbour, ``code/ts/shared/retrieval/retrieval.ts``. The two agree name for
name, argument for argument, and value for value.

## What the embedding here is, and what it is not

**This is a lookup over precomputed vectors, not a model running.** The book's
pinned embedding model is not downloaded by this module, and no model is
executed when you call :func:`embed`. The vectors for the shipped corpus live
in ``code/shared/retrieval/corpus.json`` as data, and :func:`embed` looks a
text up there.

That is a deliberate trade for the offline lab: a reader with no model
download and no network still gets a working semantic search. It is also an
**approximation**, and the book says so wherever it uses one: a hashed
bag-of-words projection is not a transformer, and its similarity scores are
not the ones a real embedding model would give. The vector is a deterministic
function of the text, so the two language tracks agree value for value, and
so the labs are reproducible. Chapter 12 is where the real pinned model is
introduced and compared with this baseline.

## The one rule about access

Permission-aware retrieval **denies by default**. A document is returned only
when the caller is in the document's tenant **and** shares at least one access
group with it. There is no global administrator, no wildcard group, and no
"empty groups means everything". This is the rule the Kestrel dataset's own
manifest states, and ``code/shared/kestrel/full/acl_cases.jsonl`` holds the 400
cases that prove it.

Everything here is pure: no I/O beyond reading the shipped corpus once, no
clock, no network, no model, no dependencies.
"""

from __future__ import annotations

import json
import math
import re
from collections.abc import Callable
from pathlib import Path
from typing import Any, Literal, Required, TypedDict, cast

ChunkStrategy = Literal["fixed", "sentence", "paragraph"]


class ScoredId(TypedDict, total=False):
    """One retrieved document, with the score that put it where it is.

    ``id`` and ``score`` are always there: a candidate without an id has
    nothing to filter and a candidate without a score has nothing to rank.

    ``tenantId`` and ``accessGroups`` are optional: they are what the
    permission filter needs, and a candidate that carries neither is denied,
    because a permission check that cannot see the document's tenant and
    groups has nothing to check.
    """

    id: Required[str]
    score: Required[float]
    tenantId: str
    accessGroups: list[str]


class RerankedId(ScoredId):
    """One retrieved document after the reranker has had its say."""

    rerankScore: float
    originalRank: int


class CorpusDocument(TypedDict):
    """One document in the corpus, as the shipped data holds it."""

    id: str
    title: str
    text: str
    vector: list[float]
    tenantId: str
    accessGroups: list[str]
    defaultRetrievable: bool


class CorpusQuestion(TypedDict):
    """One labelled question in the corpus, as the shipped data holds it."""

    id: str
    text: str
    vector: list[float]
    relevantDocIds: list[str]
    split: Literal["train", "validation", "test"]


class Corpus(TypedDict):
    """The shipped corpus: the documents and the labelled questions."""

    dimensions: int
    documents: list[CorpusDocument]
    questions: list[CorpusQuestion]


class VectorIndex(TypedDict, total=False):
    """A vector index over a corpus: the vectors and their ids, side by side.

    ``ids`` and ``vectors`` are always there: an index without them is not an
    index, and a reader that had to check for them would have to check for
    every use.

    ``tenants`` and ``accessGroups`` are optional. They are what lets the
    access filter know a document's tenant and its groups.
    """

    ids: Required[list[str]]
    vectors: Required[list[list[float]]]
    tenants: list[str | None]
    accessGroups: list[list[str] | None]
    #: ``False`` entries are quarantined: ``searchIndex`` never scores them.
    retrievable: list[bool]


class Chunk(TypedDict):
    """One chunk of a document, produced by :func:`chunk`."""

    index: int
    text: str
    start: int
    end: int
    id: str


class IndexEntry(TypedDict, total=False):
    """One entry of an index, as the search's filter sees it.

    The filter is given the entry **before** it is scored, so a filter can
    read the entry's tenant and access groups and decide whether the entry
    may be scored at all.

    The id and the vector are always there: they are what the entry *is*.
    """

    id: Required[str]
    vector: Required[list[float]]
    tenantId: str
    accessGroups: list[str]


#: The filter :func:`searchIndex` applies before it ranks anything.
IndexFilter = Callable[[IndexEntry], bool]


class ChunkOptions(TypedDict, total=False):
    """How :func:`chunk` should split the text."""

    strategy: ChunkStrategy
    chunkSize: int
    overlap: int
    documentId: str


class RetrieveOptions(TypedDict, total=False):
    """How :func:`retrieve` should search."""

    k: int
    filter: IndexFilter


class RerankOptions(TypedDict, total=False):
    """How :func:`rerank` should re-order the candidates."""

    scores: dict[str, float]
    k: int
    minScore: float


class AccessFilterOptions(TypedDict, total=False):
    """How :func:`apply_access_filter` should decide."""

    tenantId: str
    requiredGroups: list[str]


# --------------------------------------------------------------------------
# The shipped corpus.
# --------------------------------------------------------------------------

_CORPUS_FILE = (
    Path(__file__).resolve().parents[3] / "shared" / "retrieval" / "corpus.json"
)

_cachedCorpus: Corpus | None = None


def loadCorpus() -> Corpus:
    """The shipped corpus, read once and cached.

    The file is ``code/shared/retrieval/corpus.json``: the book's Kestrel
    documents and its 100 labelled questions, each with the vector that was
    precomputed for it. It is the same file the TypeScript track reads, so the
    two languages cannot disagree about a vector.
    """
    global _cachedCorpus
    if _cachedCorpus is not None:
        return _cachedCorpus
    raw = json.loads(_CORPUS_FILE.read_text(encoding="utf-8"))
    documents: list[CorpusDocument] = []
    questions: list[CorpusQuestion] = []
    for entry in raw["entries"]:
        if entry["kind"] == "document":
            documents.append(
                {
                    "id": entry["id"],
                    "title": entry.get("title", entry["id"]),
                    "text": entry["text"],
                    "vector": entry["vector"],
                    "tenantId": entry.get("tenant_id", ""),
                    "accessGroups": entry.get("access_groups", []),
                    "defaultRetrievable": entry.get("default_retrievable", True),
                }
            )
        else:
            questions.append(
                {
                    "id": entry["id"],
                    "text": entry["text"],
                    "vector": entry["vector"],
                    "relevantDocIds": entry.get("relevant_doc_ids", []),
                    "split": entry.get("split", "train"),
                }
            )
    _cachedCorpus = {
        "dimensions": raw["dimensions"],
        "documents": documents,
        "questions": questions,
    }
    return _cachedCorpus


# --------------------------------------------------------------------------
# The hashing that makes the shipped vectors reproducible.
#
# A 64-bit FNV-1a digest of a token, folded into one of ``DIMENSIONS`` buckets
# with a sign taken from the top bit. It is the same digest the shared prompt
# builder uses for ``prompt_hash``, so the two modules share one primitive, and
# it is easy to write in any language: it is a multiply, an xor and a mask.
#
# This is a **hashed bag of words**, not a learned embedding. It has no
# synonymy and no order, and it is the baseline Chapter 12 compares the real
# model against.
# --------------------------------------------------------------------------

#: The number of dimensions every vector in the shipped corpus has.
DIMENSIONS = 64

_FNV_OFFSET = 0xCBF29CE484222325
_FNV_PRIME = 0x100000001B3
_FNV_MASK = 0xFFFFFFFFFFFFFFFF

_TOKEN = re.compile(r"[a-z0-9]+")


def _fnv1a64(text: str) -> int:
    """The 64-bit FNV-1a digest of a UTF-8 string."""
    data = text.encode("utf-8")
    h = _FNV_OFFSET
    for byte in data:
        h ^= byte
        h = (h * _FNV_PRIME) & _FNV_MASK
    return h


def tokenize(text: str) -> list[str]:
    """The lowercased word tokens of a text: runs of letters and digits."""
    if not isinstance(text, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("text must be a string")
    return _TOKEN.findall(text.lower())


def hashVector(text: str) -> list[float]:
    """The hashed vector of a text.

    Every token contributes ``+1`` or ``-1`` to one of ``DIMENSIONS`` buckets,
    the bucket chosen by the token's FNV-1a digest and the sign by the digest's
    top bit. The vector is then scaled to unit length, so a cosine similarity
    is a plain dot product and the scores do not grow with the length of the
    text.

    A text with no tokens at all -- an empty string, or a string of punctuation
    -- has the zero vector, and its similarity to anything is 0.

    This is the function that produced the shipped corpus's vectors. It is
    exposed so that a caller can embed a text the corpus does not hold and
    still get the same answer the corpus would have given.
    """
    vector = [0.0] * DIMENSIONS
    for token in tokenize(text):
        digest = _fnv1a64(token)
        bucket = digest % DIMENSIONS
        vector[bucket] += 1.0 if (digest >> 63) & 1 == 0 else -1.0
    norm = math.sqrt(sum(value * value for value in vector))
    if norm == 0:
        return vector
    return [value / norm for value in vector]


def cosineSimilarity(a: list[float], b: list[float]) -> float:
    """The cosine similarity of two vectors: the cosine of the angle between them.

    It is 1 for two vectors pointing the same way, 0 for two at right angles
    and -1 for two pointing opposite ways. Two zero vectors have no direction
    at all, so their similarity is defined here as **0**, not ``NaN``.

    **Edge cases.**
    - Vectors of different lengths are compared over their **common prefix**:
      both are truncated to the shorter one. That is the Matryoshka rule, so a
      vector truncated to ``d`` dimensions scores against a full vector as if it
      were a ``d``-dimensional vector all along.
    - A zero vector against anything scores 0.
    """
    if not isinstance(a, (list, tuple)) or not isinstance(b, (list, tuple)):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("cosineSimilarity takes two arrays of numbers")
    length = min(len(a), len(b))
    dot = 0.0
    norm_a = 0.0
    norm_b = 0.0
    for index in range(length):
        x = a[index]
        y = b[index]
        dot += x * y
        norm_a += x * x
        norm_b += y * y
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return dot / (math.sqrt(norm_a) * math.sqrt(norm_b))


# --------------------------------------------------------------------------
# The embedding lookup.
# --------------------------------------------------------------------------


def embed(text: str) -> list[float]:
    """The vector the corpus holds for a text.

    **This is a lookup over precomputed vectors, not a model running.** The
    book's pinned embedding model is not downloaded by this module and no model
    is executed here. The vectors for the shipped corpus live in
    ``code/shared/retrieval/corpus.json`` as data.

    The rule is:

    1. If the text is in the corpus -- matched exactly, after trimming trailing
       whitespace -- the stored vector is returned unchanged.
    2. Otherwise the **nearest stored vector** is returned: the one with the
       highest cosine similarity to the text's own hashed vector, with ties
       broken by the entry's id in ascending order. So the answer is
       deterministic: the same unknown text gives the same vector on every run
       and in both languages.

    The second rule is what makes the labs usable without a model: a reader can
    type a question that is not in the corpus and still get a vector to search
    with. It is also an **approximation** -- the returned vector belongs to a
    *different* text, so it is a neighbour's vector, not the caller's. That is
    stated here because a reader deserves to know it.

    **Edge cases.**
    - An empty text returns the nearest stored vector, computed the same way.
    - The corpus is never empty in this book, so there is always a nearest.
    """
    if not isinstance(text, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("text must be a string")
    corpus = loadCorpus()
    trimmed = text.strip()
    for document in corpus["documents"]:
        if document["text"] == trimmed:
            return list(document["vector"])
    for question in corpus["questions"]:
        if question["text"] == trimmed:
            return list(question["vector"])
    return _nearestStoredVector(trimmed, corpus)


def _nearestStoredVector(text: str, corpus: Corpus) -> list[float]:
    """The nearest stored vector to a text, by cosine similarity.

    The tie-break is the entry id in ascending order, so two entries with the
    same score always resolve the same way.
    """
    own = hashVector(text)
    entries: list[tuple[str, list[float]]] = [
        (document["id"], document["vector"]) for document in corpus["documents"]
    ]
    entries += [(question["id"], question["vector"]) for question in corpus["questions"]]
    best_id = ""
    best_score = -math.inf
    best_vector: list[float] = []
    for entry_id, vector in entries:
        score = cosineSimilarity(own, vector)
        if best_id == "" or score > best_score or score == best_score and entry_id < best_id:
            best_id = entry_id
            best_score = score
            best_vector = vector
    return list(best_vector)


def embedBatch(texts: list[str]) -> list[list[float]]:
    """The vectors for several texts, in the order the texts were given.

    Each text goes through :func:`embed` on its own, so a batch and a loop
    over single calls give the same vectors in the same order.
    """
    if not isinstance(texts, (list, tuple)):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("embedBatch takes an array of strings")
    return [embed(text) for text in texts]


# --------------------------------------------------------------------------
# The chunker.
# --------------------------------------------------------------------------

_SENTENCE_END = re.compile(r"[.!?](\s|$)")


class _Span(TypedDict):
    """One piece of a text, with the offsets it came from."""

    text: str
    start: int
    end: int


def chunk(text: str, options: ChunkOptions | None = None) -> list[Chunk]:
    """Split a text into chunks.

    Three strategies, chosen with the ``strategy`` option:

    - ``"fixed"`` (the default): a sliding window of ``chunkSize`` characters
      that advances by ``chunkSize - overlap`` characters. Two neighbouring
      chunks share ``overlap`` characters, so a sentence that straddles a
      boundary is still whole in at least one of them.
    - ``"sentence"``: the text is cut at sentence boundaries and whole
      sentences are packed into chunks of at most ``chunkSize`` characters. A
      sentence longer than ``chunkSize`` is cut with the fixed strategy.
    - ``"paragraph"``: the text is cut at blank lines and whole paragraphs are
      packed into chunks of at most ``chunkSize`` characters. A paragraph
      longer than ``chunkSize`` is cut with the fixed strategy.

    The chunking is deterministic and depends on nothing but the text and the
    options, so the two language tracks cut the same chunks.

    **Edge cases.**
    - An empty text gives no chunks at all, not one empty chunk.
    - A ``chunkSize`` below 1 is refused.
    - An ``overlap`` at or above the ``chunkSize`` is refused, because the
      window would never advance.
    - The ``start`` and ``end`` offsets are character offsets into the original
      text, so a reader can find the chunk again in the source.
    """
    if not isinstance(text, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("text must be a string")
    opts: dict[str, Any] = dict(options) if options else {}
    strategy = opts.get("strategy", "fixed")
    if strategy not in ("fixed", "sentence", "paragraph"):
        raise ValueError("strategy must be 'fixed', 'sentence' or 'paragraph'")
    chunk_size = opts.get("chunkSize", 800)
    if not isinstance(chunk_size, (int, float)) or isinstance(chunk_size, bool):
        raise TypeError("chunkSize must be a number of at least 1")
    if chunk_size < 1:
        raise ValueError("chunkSize must be a number of at least 1")
    overlap = opts.get("overlap", 100)
    if not isinstance(overlap, (int, float)) or isinstance(overlap, bool):
        raise TypeError("overlap must be a nonnegative number")
    if overlap < 0:
        raise ValueError("overlap must be a nonnegative number")
    if strategy == "fixed" and overlap >= chunk_size:
        raise ValueError("overlap must be smaller than chunkSize")
    document_id = opts.get("documentId", "doc")
    if not text:
        return []

    if strategy == "fixed":
        pieces = _fixed_pieces(text, int(chunk_size), int(overlap))
    else:
        spans = (
            _sentence_spans(text)
            if strategy == "sentence"
            else _paragraph_spans(text)
        )
        pieces = _packed_pieces(text, int(chunk_size), spans)

    return [
        {
            "index": index,
            "text": piece["text"],
            "start": piece["start"],
            "end": piece["end"],
            "id": f"{document_id}-{index}",
        }
        for index, piece in enumerate(pieces)
    ]


def _fixed_pieces(text: str, chunk_size: int, overlap: int) -> list[_Span]:
    """The fixed-strategy sliding window."""
    pieces: list[_Span] = []
    step = chunk_size - overlap
    start = 0
    while start < len(text):
        end = min(start + chunk_size, len(text))
        pieces.append({"text": text[start:end], "start": start, "end": end})
        if end == len(text):
            break
        start += step
    return pieces


def _push_span(spans: list[_Span], text: str, start: int, end: int) -> None:
    """Push a trimmed span of the text, if it holds anything."""
    raw = text[start:end]
    trimmed = raw.strip()
    if not trimmed:
        return
    offset = raw.index(trimmed)
    spans.append(
        {"text": trimmed, "start": start + offset, "end": start + offset + len(trimmed)}
    )


def _sentence_spans(text: str) -> list[_Span]:
    """The offsets of the text's sentences."""
    spans: list[_Span] = []
    start = 0
    while start < len(text):
        rest = text[start:]
        match = _SENTENCE_END.search(rest)
        if match is None:
            break
        # ``match.group(0)`` is the punctuation and the whitespace after it;
        # the sentence itself ends at the punctuation.
        end = start + match.start() + len(match.group(0).rstrip())
        _push_span(spans, text, start, end)
        start = end
        while start < len(text) and text[start].isspace():
            start += 1
    if start < len(text):
        _push_span(spans, text, start, len(text))
    return spans


def _paragraph_spans(text: str) -> list[_Span]:
    """The offsets of the text's paragraphs."""
    spans: list[_Span] = []
    for match in re.finditer(r"\S[\s\S]*?(?=\n\s*\n|$)", text):
        _push_span(spans, text, match.start(), match.end())
    return spans


def _packed_pieces(text: str, chunk_size: int, spans: list[_Span]) -> list[_Span]:
    """Pack spans into chunks of at most ``chunk_size`` characters.

    A span longer than ``chunk_size`` is cut with the fixed strategy, so a
    chunk is never longer than ``chunk_size``.
    """
    pieces: list[_Span] = []
    current: list[_Span] = []
    current_length = 0

    def flush() -> None:
        nonlocal current, current_length
        if not current:
            return
        start = current[0]["start"]
        end = current[-1]["end"]
        pieces.append({"text": text[start:end], "start": start, "end": end})
        current = []
        current_length = 0

    for span in spans:
        if len(span["text"]) > chunk_size:
            flush()
            for piece in _fixed_pieces(span["text"], chunk_size, 0):
                pieces.append(
                    {
                        "text": piece["text"],
                        "start": span["start"] + piece["start"],
                        "end": span["start"] + piece["end"],
                    }
                )
            continue
        if current_length + len(span["text"]) > chunk_size and current_length > 0:
            flush()
        current.append(span)
        current_length += len(span["text"])
    flush()
    return pieces


# --------------------------------------------------------------------------
# The index.
# --------------------------------------------------------------------------


def buildIndex(
    vectors: list[list[float]],
    ids: list[str],
    access: dict[str, Any] | None = None,
) -> VectorIndex:
    """Build a vector index from vectors and their ids.

    The index is a plain, exact structure: the ids and the vectors, side by
    side. Chapter 13 replaces it with an HNSW index, and Chapter 13's exercise
    proves the two return the same neighbours on the shipped corpus.

    **Edge cases.**
    - The two lists must be the same length, or the index would pair a vector
      with the wrong id.
    - An empty pair of lists gives an empty index, and searching it gives no
      results.
    - ``tenants`` and ``accessGroups``, when given, must be the same length as
      the vectors. They are what lets the access filter know a document's
      tenant and its groups.
    """
    if not isinstance(vectors, (list, tuple)) or not isinstance(ids, (list, tuple)):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("buildIndex takes an array of vectors and an array of ids")
    if len(vectors) != len(ids):
        raise ValueError("buildIndex needs one id per vector")
    for entry_id in ids:
        if not isinstance(entry_id, str):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise TypeError("ids must be strings")
    index: VectorIndex = {
        "ids": list(ids),
        "vectors": [list(vector) for vector in vectors],
    }
    if access is not None:
        tenants = access.get("tenants")
        groups = access.get("accessGroups")
        if tenants is not None:
            if len(tenants) != len(ids):
                raise ValueError("buildIndex needs one tenant per vector")
            index["tenants"] = list(tenants)
        if groups is not None:
            if len(groups) != len(ids):
                raise ValueError("buildIndex needs one group list per vector")
            index["accessGroups"] = [
                None if entry is None else list(entry) for entry in groups
            ]
        retrievable = access.get("retrievable")
        if retrievable is not None:
            if len(retrievable) != len(ids):
                raise ValueError("buildIndex needs one retrievable flag per vector")
            index["retrievable"] = list(retrievable)
    return index


def buildCorpusIndex() -> VectorIndex:
    """Build an index over the shipped corpus, with access data and the
    retrievability flag.

    A document whose ``default_retrievable`` is false -- the planted
    prompt-injection fixture, a draft, a quarantined note -- is tagged here
    and skipped by :func:`searchIndex`. It is never scored and never reaches a
    ranking, however the caller's groups line up. All documents remain in the
    index's ``ids`` and ``vectors``, because Chapter 13 walks the graph over
    the whole corpus; only search skips the quarantined ones.
    """
    corpus = loadCorpus()
    documents = corpus["documents"]
    return buildIndex(
        [document["vector"] for document in documents],
        [document["id"] for document in documents],
        {
            "tenants": [document["tenantId"] for document in documents],
            "accessGroups": [document["accessGroups"] for document in documents],
            "retrievable": [
                document["defaultRetrievable"] for document in documents
            ],
        },
    )


def searchIndex(
    index: VectorIndex,
    query: list[float],
    k: int,
    filter: IndexFilter | None = None,
) -> list[ScoredId]:
    """Search an index for the ``k`` nearest neighbours of a query vector.

    The search is **exact and brute force**: every vector is compared with the
    query and the best ``k`` are returned, best first. It is the baseline the
    approximate indexes of Chapter 13 are measured against.

    The order is total and deterministic: results come back by descending
    score, and two entries with the same score come back in the order they
    were put in the index. So two runs of the same search give the same list.

    The filter, when there is one, is applied **before** the ranking is built,
    not after. A filtered-out document is never scored, never ranked and never
    returned: it is not retrieved and then hidden, it is never retrieved. That
    is what makes the permission filter safe rather than merely tidy.

    **Edge cases.**
    - A ``k`` below 1 is refused.
    - An empty index gives no results.
    - A filter that rejects everything gives no results.
    """
    if not isinstance(index, dict):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("searchIndex takes a vector index")
    if not isinstance(query, (list, tuple)):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("the query must be an array of numbers")
    if not isinstance(k, (int, float)) or isinstance(k, bool) or k < 1:  # pyright: ignore[reportUnnecessaryIsInstance]
        raise ValueError("k must be a number of at least 1")
    ids = index["ids"]
    vectors = index["vectors"]
    tenants = index.get("tenants")
    groups = index.get("accessGroups")
    retrievable = index.get("retrievable")
    scored: list[ScoredId] = []
    for position, entry_id in enumerate(ids):
        # Quarantined entries are never scored. Deny by default.
        if retrievable is not None and not retrievable[position]:
            continue
        vector = vectors[position]
        tenant = tenants[position] if tenants is not None else None
        entry_groups = groups[position] if groups is not None else None
        entry: IndexEntry = {"id": entry_id, "vector": vector}
        if tenant is not None:
            entry["tenantId"] = tenant
        if entry_groups is not None:
            entry["accessGroups"] = entry_groups
        if filter is not None and not filter(entry):
            continue
        result: ScoredId = {
            "id": entry_id,
            "score": cosineSimilarity(query, vector),
        }
        if tenant is not None:
            result["tenantId"] = tenant
        if entry_groups is not None:
            result["accessGroups"] = entry_groups
        scored.append(result)
    order = {entry_id: position for position, entry_id in enumerate(ids)}
    scored.sort(key=lambda row: (-row["score"], order[row["id"]]))
    return scored[: int(k)]


def retrieve(
    query: list[float],
    index: VectorIndex,
    options: RetrieveOptions | None = None,
) -> list[ScoredId]:
    """Retrieve the top ``k`` documents for a query, with the score alongside the id.

    This is :func:`search_index` with the corpus's own access information
    available to the filter, which is what a caller wants in practice: the
    index carries each document's tenant and access groups, so the filter can
    apply the full Kestrel rule -- same tenant **and** a shared group.

    The query is a **vector**, not a string: call :func:`embed` on the text
    first. Keeping the two apart is what lets a caller embed once and search
    many times, and it is what lets Chapter 13 swap the search without
    touching the query.

    **Edge cases.**
    - The same as :func:`search_index`: a ``k`` below 1 is refused, and an
      empty index gives no results.
    """
    opts: RetrieveOptions = options if options else {}
    k = opts.get("k", 5)
    return searchIndex(index, query, k, opts.get("filter"))


# --------------------------------------------------------------------------
# The permission filter.
# --------------------------------------------------------------------------


def applyAccessFilter(
    candidates: list[ScoredId],
    groups: list[str],
    options: AccessFilterOptions | None = None,
) -> list[ScoredId]:
    """Keep only the candidates the caller is allowed to read.

    The rule is the one the Kestrel dataset's own manifest states, and it is a
    **deny by default** rule:

    > a document is allowed when the caller is in the document's tenant **and**
    > shares at least one access group with it.

    There is no global administrator and no wildcard group. A document with no
    access groups is denied to everyone, and a caller with no groups is denied
    everything.

    The ``groups`` argument is the caller's groups and the ``tenantId`` option
    is the caller's tenant. **A missing tenant fails closed:** with no tenant
    to check, the group half alone would let a reader with the right group see
    a document from another tenant, so the filter returns nothing.

    The filter reads each candidate's own tenant and groups. A candidate that
    carries neither is **denied**, because a permission check that cannot see
    the document's tenant has nothing to check. That is the safe direction: a
    candidate whose permissions are unknown is not returned.

    The candidates come back in the order they were given, and the ones that
    were dropped are simply gone.

    **Edge cases.**
    - An empty candidate list gives an empty list.
    - A caller with no groups, or with no tenant, gives an empty list.
    - The ``requiredGroups`` option overrides the document's own groups, for
      the case where the caller knows better than the index does.
    """
    if not isinstance(candidates, (list, tuple)):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("applyAccessFilter takes an array of candidates")
    if not isinstance(groups, (list, tuple)):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("applyAccessFilter takes an array of groups")
    granted = set(groups)
    if not granted:
        return []

    opts: dict[str, Any] = dict(options) if options else {}
    tenant_id = opts.get("tenantId")
    if not isinstance(tenant_id, str) or not tenant_id:
        return []
    required = opts.get("requiredGroups")

    kept: list[ScoredId] = []
    for candidate in candidates:
        if not isinstance(candidate, dict):  # pyright: ignore[reportUnnecessaryIsInstance]
            continue
        tenant = candidate.get("tenantId")
        candidate_groups = candidate.get("accessGroups")
        # A candidate that carries no permissions of its own cannot be cleared.
        if tenant is None or candidate_groups is None:
            continue
        if tenant != tenant_id:
            continue
        needed = required if required is not None else candidate_groups
        if not needed:
            continue
        if any(group in granted for group in needed):
            kept.append(candidate)
    return kept


class RetrievalUser(TypedDict):
    """The caller whose tenant and groups decide what may be retrieved."""

    tenantId: str
    accessGroups: list[str]


def accessPredicate(user: RetrievalUser) -> IndexFilter:
    """Build the Kestrel read rule as a predicate over an index entry.

    The rule is the same deny-by-default one as :func:`applyAccessFilter` --
    same tenant **and** at least one shared access group -- but shaped for the
    ``filter`` option of :func:`searchIndex` / :func:`retrieve`. Using it there
    means a forbidden document is never scored or ranked, not retrieved and
    then hidden. A caller with no tenant, no groups, or an entry without a
    tenant or groups allows nothing.

    The PEP 8 spelling ``access_predicate`` is exported as an alias.
    """
    granted = set(user.get("accessGroups", []))
    tenant_id = user.get("tenantId", "")

    def predicate(entry: IndexEntry) -> bool:
        if not tenant_id or entry.get("tenantId") != tenant_id:
            return False
        groups = entry.get("accessGroups") or []
        if not granted or not groups:
            return False
        return any(group in granted for group in groups)

    return predicate


# --------------------------------------------------------------------------
# The reranker.
# --------------------------------------------------------------------------


def rerank(
    query: str,
    candidates: list[ScoredId],
    options: RerankOptions | None = None,
) -> list[RerankedId]:
    """Re-order the candidates with the recorded reranker's scores.

    **This is a lookup over recorded scores, not a cross-encoder running.** The
    book's pinned reranker is not downloaded: its scores for the shipped corpus
    are recorded and shipped, so the step runs offline. The scores come in
    through the ``scores`` option, keyed by candidate id.

    The result is ordered by the reranker's score, highest first. A candidate
    with **no** recorded score keeps its retrieval score and sorts after every
    candidate that has one -- it is not dropped, and it is not given a fake
    score of 0 that would look like a deliberate verdict.

    The ``originalRank`` of each result is the position it held before the
    reranker ran, counting from 0, so a reader can see what moved.

    **Edge cases.**
    - An empty candidate list gives an empty list.
    - With no ``scores`` at all, the candidates come back in their original
      order, each with a rerank score of 0.
    - The ``k`` option keeps the first ``k`` results after the re-ordering.
    - The ``minScore`` option drops every candidate whose rerank score is below
      it.
    """
    if not isinstance(query, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("query must be a string")
    if not isinstance(candidates, (list, tuple)):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("rerank takes an array of candidates")
    opts: dict[str, Any] = dict(options) if options else {}
    scores = cast("dict[str, float]", opts.get("scores", {}))

    original_ranks: dict[str, int] = {}
    for index, candidate in enumerate(candidates):
        if isinstance(candidate, dict) and "id" in candidate:  # pyright: ignore[reportUnnecessaryIsInstance]
            original_ranks[candidate["id"]] = index

    reranked: list[RerankedId] = []
    for index, candidate in enumerate(candidates):
        recorded = scores.get(candidate["id"]) if isinstance(candidate, dict) else None  # pyright: ignore[reportUnnecessaryIsInstance]
        rerank_score = (
            float(recorded)
            if isinstance(recorded, (int, float)) and not isinstance(recorded, bool)
            else 0.0
        )
        result: RerankedId = {
            "id": candidate["id"],
            "score": candidate["score"],
            "rerankScore": rerank_score,
            "originalRank": original_ranks.get(candidate["id"], index),
        }
        reranked.append(result)

    def sort_key(row: RerankedId) -> tuple[int, float, int]:
        scored = 0 if row["id"] in scores else 1
        return (scored, -row["rerankScore"], row["originalRank"])

    reranked.sort(key=sort_key)

    min_score = opts.get("minScore")
    kept = reranked
    if min_score is not None:
        kept = [row for row in reranked if row["rerankScore"] >= min_score]
    k = opts.get("k")
    if k is None:
        return kept
    return kept[: int(k)]


class AnomalyScore(TypedDict):
    """How far a vector sits from a centroid, and whether that clears a threshold."""

    isAnomaly: bool
    distance: float


def anomalyScore(
    vector: list[float], centroid: list[float], threshold: float
) -> AnomalyScore:
    """How far ``vector`` sits from ``centroid``, in cosine distance (``1 -
    cosineSimilarity``), and whether that distance clears ``threshold``.

    Cosine distance ranges from 0 (identical direction) to 2 (opposite
    direction), so ``threshold`` is read on that same scale.

    Edge cases:
    - A ``threshold`` of 0 flags every vector that is not identical in
      direction to the centroid.
    - ``distance == threshold`` is NOT an anomaly: the check is strictly
      greater than, so a vector exactly at the threshold is still "normal".
    """
    if not isinstance(vector, list) or not isinstance(centroid, list):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("anomalyScore takes two lists of numbers")
    if not isinstance(threshold, (int, float)) or isinstance(threshold, bool):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("threshold must be a number")
    distance = 1 - cosineSimilarity(vector, centroid)
    return {"isAnomaly": distance > threshold, "distance": distance}


def centroid(vectors: list[list[float]]) -> list[float]:
    """The mean vector of ``vectors``, dimension by dimension — the centroid
    ``anomalyScore`` compares against.

    Edge cases:
    - An empty list of vectors raises, because a centroid of nothing is
      undefined, not zero.
    """
    if not isinstance(vectors, list) or len(vectors) == 0:  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("centroid needs at least one vector")
    dims = len(vectors[0])
    sums = [0.0] * dims
    for vector in vectors:
        for i in range(dims):
            sums[i] += vector[i] if i < len(vector) else 0.0
    return [total / len(vectors) for total in sums]


# PEP 8 spellings, for readers who expect them. The plan's spellings above
# are the canonical names; these are the same functions under their
# snake_case names.
cosine_similarity = cosineSimilarity
embed_batch = embedBatch
load_corpus = loadCorpus
hash_vector = hashVector
build_index = buildIndex
build_corpus_index = buildCorpusIndex
search_index = searchIndex
apply_access_filter = applyAccessFilter
access_predicate = accessPredicate
anomaly_score = anomalyScore
