"""Lab 13's checkpoint tests.

The TypeScript twin of this suite lives at
``code/ts/labs/13/tests/checkpoints.test.ts``; the two assert the same
numbers, so a reader who moves between the language tracks sees one score,
not two.
"""

from __future__ import annotations

import asyncio
import math
import os
from typing import Any, cast

import pytest
from corpus import QUERIES, documents
from hnsw import build_hnsw, hnsw_search, search_hnsw


def _two_dim(_text: str) -> list[float]:
    return [1.0, 0.0]
from postgres import (
    CONTAINER,
    postgres_available,
    psql_escape_literal,
    resolve_container,
    resolve_container_async,
    run_psql,
    vector_literal,
)
from retrieval import (
    DIMENSIONS,
    IndexEntry,
    build_corpus_index,
    embed,
    load_corpus,
    search_index,
)

from bookrun.target import load

solution = load("index")

DOCUMENTS = documents()

#: A small index, so the expected answers can be written out by hand.
VECTORS = [[1, 0], [0.9, 0.1], [0, 1], [-1, 0]]
IDS = ["a", "b", "c", "d"]


async def _noop_run(_sql: str, _params: list[Any]) -> list[dict[str, Any]]:
    """A runner that records nothing: used where the store must refuse to build."""
    return []


class TestCheckpoint1LabWorksOffline:
    def test_builds_an_index_and_searches_it_without_any_network_or_key(self) -> None:
        index = solution.build_index(VECTORS, IDS)
        assert index["ids"] == IDS
        assert len(index["vectors"]) == 4

        results = solution.search_index(index, [1, 0], 2)
        assert [result["id"] for result in results] == ["a", "b"]
        assert results[0]["score"] == pytest.approx(1, abs=1e-10)
        # "b" is [0.9, 0.1], so its cosine similarity is 0.9 / sqrt(0.82).
        assert results[1]["score"] == pytest.approx(0.9 / math.sqrt(0.82), abs=1e-10)

    def test_keeps_copies_so_a_later_change_changes_nothing(self) -> None:
        vectors = [[1, 0], [0, 1]]
        ids = ["a", "b"]
        index = solution.build_index(vectors, ids)
        vectors[0] = [0, 0]
        ids[0] = "changed"
        assert index["ids"] == ["a", "b"]
        assert index["vectors"][0] == [1, 0]

    def test_refuses_an_index_whose_ids_and_vectors_disagree(self) -> None:
        with pytest.raises(ValueError, match="one id per vector"):
            solution.build_index([[1, 0]], ["a", "b"])

    def test_refuses_a_k_below_1(self) -> None:
        index = solution.build_index(VECTORS, IDS)
        with pytest.raises(ValueError):
            solution.search_index(index, [1, 0], -1)
        with pytest.raises(ValueError):
            solution.search_index(index, [1, 0], 0)


class TestCheckpoint2SearchReturnsNearestNeighbours:
    def test_ranks_the_corpus_own_questions_by_the_labelled_answer(self) -> None:
        index = solution.build_corpus_index()
        for question in QUERIES:
            # `embed` finds the question's own shipped vector by an exact
            # text match, the same lookup a real caller would make.
            results = solution.search_index(index, embed(question["text"]), 1)
            assert results[0]["id"] == question["expected"], question["id"]

    def test_returns_exactly_as_many_results_as_the_index_holds(self) -> None:
        index = solution.build_index(
            [document["vector"] for document in DOCUMENTS],
            [document["id"] for document in DOCUMENTS],
        )
        results = solution.search_index(index, embed(QUERIES[0]["text"]), 100)
        assert len(results) == 40

    def test_keeps_the_index_order_when_two_documents_score_the_same(self) -> None:
        index = solution.build_index([[1, 0], [1, 0]], ["first", "second"])
        results = solution.search_index(index, [1, 0], 2)
        assert [result["id"] for result in results] == ["first", "second"]


class TestCheckpoint3FilterNarrowsResults:
    def test_keeps_only_the_documents_the_readers_groups_allow(self) -> None:
        index = solution.build_corpus_index()
        query = embed(QUERIES[0]["text"])
        all_results = solution.search_index(index, query, 40)
        def _finance_filter(entry: IndexEntry) -> bool:
            return "finance" in (entry.get("accessGroups") or [])

        allowed = solution.search_index(
            index, query, 40, _finance_filter
        )
        assert len(allowed) < len(all_results)
        by_id = {document["id"]: document for document in DOCUMENTS}
        for result in allowed:
            assert "finance" in by_id[result["id"]]["accessGroups"]
        allowed_ids = {result["id"] for result in allowed}
        for result in all_results:
            if "finance" not in by_id[result["id"]]["accessGroups"]:
                assert result["id"] not in allowed_ids

    def test_never_scores_a_document_the_filter_rejects(self) -> None:
        index = solution.build_corpus_index()
        seen: list[str] = []

        def rejecting_filter(entry: dict[str, Any]) -> bool:
            seen.append(entry["id"])
            return "security" in (entry.get("accessGroups") or [])

        solution.search_index(index, embed(QUERIES[0]["text"]), 40, rejecting_filter)
        # The filter is called once per candidate, and the score is only
        # computed for the candidates it keeps. The dataset's one
        # non-retrievable document is excluded before the caller's filter runs:
        # 39, not the corpus's 40.
        assert len(seen) == 39
        assert "KES-DOC-025" not in seen

    def test_denies_a_document_with_no_recorded_tenant_or_access_groups(self) -> None:
        candidates = [
            {
                "id": "KES-DOC-001",
                "score": 0.9,
                "tenantId": "kestrel-platform",
                "accessGroups": ["engineering"],
            },
            {"id": "KES-DOC-999", "score": 0.5},
        ]
        # A caller tenant is required: with no tenant to check, the shared
        # filter fails closed rather than applying the group rule across tenants.
        options = {"tenantId": "kestrel-platform"}
        kept = solution.apply_access_filter(candidates, ["engineering"], options)
        assert [candidate["id"] for candidate in kept] == ["KES-DOC-001"]
        assert solution.apply_access_filter(candidates, [], options) == []
        assert solution.apply_access_filter(candidates, ["engineering"]) == []


class TestThePostgresContainerIsFoundWhereverTheBookIsCheckedOut:
    def test_prefers_the_container_named_in_the_environment(self) -> None:
        assert resolve_container({"KESTREL_PG_CONTAINER": "my-postgres-1"}) == "my-postgres-1"

    def test_falls_back_to_discovery_and_never_to_a_hard_coded_worktree_name(self) -> None:
        resolved = resolve_container({})
        assert resolved != ""
        assert "m5-ch13" not in resolved
        assert resolved.endswith("-postgres-1")

    def test_uses_the_discovered_container_when_nothing_is_set(self) -> None:
        assert CONTAINER == resolve_container(dict(os.environ))

    def test_reports_a_container_it_could_not_find_rather_than_guessing(self) -> None:
        missing = asyncio.run(resolve_container_async({"KESTREL_PG_CONTAINER": ""}))
        assert missing is None or missing.endswith("-postgres-1")


class TestCheckpoint4PgvectorAgreesWithInProcessSearch:
    def test_produces_the_same_top_k_as_the_exact_search(self) -> None:
        if not postgres_available():
            pytest.skip(
                "no local Postgres. Run `make up` in the repository root, "
                "then re-run this suite."
            )

        schema = run_psql(solution.pgvector_schema())
        assert schema["code"] == 0
        assert "ERROR" not in schema["stderr"]

        index = solution.build_corpus_index()

        # The dataset marks one document as not retrievable. The in-process
        # search skips it, so it must not reach the table: a SQL search would
        # return it.
        quarantined = [d["id"] for d in DOCUMENTS if not d["defaultRetrievable"]]
        assert quarantined == ["KES-DOC-025"]

        rows: list[str] = []
        for document in DOCUMENTS:
            if not document["defaultRetrievable"]:
                continue
            rows.append(
                ", ".join(
                    [
                        psql_escape_literal(document["id"]),
                        psql_escape_literal(document["title"]),
                        psql_escape_literal(document["text"]),
                        f"'{vector_literal(document['vector'])}'",
                        "'{" + ",".join(document["accessGroups"]) + "}'",
                        psql_escape_literal(document["tenantId"]),
                    ]
                )
            )
        inserted = run_psql(
            "INSERT INTO kestrel_ch13_documents "
            "(id, title, body, embedding, access_groups, tenant_id) "
            f"VALUES {', '.join(f'({row})' for row in rows)} "
            "ON CONFLICT (id) DO UPDATE SET embedding = EXCLUDED.embedding, "
            "access_groups = EXCLUDED.access_groups;"
        )
        assert inserted["code"] == 0
        assert "ERROR" not in inserted["stderr"]
        # A table from an earlier run may still hold it.
        removed = run_psql(
            "DELETE FROM kestrel_ch13_documents "
            f"WHERE id IN ({', '.join(psql_escape_literal(i) for i in quarantined)});"
        )
        assert removed["code"] == 0
        assert "ERROR" not in removed["stderr"]

        for question in QUERIES:
            query = embed(question["text"])
            q_groups: list[str] = question["groups"]
            q_tenant: str = question["tenant_id"]

            def _reader_matches(entry: IndexEntry, groups: list[str] = q_groups, tenant: str = q_tenant) -> bool:
                if entry.get("tenantId") != tenant:
                    return False
                entry_groups: list[str] = entry.get("accessGroups") or []
                return bool(set(entry_groups) & set(groups))

            in_process = solution.search_index(
                index,
                query,
                3,
                _reader_matches,
            )
            groups_literal = "{" + ",".join(question["groups"]) + "}"
            sql = run_psql(
                f"SELECT id, 1 - (embedding <=> '{vector_literal(query)}'::vector) AS score "
                "FROM kestrel_ch13_documents "
                f"WHERE tenant_id = '{q_tenant}' "
                f"AND access_groups && '{groups_literal}'::text[] "
                f"ORDER BY embedding <=> '{vector_literal(query)}'::vector "
                "LIMIT 3;"
            )
            assert sql["code"] == 0
            assert "ERROR" not in sql["stderr"]
            from_sql = [str(row["id"]) for row in sql["rows"]]
            from_process = [result["id"] for result in in_process]
            assert from_sql == from_process, question["id"]

            # The same groups in another tenant see nothing.
            crossed = run_psql(
                "SELECT id FROM kestrel_ch13_documents "
                "WHERE tenant_id = 'not-a-kestrel-tenant' "
                f"AND access_groups && '{groups_literal}'::text[] "
                f"ORDER BY embedding <=> '{vector_literal(query)}'::vector "
                "LIMIT 3;"
            )
            assert crossed["code"] == 0
            assert [str(row["id"]) for row in crossed["rows"]] == [], question["id"]

    def test_returns_the_sql_it_promises_with_placeholders(self) -> None:
        sql = solution.pgvector_query()
        assert "$1::vector" in sql
        assert "$2::text[]" in sql
        assert "$3::text" in sql
        assert "$4" in sql
        assert "tenant_id = $3::text AND access_groups && $2::text[]" in sql
        assert "ORDER BY embedding <=> $1::vector" in sql
        assert "1 - (embedding <=> $1::vector) AS score" in sql

    def test_refuses_a_tenantless_query_instead_of_matching_every_tenant(self) -> None:
        with pytest.raises(ValueError, match="tenantId"):
            solution.PGVectorStore(
                {
                    "run": _noop_run,
                    "embed": _two_dim,
                    "groups": ["engineering"],
                    "tenantId": "",
                }
            )

    def test_creates_the_extension_the_table_and_an_hnsw_index(self) -> None:
        sql = solution.pgvector_schema()
        assert "CREATE EXTENSION IF NOT EXISTS vector;" in sql
        assert "kestrel_ch13_documents" in sql
        assert f"embedding vector({DIMENSIONS}) NOT NULL" in sql
        assert "access_groups text[] NOT NULL" in sql
        assert "tenant_id text NOT NULL" in sql
        assert "USING hnsw (embedding vector_cosine_ops)" in sql


class TestTheLangChainVectorStore:
    def test_runs_the_sql_and_returns_the_documents_with_their_scores(self) -> None:
        calls: list[dict[str, Any]] = []

        async def run(sql: str, params: list[Any]) -> list[dict[str, Any]]:
            calls.append({"sql": sql, "params": params})
            return [
                {"id": "KES-DOC-001", "title": "T", "body": "B", "score": 0.91},
                {"id": "KES-DOC-002", "title": "T2", "body": "B2", "score": 0.42},
            ]

        def _embed(text: str) -> list[float]:
            return cast(list[float], [1, 0]) if text == "hello" else cast(list[float], [0, 1])

        store = solution.PGVectorStore(
            {
                "run": run,
                "embed": _embed,
                "groups": ["engineering"],
                "tenantId": "kestrel-platform",
            }
        )

        results = store.similarity_search_with_score("hello", 2)
        assert [document.id for document, _ in results] == [
            "KES-DOC-001",
            "KES-DOC-002",
        ]
        assert [score for _, score in results] == [0.91, 0.42]

        assert len(calls) == 1
        assert "$1::vector" in calls[0]["sql"]
        assert "tenant_id = $3::text" in calls[0]["sql"]
        assert calls[0]["params"] == [
            "[1,0]",
            ["engineering"],
            "kestrel-platform",
            2,
        ]

    def test_never_returns_another_tenants_row_even_with_the_same_groups(self) -> None:
        rows = [
            {"id": "KES-DOC-001", "tenant_id": "kestrel-platform", "groups": ["engineering"]},
            {"id": "KES-DOC-026", "tenant_id": "kestrel-commerce", "groups": ["engineering"]},
        ]

        async def run(sql: str, params: list[Any]) -> list[dict[str, Any]]:
            tenant = params[2]
            groups = params[1]
            tenant_scoped = "tenant_id = $3::text" in sql
            return [
                {"id": row["id"], "title": "T", "body": "B", "score": 0.5}
                for row in rows
                if (not tenant_scoped or row["tenant_id"] == tenant)
                and any(group in groups for group in row["groups"])
            ]

        store = solution.PGVectorStore(
            {
                "run": run,
                "embed": _two_dim,
                "groups": ["engineering"],
                "tenantId": "kestrel-platform",
            }
        )
        results = store.similarity_search("hello", k=10)
        assert [document.id for document in results] == ["KES-DOC-001"]

    def test_returns_the_documents_alone_from_similarity_search(self) -> None:
        async def run(sql: str, params: list[Any]) -> list[dict[str, Any]]:
            return [{"id": "KES-DOC-001", "title": "T", "body": "B", "score": 0.5}]

        def _embed(text: str) -> list[float]:
            return [1.0, 0.0]

        store = solution.PGVectorStore(
            {"run": run, "embed": _embed, "tenantId": "kestrel-platform"}
        )
        results = store.similarity_search("hello", 1)
        assert len(results) == 1
        assert results[0].id == "KES-DOC-001"


class TestTheHnswIndexAgreesWithTheExactSearch:
    def test_returns_the_same_neighbours_on_the_shipped_corpus(self) -> None:
        index = build_corpus_index()
        # The graph still draws all 40 documents for the chapter's walk, but
        # the search skips the one the dataset marks non-retrievable. Compare
        # the two searches over the same 39 retrievable documents.
        flags = index.get("retrievable", [True] * len(index["ids"]))
        ids = [entry_id for entry_id, flag in zip(index["ids"], flags) if flag]
        vectors = [vector for vector, flag in zip(index["vectors"], flags) if flag]
        graph = build_hnsw(vectors, ids)
        for question in load_corpus()["questions"]:
            assert [
                hit["id"] for hit in hnsw_search(graph, question["vector"], 5)
            ] == [
                hit["id"]
                for hit in search_index(index, question["vector"], 5)
            ], question["id"]

    def test_walks_the_layers_from_the_top_down(self) -> None:
        index = build_corpus_index()
        graph = build_hnsw(index["vectors"], index["ids"])
        trace = search_hnsw(graph, index["vectors"][0], 5)
        layers = [step["layer"] for step in trace["steps"]]
        assert len(layers) > 1
        # The steps come from the top layer down.
        for position in range(1, len(layers)):
            assert layers[position] < layers[position - 1]
        # Every step names the layer it happened on and the documents it
        # looked at, and the visited set never repeats a document.
        for step in trace["steps"]:
            assert len(step["visited"]) > 0
            assert len(set(step["visited"])) == len(step["visited"])
            for entry_id in step["visited"]:
                assert entry_id in index["ids"]
