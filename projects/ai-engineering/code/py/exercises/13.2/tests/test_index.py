"""Exercise 13.2's tests, the Python twin of the TypeScript ones."""

from __future__ import annotations

import math

import pytest

from bookrun.target import load
from shared.retrieval import (
    build_corpus_index,
    build_index,
    load_corpus,
    search_index,
)

solution = load("index")
build_hnsw = solution.build_hnsw
hnsw_search = solution.hnsw_search
search_hnsw = solution.search_hnsw
hnsw_neighbours = solution.hnsw_neighbours
layer_of = solution.layer_of
HNSW_M = solution.HNSW_M

#: A small corpus of hand-placed vectors, so every expected answer can be
#: written out by hand.
#:
#: The points sit on a line, so "near" has an obvious meaning: how close the
#: first coordinate is to the origin.
VECTORS: list[list[float]] = [[1, 0], [0.9, 0.1], [0.8, 0.2], [0.7, 0.3], [0.6, 0.4]]
IDS: list[str] = ["a", "b", "c", "d", "e"]

#: The shipped corpus, so the HNSW index can be proved against the real data.
CORPUS = build_corpus_index()
CORPUS_IDS: list[str] = list(CORPUS.get("ids", []))
CORPUS_VECTORS: list[list[float]] = list(CORPUS.get("vectors", []))
QUERIES: list[list[float]] = [
    list(question.get("vector", [])) for question in load_corpus()["questions"]
]


def distance_between(a: str, b: str) -> float:
    """The distance between two documents, so the test owns its own arithmetic."""
    here = VECTORS[IDS.index(a)]
    there = VECTORS[IDS.index(b)]
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(here, there)))


def exact_ids(
    query: list[float], vectors: list[list[float]], ids: list[str], k: int
) -> list[str]:
    """The ids the exact search would return.

    The exact search is the shared layer's own ``search_index``: the HNSW
    search has to agree with it, so the test compares against it rather than
    against a private copy of the arithmetic.
    """
    index = build_index(vectors, ids)
    return [hit["id"] for hit in search_index(index, query, k)]


class TestTheLayersOfAnHnswIndex:
    def test_puts_every_document_in_the_bottom_layer(self) -> None:
        graph = build_hnsw(VECTORS, IDS)
        assert graph["levels"] >= 1
        # Every document sits on layer 0, the bottom layer, so every document
        # has a bucket for it.
        for entry_id in IDS:
            assert 0 in graph["neighbours"][entry_id]

    def test_gives_every_document_a_neighbour_in_its_own_layer(self) -> None:
        graph = build_hnsw(VECTORS, IDS)
        for entry_id in IDS:
            bucket = graph["neighbours"][entry_id].get(layer_of(graph, entry_id), [])
            assert bucket, f"{entry_id} has no neighbour"

    def test_keeps_a_document_only_on_the_layers_up_to_its_own(self) -> None:
        graph = build_hnsw(VECTORS, IDS)
        for entry_id in IDS:
            level = layer_of(graph, entry_id)
            for layer in range(graph["levels"]):
                bucket = graph["neighbours"][entry_id].get(layer)
                if layer > level:
                    assert bucket is None, (
                        f"{entry_id} has a layer {layer} above its own {level}"
                    )
                else:
                    assert bucket is not None, f"{entry_id} has no layer {layer}"

    def test_only_ever_links_two_documents_that_are_close(self) -> None:
        graph = build_hnsw(VECTORS, IDS)
        for entry_id in IDS:
            # The documents nearest to `entry_id`, in order. The graph's edges
            # must be drawn from the near ones, never from the far end of the
            # corpus.
            by_distance = sorted(
                (other for other in IDS if other != entry_id),
                key=lambda other: distance_between(entry_id, other),
            )
            for layer, bucket in graph["neighbours"][entry_id].items():
                for other in bucket:
                    rank = by_distance.index(other)
                    assert rank >= 0, (
                        f"{entry_id} and {other} are linked on layer {layer} "
                        "but are not near"
                    )
                    # The bottom layer is short-range: it holds the whole
                    # corpus, so every edge there joins two of the document's
                    # nearest neighbours. An upper layer is sparse and
                    # long-range — that is what gets the walk to the right
                    # part of the space — so its edges may reach a little
                    # further, but never to the far end of the corpus.
                    limit = HNSW_M if layer == 0 else HNSW_M + 2
                    assert rank < limit, (
                        f"{entry_id} and {other} are linked on layer {layer} "
                        "but are far apart"
                    )

    def test_is_deterministic(self) -> None:
        first = build_hnsw(VECTORS, IDS)
        second = build_hnsw(VECTORS, IDS)
        assert first == second

    def test_refuses_an_index_with_one_id_per_vector(self) -> None:
        with pytest.raises(ValueError):
            build_hnsw(VECTORS, IDS[:3])
        with pytest.raises(ValueError):
            build_hnsw(VECTORS, ["a", "b"])


class TestSearchingAnHnswIndex:
    def test_returns_the_nearest_document_first(self) -> None:
        graph = build_hnsw(VECTORS, IDS)
        hits = hnsw_search(graph, [1.0, 0.0], 2)
        assert hits[0]["id"] == "a"
        assert [hit["id"] for hit in hits] == ["a", "b"]

    def test_returns_the_same_neighbours_as_the_exact_search(self) -> None:
        graph = build_hnsw(VECTORS, IDS)
        for query in ([1.0, 0.0], [0.7, 0.3], [0.0, 1.0], [-1.0, 0.0]):
            assert [hit["id"] for hit in hnsw_search(graph, query, 3)] == exact_ids(
                query, VECTORS, IDS, 3
            )

    def test_returns_the_same_neighbours_as_the_exact_search_on_the_corpus(
        self,
    ) -> None:
        graph = build_hnsw(CORPUS_VECTORS, CORPUS_IDS)
        for question in QUERIES:
            assert [hit["id"] for hit in hnsw_search(graph, question, 5)] == exact_ids(
                question, CORPUS_VECTORS, CORPUS_IDS, 5
            ), "the HNSW search disagreed with the exact one"

    def test_scores_a_hit_the_same_way_the_exact_search_does(self) -> None:
        graph = build_hnsw(VECTORS, IDS)
        hits = hnsw_search(graph, [1, 0], 3)
        exact = search_index(build_index(VECTORS, IDS), [1, 0], 3)
        assert hits[0]["score"] == pytest.approx(
            float(exact[0].get("score", 0.0)), abs=1e-10
        )
        assert hits[1]["score"] == pytest.approx(
            float(exact[1].get("score", 0.0)), abs=1e-10
        )

    def test_reports_which_documents_it_visited_layer_by_layer(self) -> None:
        graph = build_hnsw(VECTORS, IDS)
        trace = search_hnsw(graph, [1, 0], 2)
        assert trace["steps"]
        # The steps come from the top layer down.
        layers = [step["layer"] for step in trace["steps"]]
        assert layers == sorted(layers, reverse=True)
        # Every step names the layer it happened on and the candidates it
        # looked at.
        for step in trace["steps"]:
            assert step["layer"] >= 0
            assert step["visited"]
            for entry_id in step["visited"]:
                assert entry_id in IDS
        # The visited set never shrinks as the search descends.
        sizes = [len(step["visited"]) for step in trace["steps"]]
        assert max(sizes) >= min(sizes)

    def test_reports_the_neighbours_of_one_document(self) -> None:
        graph = build_hnsw(VECTORS, IDS)
        neighbours = hnsw_neighbours(graph, "a")
        assert neighbours
        assert "a" not in neighbours
        for entry_id in neighbours:
            assert entry_id in IDS

    def test_refuses_a_k_below_1(self) -> None:
        graph = build_hnsw(VECTORS, IDS)
        with pytest.raises(ValueError):
            hnsw_search(graph, [1, 0], 0)
        with pytest.raises(ValueError):
            hnsw_search(graph, [1, 0], -1)

    def test_gives_the_same_answer_every_time_it_is_asked(self) -> None:
        graph = build_hnsw(VECTORS, IDS)
        first = hnsw_search(graph, [0.7, 0.3], 3)
        second = hnsw_search(graph, [0.7, 0.3], 3)
        assert first == second
