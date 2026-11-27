"""The shared HNSW layer's own tests.

The lab, the exercise and the example used to carry three copies of this
algorithm. There is now one implementation in ``shared/retrieval/hnsw.py``,
and these tests hold its contract: a deterministic graph, short links, a
top-down trace, and hits that agree with the shared exact search on the
shipped corpus. The TypeScript twin is
``code/ts/shared/retrieval/hnsw.test.ts``.
"""

from __future__ import annotations

import pytest

from shared.retrieval import (
    HNSW_EF,
    HNSW_M,
    ScoredId,
    build_hnsw,
    buildCorpusIndex,
    embed,
    hnswNeighbours,
    hnswSearch,
    layer_of,
    search_hnsw,
    searchIndex,
)

SMALL_VECTORS = [[1.0, 0.0], [0.9, 0.1], [0.0, 1.0], [-1.0, 0.0]]
SMALL_IDS = ["a", "b", "c", "d"]
QUESTION = "How long is a Kestrel export download link valid?"


class TestBuildHnsw:
    def test_builds_a_deterministic_graph_with_short_links(self) -> None:
        first = build_hnsw(SMALL_VECTORS, SMALL_IDS)
        second = build_hnsw(SMALL_VECTORS, SMALL_IDS)
        assert first == second
        assert first["levels"] >= 1
        assert first["ids"] == SMALL_IDS
        for entry_id in SMALL_IDS:
            assert 0 <= layer_of(first, entry_id) < first["levels"]
            assert len(hnswNeighbours(first, entry_id)) <= HNSW_M

    def test_handles_an_empty_corpus_and_refuses_mismatched_inputs(self) -> None:
        assert build_hnsw([], []) == {
            "levels": 1,
            "ids": [],
            "vectors": [],
            "levels_of": {},
            "neighbours": {},
        }
        with pytest.raises(ValueError):
            build_hnsw([[1.0]], ["a", "b"])
        with pytest.raises(TypeError):
            build_hnsw([[1.0]], [1])  # type: ignore[list-item] # pyright: ignore[reportArgumentType]


class TestSearchHnsw:
    def test_finds_the_same_nearest_neighbours_as_the_exact_search(self) -> None:
        index = buildCorpusIndex()
        graph = build_hnsw(index["vectors"], index["ids"])
        query = embed(QUESTION)
        k = 5
        expected: list[ScoredId] = [
            {"id": row["id"], "score": row["score"]}
            for row in searchIndex(index, query, k)
        ]
        assert hnswSearch(graph, query, k) == expected

    def test_reports_a_top_down_trace_that_includes_the_beam_entry_point(self) -> None:
        index = buildCorpusIndex()
        graph = build_hnsw(index["vectors"], index["ids"])
        query = embed(QUESTION)
        trace = search_hnsw(graph, query, 5)
        assert len(trace["hits"]) == 5
        assert len(trace["steps"]) == graph["levels"]
        for position, step in enumerate(trace["steps"]):
            assert step["layer"] == graph["levels"] - 1 - position
            assert step["visited"][0] == step["entry"]
            assert isinstance(step["best"], str)
        assert trace["steps"][-1]["best"] == trace["hits"][0]["id"]

    def test_handles_an_empty_graph_and_refuses_k_below_one(self) -> None:
        assert search_hnsw(build_hnsw([], []), [1, 0], 3) == {
            "hits": [],
            "steps": [],
        }
        graph = build_hnsw(SMALL_VECTORS, SMALL_IDS)
        with pytest.raises(ValueError):
            search_hnsw(graph, [1, 0], 0)
        assert search_hnsw(graph, [1, 0], HNSW_EF)["hits"]
