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


def synthetic_points(count: int, dimensions: int, seed: int) -> list[list[float]]:
    """Deterministic points in [-1, 1), from a linear congruential generator.

    The shipped corpus has 40 documents, fewer than a typical search width, so
    a full scan passes every test written on it. These 500 points are many
    more than the width, so only a real graph walk can answer without looking
    at most of them. The TypeScript tests use the same generator and the same
    seeds, so both tracks test the same points.
    """
    state = seed
    points: list[list[float]] = []
    for _ in range(count):
        point: list[float] = []
        for _ in range(dimensions):
            state = (state * 1103515245 + 12345) % 2147483648
            point.append(state / 1073741824 - 1)
        points.append(point)
    return points


LARGE_VECTORS = synthetic_points(500, 8, seed=13)
LARGE_IDS = [f"P{position:03d}" for position in range(len(LARGE_VECTORS))]
LARGE_QUERIES = synthetic_points(20, 8, seed=777)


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
            for layer, bucket in graph["neighbours"][entry_id].items():
                # The documents on this layer nearest to `entry_id`, in
                # order. An edge must be drawn from the near ones, never from
                # the far end of the layer.
                by_distance = sorted(
                    (
                        other
                        for other in IDS
                        if other != entry_id and layer_of(graph, other) >= layer
                    ),
                    key=lambda other: distance_between(entry_id, other),
                )
                for other in bucket:
                    assert other in by_distance, (
                        f"{entry_id} links to {other} on layer {layer}, "
                        f"but {other} is not on that layer"
                    )
                    assert by_distance.index(other) < HNSW_M, (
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
        # looked at, and every candidate is on that layer.
        for step in trace["steps"]:
            assert step["layer"] >= 0
            assert step["visited"]
            for entry_id in step["visited"]:
                assert entry_id in IDS
                assert layer_of(graph, entry_id) >= step["layer"], (
                    f"{entry_id} was visited on layer {step['layer']}, "
                    "which it is not on"
                )
        # The walk starts on the top layer, and each layer starts where the
        # layer above it finished.
        assert trace["steps"][0]["layer"] == graph["levels"] - 1
        for above, below in zip(trace["steps"], trace["steps"][1:]):
            assert below["entry"] == above["best"]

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


class TestAnHnswIndexLargerThanItsSearchWidth:
    """On 500 points a scan, or a single flat layer, can no longer pass."""

    def test_builds_a_hierarchy_whose_upper_layers_are_sparser(self) -> None:
        graph = build_hnsw(LARGE_VECTORS, LARGE_IDS)
        assert graph["levels"] >= 3, "500 points should need several layers"
        sizes = [
            sum(1 for entry_id in LARGE_IDS if layer_of(graph, entry_id) >= layer)
            for layer in range(graph["levels"])
        ]
        assert sizes[0] == len(LARGE_IDS)
        for layer in range(1, graph["levels"]):
            assert 0 < sizes[layer] < sizes[layer - 1], (
                f"layer {layer} holds {sizes[layer]} documents and the layer "
                f"below it {sizes[layer - 1]}: each layer must be sparser"
            )

    def test_links_a_document_only_to_documents_on_the_same_layer(self) -> None:
        graph = build_hnsw(LARGE_VECTORS, LARGE_IDS)
        for entry_id in LARGE_IDS:
            for layer, bucket in graph["neighbours"][entry_id].items():
                for other in bucket:
                    assert layer_of(graph, other) >= layer, (
                        f"{entry_id} links to {other} on layer {layer}, "
                        f"but {other}'s top layer is {layer_of(graph, other)}"
                    )

    def test_looks_at_fewer_than_half_the_points(self) -> None:
        graph = build_hnsw(LARGE_VECTORS, LARGE_IDS)
        looked_at: list[int] = []
        for query in LARGE_QUERIES:
            trace = search_hnsw(graph, query, 10)
            seen = {entry_id for step in trace["steps"] for entry_id in step["visited"]}
            looked_at.append(len(seen))
        average = sum(looked_at) / len(looked_at)
        assert average < len(LARGE_IDS) / 2, (
            f"the search looked at {average:.0f} of {len(LARGE_IDS)} points on "
            "average: that is close to a full scan"
        )

    def test_still_finds_nearly_all_of_the_true_nearest_neighbours(self) -> None:
        graph = build_hnsw(LARGE_VECTORS, LARGE_IDS)
        recalls: list[float] = []
        for query in LARGE_QUERIES:
            found = {hit["id"] for hit in hnsw_search(graph, query, 10)}
            exact = set(exact_ids(query, LARGE_VECTORS, LARGE_IDS, 10))
            recalls.append(len(found & exact) / 10)
        assert sum(recalls) / len(recalls) >= 0.9
