"""Chapter 13's approximate index: HNSW, the Hierarchical Navigable Small
World graph.

A vector database does not scan every row to answer a query: it keeps an
index that follows a few links instead. HNSW is a stack of layers of graphs.
Every document is in layer 0; a few are also in layer 1, fewer in layer 2,
and the sparse top layer gets the walk to roughly the right place before the
dense floor finishes it.

The algorithm lives in **one** place -- ``shared/retrieval/hnsw.py`` -- and is
re-exported here so this lab, exercise 13.2, the chapter's step-through and
TypeScript all use the same graph and the same trace. Similarity comes from
the shared retrieval layer, so the scores are the numbers Chapters 12 and 14
quote.

Two honest details about this implementation: layers are assigned by a
deterministic positional rule (not the paper's random exponential rule), and
the bottom-layer beam is ``HNSW_EF = 64``. On the shipped 40-document corpus
the beam is wider than the corpus, so the floor looks at everything; the
second half of ``examples/13/hnsw.py`` runs the same graph on 500 points,
where it does not. It is a teaching graph, not a latency result.
"""

from shared.retrieval import (
    HNSW_EF,
    HNSW_M,
    HnswGraph,
    HnswSearchTrace,
    HnswStep,
    ScoredId,
    build_hnsw,
    buildHnsw,
    cosine_similarity,
    hnsw_neighbours,
    hnsw_search,
    hnswNeighbours,
    hnswSearch,
    layer_of,
    layerOf,
    search_hnsw,
    searchHnsw,
)

__all__ = [
    "HNSW_EF",
    "HNSW_M",
    "HnswGraph",
    "HnswSearchTrace",
    "HnswStep",
    "ScoredId",
    "buildHnsw",
    "build_hnsw",
    "cosine_similarity",
    "hnswNeighbours",
    "hnswSearch",
    "hnsw_neighbours",
    "hnsw_search",
    "layerOf",
    "layer_of",
    "searchHnsw",
    "search_hnsw",
]
