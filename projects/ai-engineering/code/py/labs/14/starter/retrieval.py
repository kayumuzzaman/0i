"""YOUR CHANGE: the retrieval the lab uses.

The book's shared retrieval layer already does this, in both languages:

    TypeScript: import { chunk, embed, retrieve } from "../../../shared/retrieval/index.ts";
    Python:     from shared.retrieval import chunk, embed, retrieve

Use it. Do not write a private copy: Chapter 12, Chapter 13, Chapter 15 and
Project C all use the same module, and a second chunker or a second retrieval
would put two different rankings in the book.

While you work, the functions below are the ones the lab calls. Replace their
bodies with calls into the shared layer.
"""

from __future__ import annotations

from typing import Any, TypedDict


class Chunk(TypedDict):
    """One chunk of a document."""

    index: int
    text: str
    start: int
    end: int
    id: str


class ChunkOptions(TypedDict, total=False):
    """How to chunk a document."""

    strategy: str
    chunkSize: int
    overlap: int
    documentId: str


class ScoredId(TypedDict, total=False):
    """One retrieved document, with its score."""

    id: str
    score: float
    tenantId: str
    accessGroups: list[str]


class VectorIndex(TypedDict, total=False):
    """The index the retrieval searches."""

    ids: list[str]
    vectors: list[list[float]]
    tenants: list[str | None]
    accessGroups: list[list[str] | None]


def chunk(text: str, options: ChunkOptions | None = None) -> list[Chunk]:
    """Split a text into chunks.

    The shared chunker is the one that does this: it cuts a sliding window of
    ``chunkSize`` characters that advances by ``chunkSize - overlap``, so two
    neighbouring chunks share ``overlap`` characters and a sentence that
    straddles a boundary is still whole in at least one of them.
    """
    raise NotImplementedError(
        "not implemented yet: use the shared retrieval layer (shared.retrieval)"
    )


def embed(text: str) -> list[float]:
    """The vector the shared corpus holds for a text."""
    raise NotImplementedError(
        "not implemented yet: use the shared retrieval layer (shared.retrieval)"
    )


def loadCorpus() -> dict[str, Any]:
    """The shipped corpus: the documents and the labelled questions."""
    raise NotImplementedError(
        "not implemented yet: use the shared retrieval layer (shared.retrieval)"
    )


def retrieve(
    query: list[float], index: VectorIndex, options: dict[str, Any] | None = None
) -> list[ScoredId]:
    """The top-k documents for a query vector."""
    raise NotImplementedError(
        "not implemented yet: use the shared retrieval layer (shared.retrieval)"
    )


def buildCorpusIndex() -> VectorIndex:
    """Build an index over the shipped corpus."""
    raise NotImplementedError(
        "not implemented yet: use the shared retrieval layer (shared.retrieval)"
    )


def applyAccessFilter(
    candidates: list[ScoredId],
    groups: list[str],
    options: dict[str, Any] | None = None,
) -> list[ScoredId]:
    """Keep only the candidates the caller is allowed to read.

    The shared filter denies by default: a document is allowed when the
    caller is in the document's tenant **and** shares at least one access
    group with it.
    """
    raise NotImplementedError(
        "not implemented yet: use the shared retrieval layer (shared.retrieval)"
    )
