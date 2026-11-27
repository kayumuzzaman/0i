"""Exercise 13.2: build HNSW's layer structure in memory -- the solution.

The index is a stack of layers of graphs. Every document is in layer 0; a few
are also in layer 1, fewer again in layer 2. A search walks the stack from the
top down, greedy on each sparse layer, and finishes with a beam search on the
dense floor.

There is one HNSW in the book, in ``shared/retrieval/hnsw.py``. It is
re-exported here so the exercise's call sites and the lab's call sites are
identical and cannot disagree about a neighbour. This file teaches the shape
by using it, not by copying the algorithm into a second module.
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
