"""Exercise 13.2: build HNSW's layer structure in memory — the starter.

Chapter 12 embedded the corpus. Chapter 13 searches it, and this exercise is
the heart of that: you write the **graph** that a vector database writes for
you, and you show that it returns the same neighbours as the exact,
brute-force search.

YOUR CHANGE: implement ``build_hnsw``, ``hnsw_search``, ``search_hnsw``,
``hnsw_neighbours`` and ``layer_of``.

## The mental model

An HNSW index is a **stack of layers of graphs**. Every document is in
layer 0. A few documents are also in layer 1, fewer again in layer 2, and so
on. Each layer is a sparse graph whose edges join documents that are close
together in vector space.

A search walks the stack **from the top down**:

1. On the top layer, walk greedily to the node closest to the query.
2. Drop to the layer below and walk greedily again, starting from where you
   stopped. Use the better of the two as the starting point.
3. Repeat until you reach layer 0.
4. On layer 0, collect the ``k`` best candidates.

The upper layers are sparse and long-range: they get you roughly to the
right part of the space quickly. The bottom layer is dense and short-range:
it gets you exactly there. You never scan the whole corpus.

## The contract

``build_hnsw(vectors, ids)`` returns the graph:

- ``levels``: how many layers the stack has (at least 1).
- ``ids``: the document ids, in the order they were given.
- ``vectors``: the vectors, in the same order.
- ``levels_of``: the id of each document, its **top** layer. Layer 0 is the
  bottom layer, so the top layer is the largest number.
- ``neighbours``: for each id, for each layer it belongs to, the ids it is
  linked to on that layer. A document that belongs to layers 0 and 1 has
  ``neighbours[id][0]`` and ``neighbours[id][1]``, and **no**
  ``neighbours[id][2]``.

``layer_of(graph, id)`` gives a document's top layer.

``search_hnsw(graph, query, k)`` searches and reports what it did:

- ``hits``: the ``k`` nearest documents, best first, each with its ``id``
  and its ``score``.
- ``steps``: what happened, one entry per layer visited, **from the top layer
  down**. Each step has:
  - ``layer``: the layer it happened on;
  - ``entry``: the document the walk started from on that layer;
  - ``visited``: every document the walk looked at on that layer;
  - ``best``: the document the walk finished on.

``hnsw_search(graph, query, k)`` is ``search_hnsw(...)[hits]``, and nothing
else.

``hnsw_neighbours(graph, id)`` gives the ids one document is linked to, on
its own top layer.

## The rules

1. Every document is in layer 0, and every document has at least one
   neighbour on its own top layer.
2. A document is only on layers 0 to its own: it is never on a layer above
   its top layer.
3. An edge only ever joins two documents that are **close** — the closer two
   documents are, the more likely they are to be linked — and that are on
   the **same layer**: a neighbour listed on layer L is itself on layer L.
4. The walk is **greedy**: on a layer, keep moving to the neighbour that is
   closer to the query, and stop when no neighbour is closer.
5. The search visits the layers from the **top down**, and the ``steps`` come
   back in that order.
6. On the shipped 40-document corpus the result is the same as the exact
   search: the same ids in the same order, and the same scores. On 500
   points, many more than the search width, the search looks at fewer than
   half of them and still finds at least 9 in 10 of the true nearest
   neighbours: that is the whole point of the graph.
7. A ``k`` below 1 is refused: TypeScript rejects with a ``RangeError``,
   Python raises ``ValueError``.
8. The same vectors always give the same graph and the same answer.

## Use the shared layer

The similarity comes from the shared retrieval layer (``shared.retrieval``):
use ``cosine_similarity`` for every comparison, and ``build_corpus_index``
for the shipped corpus. Do not write your own cosine similarity — Chapter 12
embeds, Chapter 13 searches, and both must give the same number for the same
pair or a reader moving between them would meet two different answers.

The Python twin lives in ``code/py/exercises/13.2/starter/index.py`` and the
two agree name for name and value for value.
"""

from __future__ import annotations

from typing import Any, TypedDict

from shared.retrieval import cosine_similarity

__all__ = [
    "HNSW_EF",
    "HNSW_M",
    "HnswGraph",
    "HnswSearchTrace",
    "HnswStep",
    "build_hnsw",
    "cosine_similarity",
    "hnsw_neighbours",
    "hnsw_search",
    "layer_of",
    "search_hnsw",
]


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
    """The graph ``build_hnsw`` returns."""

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
    """What ``search_hnsw`` returns: the hits and the trace."""

    #: The ``k`` nearest documents, best first.
    hits: list[dict[str, Any]]
    #: What happened on each layer, from the top layer down.
    steps: list[HnswStep]


#: How many neighbours a document keeps on a layer.
HNSW_M = 8

#: How many candidates the walk keeps while it is descending.
HNSW_EF = 64


def build_hnsw(vectors: list[list[float]], ids: list[str]) -> HnswGraph:
    """Build the HNSW graph over the given vectors.

    The layer of a document comes from a deterministic rule that depends only
    on its position and on the size of the corpus, so the same vectors always
    give the same graph. On every layer a document is linked to the
    ``HNSW_M`` documents nearest to it on that layer, which is what keeps the
    edges short.

    See the module's docstring for the contract.
    """
    raise NotImplementedError("not implemented yet")


def search_hnsw(graph: HnswGraph, query: list[float], k: int) -> HnswSearchTrace:
    """Search the HNSW graph for the ``k`` nearest documents, and report the walk.

    See the module's docstring for the contract.
    """
    raise NotImplementedError("not implemented yet")


def hnsw_search(graph: HnswGraph, query: list[float], k: int) -> list[dict[str, Any]]:
    """Search the HNSW graph for the ``k`` nearest documents, best first.

    See the module's docstring for the contract.
    """
    raise NotImplementedError("not implemented yet")


def hnsw_neighbours(graph: HnswGraph, id: str) -> list[str]:
    """The ids one document is linked to, on its own top layer.

    See the module's docstring for the contract.
    """
    raise NotImplementedError("not implemented yet")


def layer_of(graph: HnswGraph, id: str) -> int:
    """The top layer of one document.

    See the module's docstring for the contract.
    """
    raise NotImplementedError("not implemented yet")
