"""EXAMPLE: a step-through of an HNSW search.

The exact search compares the query with every document. HNSW does not: it
walks a **stack of layers of graphs**, from the sparse top layer down to
the dense bottom one, and only ever looks at a document that a link points
at.

This example prints that walk, layer by layer: the document the walk
started from, every document it looked at, and the document it finished
on. It then checks the HNSW search against the shared layer's exact
search, on the shipped corpus.

The graph and the similarity both come from the one shared retrieval layer
(``shared/retrieval``), so the scores are the same numbers the rest of the
book quotes. The lab re-exports the same functions.

Run it::

    uv run python examples/13/hnsw.py

The TypeScript twin is ``code/ts/examples/13/hnsw.ts``; the two print the
same lines, so the recording in ``hnsw.txt`` holds for both.
"""

from __future__ import annotations

import sys
from pathlib import Path

# code/py goes on the path so `shared.retrieval` imports by name when the
# example is run directly instead of through pytest.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.retrieval import (
    build_corpus_index,
    build_index,
    buildHnsw,
    embed,
    hnswNeighbours,
    layerOf,
    load_corpus,
    search_index,
    searchHnsw,
)

#: The question the example searches for.
QUESTION = "How long is a Kestrel export download link valid?"

#: How many neighbours the walk asks for.
K = 5

# region walk
corpus = load_corpus()
index = build_corpus_index()
graph = buildHnsw(index["vectors"], index["ids"])

print("EXAMPLE data: the shipped Kestrel corpus, with precomputed vectors.")
print("shared/retrieval holds the embedding and the similarity.")
print()

print(f"Documents in the corpus: {len(index['ids'])}")
print(f"Layers in the HNSW graph: {graph['levels']}")
print()

# Cumulative membership: a document whose top layer is L is also present on
# every layer below L. Counting only top layers undercounts the floor.
print("Documents present on each layer (cumulative):")
for level in range(graph["levels"] - 1, -1, -1):
    count = sum(1 for entry_id in index["ids"] if layerOf(graph, entry_id) >= level)
    print(f"  layer {level}: {count} {'document' if count == 1 else 'documents'}")
print(
    "Every link joins two documents on the same layer. The bottom-layer beam "
    f"is HNSW_EF = 64, wider than this {len(index['ids'])}-document corpus, so "
    "on this corpus the floor visits every document."
)
print()

# The embedding is a lookup over the corpus's own precomputed vectors. No
# model runs here.
query = embed(QUESTION)
print(f"Query: {QUESTION}")
print()

trace = searchHnsw(graph, query, K)
print(f"The walk, from the top layer down ({K} results asked for):")
for step in trace["steps"]:
    print(
        f"  Layer {step['layer']}: entered at {step['entry']}, "
        f"finished at {step['best']}"
    )
    print(f"    visited ({len(step['visited'])}): {', '.join(step['visited'])}")
print()

print("The neighbours of the document the walk started from:")
start = trace["steps"][0]["entry"] if trace["steps"] else index["ids"][0]
for neighbour in hnswNeighbours(graph, start):
    print(f"  {neighbour}")
print()

print("The HNSW search and the exact search agree:")
approximate = [str(hit["id"]) for hit in trace["hits"]]
exact = [str(hit["id"]) for hit in search_index(index, query, K)]
for position, entry_id in enumerate(approximate):
    same = "same" if entry_id == exact[position] else "DIFFERENT"
    print(f"  {position + 1}. {entry_id}  {same}")
print(
    "  The HNSW search and the exact search agree: "
    f"{'yes' if ','.join(approximate) == ','.join(exact) else 'no'}"
)
# endregion walk


# region scale
def synthetic_points(count: int, dimensions: int, seed: int) -> list[list[float]]:
    """Deterministic points in [-1, 1), from a linear congruential generator."""
    state = seed
    points: list[list[float]] = []
    for _ in range(count):
        point: list[float] = []
        for _ in range(dimensions):
            state = (state * 1103515245 + 12345) % 2147483648
            point.append(state / 1073741824 - 1)
        points.append(point)
    return points


POINTS = synthetic_points(500, 8, seed=13)
POINT_IDS = [f"P{position:03d}" for position in range(len(POINTS))]
QUERIES = synthetic_points(20, 8, seed=777)
big_graph = buildHnsw(POINTS, POINT_IDS)
big_index = build_index(POINTS, POINT_IDS)

print()
print(
    "EXAMPLE data: 500 synthetic points in 8 dimensions, the ones exercise 13.2 tests on."
)
print(f"Layers in the HNSW graph: {big_graph['levels']}")
sizes = [
    sum(1 for entry_id in POINT_IDS if layerOf(big_graph, entry_id) >= level)
    for level in range(big_graph["levels"] - 1, -1, -1)
]
print(
    f"Documents present on each layer, top down: {', '.join(str(size) for size in sizes)}"
)
print(f"Averages over {len(QUERIES)} queries, 10 results each:")
print("  ef   points looked at   recall@10")
for ef in (10, 16, 32, 64):
    looked_at = 0
    found = 0
    for point in QUERIES:
        walk = searchHnsw(big_graph, point, 10, ef)
        looked_at += len(
            {entry_id for step in walk["steps"] for entry_id in step["visited"]}
        )
        truth = {str(hit["id"]) for hit in search_index(big_index, point, 10)}
        found += len(truth & {str(hit["id"]) for hit in walk["hits"]})
    print(
        f"  {ef:<4} {looked_at / len(QUERIES):>6.1f} of {len(POINTS)}"
        f"      {found / (10 * len(QUERIES)):.2f}"
    )
# endregion scale
