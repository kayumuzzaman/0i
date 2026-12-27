"""The one HNSW implementation in the book, shared by every chapter, lab and
exercise that needs an approximate index.

HNSW -- the Hierarchical Navigable Small World graph -- is a stack of layers
of graphs. Every document is in layer 0; a few are also in layer 1, fewer
again in layer 2. On each layer a document links to its nearest neighbours,
so the links are short. A search walks the stack from the top down: greedy
hops on the sparse upper layers get it to the right part of the space, and a
beam search on the dense bottom layer gets it to the right documents.

This is the shared implementation (house rule R24: one copy of each
algorithm, in ``code/{ts,py}/shared/retrieval/``). The similarity comes from
:func:`cosine_similarity` in the same layer, so the graph and the search use
exactly the same scores as the exact search. Teaching files may re-export
these functions under chapter-local names; they must not rewrite them.

## What this is and is not

It is a **deterministic, offline teaching index**, not a production vector
database. Layer assignment depends only on a document's position, and the
greedy walk starts at the nearest top-layer document rather than sampling an
entry point; that makes the trace reproducible across both language tracks
and across runs. The bottom layer searches with a beam of width ``ef`` (``HNSW_EF``
by default), which is the speed-versus-recall knob. Every link joins two
documents on the same layer.

The TypeScript twin is ``code/ts/shared/retrieval/hnsw.ts``; the two agree
name for name, argument for argument and value for value.
"""

from __future__ import annotations

import math
from typing import TypedDict

from shared.retrieval.retrieval import ScoredId, cosine_similarity

__all__ = [
    "HNSW_EF",
    "HNSW_M",
    "HnswGraph",
    "HnswSearchTrace",
    "HnswStep",
    "ScoredId",
    "buildHnsw",
    "build_hnsw",
    "cosineSimilarity",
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

# Re-export the shared similarity so a chapter can import the whole HNSW
# surface from this one module.
cosineSimilarity = cosine_similarity


class HnswStep(TypedDict):
    """One step of the walk: what happened on one layer."""

    #: The layer the walk happened on.
    layer: int
    #: The document the walk started from on that layer.
    entry: str
    #: Every document the walk looked at on that layer.
    visited: list[str]
    #: The document the walk finished on.
    best: str


class HnswGraph(TypedDict):
    """The graph :func:`build_hnsw` returns."""

    #: How many layers the stack has.
    levels: int
    #: The document ids, in the order they were given.
    ids: list[str]
    #: The vectors, in the same order.
    vectors: list[list[float]]
    #: The top layer of each document, keyed by id.
    levels_of: dict[str, int]
    #: The neighbours of each document, by layer.
    neighbours: dict[str, dict[int, list[str]]]


class HnswSearchTrace(TypedDict):
    """What :func:`search_hnsw` returns: the hits and the trace."""

    #: The ``k`` nearest documents, best first.
    hits: list[ScoredId]
    #: What happened on each layer, from the top layer down.
    steps: list[HnswStep]


#: How many neighbours a document keeps on a layer.
HNSW_M = 8

#: How many candidates the walk keeps while it is descending.
HNSW_EF = 64


def build_hnsw(vectors: list[list[float]], ids: list[str]) -> HnswGraph:
    """Build the HNSW graph over the given vectors.

    The layer of a document comes from a deterministic rule that depends only
    on its position and the size of the corpus, so the same vectors always
    give the same graph. On every layer a document is linked to the
    ``HNSW_M`` documents nearest to it on that layer, which keeps the edges
    short.

    The nearest neighbours always come from the members of the same layer:
    the bottom layer holds the whole corpus, and an upper layer holds only
    its own members, so no link ever crosses from one layer to another. The
    number of layers is chosen so that the top layer holds at least two
    documents, which gives the walk somewhere to go from the first layer on.

    **Edge cases.** An empty pair of lists gives a one-level empty graph;
    mismatched lengths and non-string ids are refused.
    """
    if len(vectors) != len(ids):
        raise ValueError("build_hnsw needs one id per vector")
    for entry_id in ids:
        if not isinstance(entry_id, str):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise TypeError("ids must be strings")
    if not ids:
        return {
            "levels": 1,
            "ids": [],
            "vectors": [],
            "levels_of": {},
            "neighbours": {},
        }

    levels_of: dict[str, int] = {}
    neighbours: dict[str, dict[int, list[str]]] = {}
    position = {entry_id: index for index, entry_id in enumerate(ids)}

    # One layer per doubling of the corpus. Layer L holds every 2**L-th
    # document, so the top layer, the largest L with 2**L < n, holds at
    # least two documents and the bottom holds all of them.
    levels = 1 if len(ids) < 3 else math.floor(math.log2(len(ids) - 1)) + 1
    for index, entry_id in enumerate(ids):
        levels_of[entry_id] = _layer_for(index, levels)
        neighbours[entry_id] = {}

    for layer in range(levels):
        members = [entry_id for entry_id in ids if levels_of[entry_id] >= layer]
        for entry_id in members:
            # Links stay inside the layer: a neighbour on layer L is itself
            # on layer L.
            same_layer = [other for other in members if other != entry_id]
            neighbours[entry_id][layer] = _nearest_within(
                entry_id, same_layer, vectors, position, HNSW_M
            )

    return {
        "levels": levels,
        "ids": list(ids),
        "vectors": [list(vector) for vector in vectors],
        "levels_of": levels_of,
        "neighbours": neighbours,
    }


def layer_of(graph: HnswGraph, id: str) -> int:
    """The top layer of one document."""
    level = graph["levels_of"].get(id)
    if level is None:
        raise ValueError(f"{id} is not in the graph")
    return level


def hnsw_neighbours(graph: HnswGraph, id: str) -> list[str]:
    """The ids one document is linked to, on its own top layer."""
    level = layer_of(graph, id)
    return list(graph["neighbours"].get(id, {}).get(level, []))


def search_hnsw(
    graph: HnswGraph, query: list[float], k: int, ef: int = HNSW_EF
) -> HnswSearchTrace:
    """Search the HNSW graph for the ``k`` nearest documents, and report the walk.

    Every layer but the bottom is a greedy walk: move to the closer neighbour
    and stop when no neighbour is closer. The layers are visited top down and
    the node the walk finishes on is where the next layer starts. The bottom
    layer is a beam of width ``ef`` (``HNSW_EF`` unless you pass another, and
    never narrower than ``k``); it keeps going while the best candidate can
    still beat the worst result.

    **Edge cases.** An empty graph returns no hits and no steps. ``k`` or
    ``ef`` below 1 is refused. Hits are ordered by descending score, with the index's own
    order as the tie-break -- the same rule the exact search uses.
    """
    if not isinstance(k, int) or isinstance(k, bool) or k < 1:  # pyright: ignore[reportUnnecessaryIsInstance]
        raise ValueError("k must be a number of at least 1")
    if not isinstance(ef, int) or isinstance(ef, bool) or ef < 1:  # pyright: ignore[reportUnnecessaryIsInstance]
        raise ValueError("ef must be a number of at least 1")
    ids = graph["ids"]
    if not ids:
        return {"hits": [], "steps": []}

    vectors = graph["vectors"]
    position = {entry_id: index for index, entry_id in enumerate(ids)}
    levels_of = graph["levels_of"]

    def score_of(entry_id: str) -> float:
        return cosine_similarity(query, vectors[position[entry_id]])

    # The tie-break is the index's own order. Without it the HNSW search and
    # the exact search would disagree about a tie in the same corpus.
    def order(item: ScoredId) -> tuple[float, int]:
        return (-item["score"], position[item["id"]])

    steps: list[HnswStep] = []

    # The top layer is small, so its entry point is looked up directly. That
    # makes the walk reproducible: the same query always starts in the same
    # place.
    top = [entry_id for entry_id in ids if levels_of[entry_id] == graph["levels"] - 1]
    current = min(top, key=lambda entry_id: (-score_of(entry_id), position[entry_id]))

    for layer in range(graph["levels"] - 1, -1, -1):
        entry = current
        visited: list[str] = []
        best = entry
        best_score = score_of(entry)

        if layer > 0:
            visited.append(entry)
            while True:
                candidates = graph["neighbours"].get(best, {}).get(layer, [])
                moved = False
                for candidate in candidates:
                    if candidate in visited:
                        continue
                    visited.append(candidate)
                    score = score_of(candidate)
                    if score > best_score or (
                        score == best_score and position[candidate] < position[best]
                    ):
                        best_score = score
                        best = candidate
                        moved = True
                if not moved:
                    break
            steps.append(
                {"layer": layer, "entry": entry, "visited": visited, "best": best}
            )
            current = best
            continue

        # The bottom layer: a beam of width max(ef, k).
        results, visited_bottom = _beam_search(
            graph, query, position, entry, layer, k, ef
        )
        visited.extend(visited_bottom)

        final_best = results[0]["id"] if results else entry
        steps.append(
            {"layer": layer, "entry": entry, "visited": visited, "best": final_best}
        )
        current = final_best

        return {"hits": sorted(results, key=order)[:k], "steps": steps}

    return {"hits": [], "steps": steps}


def hnsw_search(
    graph: HnswGraph, query: list[float], k: int, ef: int = HNSW_EF
) -> list[ScoredId]:
    """Search the HNSW graph for the ``k`` nearest documents, best first."""
    return search_hnsw(graph, query, k, ef)["hits"]


# The camelCase aliases let a caller use the same names as the TypeScript
# track; the rest of the shared layer exposes both spellings too.
buildHnsw = build_hnsw
layerOf = layer_of
hnswNeighbours = hnsw_neighbours
searchHnsw = search_hnsw
hnswSearch = hnsw_search


def _beam_search(
    graph: HnswGraph,
    query: list[float],
    position: dict[str, int],
    entry: str,
    layer: int,
    k: int,
    ef: int,
) -> tuple[list[ScoredId], list[str]]:
    """Search the bottom layer with a beam of width ``max(ef, k)``.

    The beam keeps two lists: the candidates still to look at and the best
    results found so far. It stops when the best candidate cannot beat the
    worst result, which is what makes the width a speed-and-recall knob rather
    than a fixed cost. It returns the results and the documents it looked at.
    """
    vectors = graph["vectors"]
    width = max(ef, k)

    def score_of(entry_id: str) -> float:
        return cosine_similarity(query, vectors[position[entry_id]])

    def order(item: ScoredId) -> tuple[float, int]:
        return (-item["score"], position[item["id"]])

    candidates: list[ScoredId] = []
    results: list[ScoredId] = []
    seen: set[str] = set()
    visited: list[str] = []

    def push(entry_id: str) -> None:
        if entry_id in seen:
            return
        seen.add(entry_id)
        visited.append(entry_id)
        scored: ScoredId = {"id": entry_id, "score": score_of(entry_id)}
        candidates.append(scored)
        candidates.sort(key=order)
        results.append(scored)
        results.sort(key=order)
        del candidates[width:]
        del results[width:]

    # The beam records every document it looks at, the entry point included.
    push(entry)

    while candidates:
        candidate = candidates[0]
        worst = results[-1] if results else None
        if (
            len(results) >= width
            and worst is not None
            and order(candidate) >= order(worst)
        ):
            break
        candidates.pop(0)
        for neighbour in graph["neighbours"].get(candidate["id"], {}).get(layer, []):
            push(neighbour)

    return results, visited


def _layer_for(position: int, levels: int) -> int:
    """The layer of the document at ``position``."""
    level = 0
    remaining = position
    while level < levels - 1 and remaining % 2 == 0:
        remaining //= 2
        level += 1
    return level


def _nearest_within(
    id: str,
    candidates: list[str],
    vectors: list[list[float]],
    position: dict[str, int],
    count: int,
) -> list[str]:
    """The ``count`` ids in ``candidates`` nearest to ``id``, nearest first."""
    here = vectors[position[id]]
    scored: list[tuple[float, int, str]] = []
    for other in candidates:
        if other == id:
            continue
        other_position = position[other]
        scored.append(
            (cosine_similarity(here, vectors[other_position]), other_position, other)
        )
    scored.sort(key=lambda entry: (-entry[0], entry[1]))
    return [entry[2] for entry in scored[:count]]
