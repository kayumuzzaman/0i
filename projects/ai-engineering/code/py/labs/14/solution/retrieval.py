"""The solution: the book's shared retrieval layer, used as it is.

There is no private copy here. ``code/py/shared/retrieval/`` holds the one
implementation Chapter 12, Chapter 13, Chapter 14, Chapter 15 and Project C
all use, and its TypeScript twin lives at ``code/ts/shared/retrieval/``. This
file only re-exports it, so the lab's call sites read the same in both
languages and the page can quote one recall@k.
"""

from __future__ import annotations

from shared.retrieval.retrieval import (
    DIMENSIONS,
    AccessFilterOptions,
    AnomalyScore,
    Chunk,
    ChunkOptions,
    ChunkStrategy,
    Corpus,
    CorpusDocument,
    CorpusQuestion,
    RerankedId,
    RerankOptions,
    RetrieveOptions,
    ScoredId,
    VectorIndex,
    anomalyScore,
    applyAccessFilter,
    buildCorpusIndex,
    buildIndex,
    centroid,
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
    "DIMENSIONS",
    "AccessFilterOptions",
    "AnomalyScore",
    "Chunk",
    "ChunkOptions",
    "ChunkStrategy",
    "Corpus",
    "CorpusDocument",
    "CorpusQuestion",
    "RerankOptions",
    "RerankedId",
    "RetrieveOptions",
    "ScoredId",
    "VectorIndex",
    "anomalyScore",
    "applyAccessFilter",
    "buildCorpusIndex",
    "buildIndex",
    "centroid",
    "chunk",
    "cosineSimilarity",
    "embed",
    "embedBatch",
    "hashVector",
    "loadCorpus",
    "rerank",
    "retrieve",
    "searchIndex",
    "tokenize",
]
