"""The shared retrieval layer's own tests.

These cover the embedding lookup, the cosine similarity, the chunker, the
index, the top-k retrieval, the reranker and -- the one that matters most --
the permission filter, which is checked against all **400** of the Kestrel ACL
cases.

``code/ts/shared/retrieval/`` holds the TypeScript twin of this suite, and the
two assert the same numbers, so a reader who moves between the TypeScript and
the Python side of the book sees one ranking, not two.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from shared.metrics import meanReciprocalRank, ndcg, recallAtK
from shared.retrieval import (
    RetrievalUser,
    ScoredId,
    accessPredicate,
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

REPO = Path(__file__).resolve().parents[3]
KESTREL = REPO / "code" / "shared" / "kestrel" / "full"
PARITY = REPO / "code" / "ts" / "shared" / "parity.json"


def read_jsonl(name: str) -> list[dict[str, Any]]:
    """Read a Kestrel JSONL file, skipping its leading ``#`` comment line."""
    rows: list[dict[str, Any]] = []
    for line in (KESTREL / name).read_text(encoding="utf-8").split("\n"):
        trimmed = line.strip()
        # The file's first line is a ``#`` comment naming the synthetic fiction.
        if not trimmed or trimmed.startswith("#"):
            continue
        rows.append(json.loads(trimmed))
    return rows


ACL_CASES = read_jsonl("acl_cases.jsonl")
USERS = {row["id"]: row for row in read_jsonl("users.jsonl")}
DOCUMENTS = {row["id"]: row for row in read_jsonl("documents.jsonl")}


def parity() -> dict[str, Any]:
    return json.loads(PARITY.read_text(encoding="utf-8"))


def test_reads_the_400_acl_cases_and_the_users_and_documents_they_name() -> None:
    assert len(ACL_CASES) == 400
    assert len(USERS) == 10
    assert len(DOCUMENTS) == 40
    # The file's first line is a ``#`` comment; it must be skipped, not parsed.
    assert ACL_CASES[0]["id"] == "KES-ACL-0001"


class TestEmbeddingLookup:
    def test_returns_the_stored_vector_for_a_text_the_corpus_holds(self) -> None:
        corpus = loadCorpus()
        question = corpus["questions"][0]
        vector = embed(question["text"])
        assert vector == question["vector"]
        # The vector is a unit vector: its length is 1.
        norm = sum(value * value for value in vector) ** 0.5
        assert norm == pytest.approx(1, abs=1e-12)

    def test_returns_the_stored_vector_for_a_document_text_too(self) -> None:
        corpus = loadCorpus()
        document = corpus["documents"][0]
        assert embed(document["text"]) == document["vector"]

    def test_returns_the_texts_own_hashed_vector_for_an_unknown_text(self) -> None:
        # A text nobody wrote. The rule: the text's own hashed vector, the
        # same function that made every stored vector -- never a neighbour's.
        unknown = "how do I rotate the signing key for a webhook"
        vector = embed(unknown)
        assert vector == hashVector(unknown)
        # Surrounding whitespace is trimmed first, as for a corpus text.
        assert embed(f"  {unknown}\n") == vector
        # And it is deterministic: the same call gives the same vector.
        assert embed(unknown) == vector

    def test_every_stored_vector_is_the_hashed_vector_of_its_own_text(self) -> None:
        # This is why the fallback is honest: a corpus text and an unknown
        # text are embedded by the same function.
        corpus = loadCorpus()
        entries = [*corpus["documents"], *corpus["questions"]]
        assert len(entries) == 140
        for entry in entries:
            assert hashVector(entry["text"]) == entry["vector"], entry["id"]

    def test_no_document_scores_a_perfect_one_for_a_new_question(self) -> None:
        # The old rule returned the nearest stored vector, so one document
        # scored exactly 1.0 for every question the corpus did not hold.
        index = buildCorpusIndex()
        hits = retrieve(embed("How do I rotate the signing key?"), index, {"k": 40})
        assert hits[0]["id"] == "KES-DOC-019"
        assert hits[0]["score"] == pytest.approx(0.5092, abs=1e-4)
        assert all(hit["score"] < 0.99 for hit in hits)

    def test_batches_without_changing_the_order_or_the_answers(self) -> None:
        corpus = loadCorpus()
        texts = [question["text"] for question in corpus["questions"][:5]]
        batch = embedBatch(texts)
        assert len(batch) == 5
        for index, text in enumerate(texts):
            assert batch[index] == embed(text)

    def test_refuses_anything_that_is_not_a_string(self) -> None:
        with pytest.raises(TypeError):
            embed(42)  # type: ignore[arg-type]
        with pytest.raises(TypeError):
            embedBatch("nope")  # type: ignore[arg-type]


class TestCosineSimilarity:
    def test_scores_a_vector_against_itself_as_one(self) -> None:
        assert cosineSimilarity([1, 2, 3], [1, 2, 3]) == pytest.approx(1, abs=1e-12)

    def test_scores_an_opposite_as_minus_one_and_a_right_angle_as_zero(self) -> None:
        assert cosineSimilarity([1, 0], [-1, 0]) == pytest.approx(-1, abs=1e-12)
        assert cosineSimilarity([1, 0], [0, 1]) == pytest.approx(0, abs=1e-12)

    def test_scores_a_zero_vector_as_zero_rather_than_nan(self) -> None:
        assert cosineSimilarity([0, 0], [1, 1]) == 0
        assert cosineSimilarity([0, 0], [0, 0]) == 0

    def test_compares_truncated_vectors_over_their_common_prefix(self) -> None:
        # The Matryoshka exercise in Chapter 12 truncates a vector. Both
        # vectors are cut to the shorter one, so a 2-dimensional vector scores
        # against a 4-dimensional one as if it were a 2-dimensional vector all
        # along: dot = 1*1 + 2*2 = 5, |a| = |b| = sqrt(5), so 5 / 5 = 1.
        assert cosineSimilarity([1, 2, 3, 4], [1, 2]) == pytest.approx(1, abs=1e-12)
        # The truncation really does bite when the vectors disagree:
        # [1, 1] against [1, 0] is 1 / sqrt(2), not 1.
        assert cosineSimilarity([1, 1], [1, 0]) == pytest.approx(
            1 / 2**0.5, abs=1e-12
        )


class TestChunker:
    TEXT = (
        "Atlas accepts API traffic. Relay delivers webhooks.\n\n"
        "Finch builds the index. The database is the authority."
    )

    def test_cuts_a_fixed_window_with_the_requested_size_and_overlap(self) -> None:
        pieces = chunk(
            self.TEXT, {"chunkSize": 20, "overlap": 5, "documentId": "KES-DOC-001"}
        )
        assert len(pieces) > 1
        assert len(pieces[0]["text"]) == 20
        assert pieces[0]["id"] == "KES-DOC-001-0"
        assert pieces[1]["id"] == "KES-DOC-001-1"
        # The window advances by chunkSize - overlap.
        assert pieces[1]["start"] == 15

    def test_cuts_on_sentence_boundaries_when_asked_to(self) -> None:
        pieces = chunk(self.TEXT, {"strategy": "sentence", "chunkSize": 30})
        assert [piece["text"] for piece in pieces] == [
            "Atlas accepts API traffic.",
            "Relay delivers webhooks.",
            "Finch builds the index.",
            "The database is the authority.",
        ]
        assert pieces[0]["start"] == 0
        # "Atlas accepts API traffic." is 26 characters, then a space, so the
        # second sentence starts at 27.
        assert pieces[0]["end"] == 26
        assert pieces[1]["start"] == 27

    def test_packs_whole_paragraphs_into_chunks_when_asked_to(self) -> None:
        # With a chunk size of 200 both paragraphs fit into one chunk, because
        # the paragraph strategy packs whole paragraphs and never splits one
        # that fits.
        pieces = chunk(self.TEXT, {"strategy": "paragraph", "chunkSize": 200})
        assert len(pieces) == 1
        assert pieces[0]["text"].startswith("Atlas accepts")
        assert pieces[0]["text"].endswith("authority.")
        # With a chunk size of 60 the first paragraph is one chunk and the
        # second is another, because 51 + 55 = 106 is over 60.
        smaller = chunk(self.TEXT, {"strategy": "paragraph", "chunkSize": 60})
        assert len(smaller) == 2
        assert smaller[0]["text"] == (
            "Atlas accepts API traffic. Relay delivers webhooks."
        )
        assert smaller[1]["text"] == (
            "Finch builds the index. The database is the authority."
        )

    def test_counts_the_gaps_between_sentences_and_paragraphs_too(self) -> None:
        # A chunk is a slice of the text, so the space between two sentences
        # and the blank line between two paragraphs are part of its length.
        sentences = chunk(
            ("Aa b. " * 60).strip(), {"strategy": "sentence", "chunkSize": 100}
        )
        assert [len(piece["text"]) for piece in sentences] == [95, 95, 95, 71]
        # Two paragraphs of 20 characters and a blank line are 42.
        two = "a" * 20 + "\n\n" + "b" * 20
        assert len(chunk(two, {"strategy": "paragraph", "chunkSize": 41})) == 2
        assert len(chunk(two, {"strategy": "paragraph", "chunkSize": 42})) == 1

    def test_gives_no_chunks_for_an_empty_text(self) -> None:
        assert chunk("") == []

    def test_refuses_a_chunk_size_below_one_and_an_overlap_that_never_advances(
        self,
    ) -> None:
        with pytest.raises(ValueError):
            chunk(self.TEXT, {"chunkSize": 0})
        with pytest.raises(ValueError):
            chunk(self.TEXT, {"chunkSize": 10, "overlap": 10})


class TestIndexAndSearch:
    def test_returns_the_nearest_neighbours_best_first(self) -> None:
        index = buildIndex([[1, 0], [0.9, 0.1], [0, 1]], ["A", "B", "C"])
        results = searchIndex(index, [1, 0], 2)
        assert [result["id"] for result in results] == ["A", "B"]
        assert results[0]["score"] == pytest.approx(1, abs=1e-12)
        assert results[1]["score"] == pytest.approx(0.9 / (0.82**0.5), abs=1e-12)

    def test_filters_before_it_ranks_so_a_filtered_document_is_never_retrieved(
        self,
    ) -> None:
        index = buildIndex([[1, 0], [0.9, 0.1]], ["A", "B"])
        results = searchIndex(index, [1, 0], 2, lambda entry: entry["id"] != "A")
        assert [result["id"] for result in results] == ["B"]

    def test_never_scores_a_quarantined_document_in_the_shipped_corpus(self) -> None:
        index = buildCorpusIndex()
        # The graph keeps all 40 documents, so Chapter 13's walk is unchanged.
        assert len(index["ids"]) == 40
        assert [flag for flag in index.get("retrievable", []) if not flag] == [False]
        results = searchIndex(index, embed("webhooks"), 40)
        assert len(results) == 39
        assert "KES-DOC-025" not in [result["id"] for result in results]

    def test_skips_entries_tagged_non_retrievable_in_a_hand_built_index(self) -> None:
        index = buildIndex([[1, 0], [0.9, 0.1]], ["A", "QUARANTINED"], {"retrievable": [True, False]})
        assert [row["id"] for row in searchIndex(index, [1, 0], 2)] == ["A"]
        with pytest.raises(ValueError):
            buildIndex([[1]], ["A"], {"retrievable": [True, False]})

    def test_refuses_an_index_whose_ids_and_vectors_disagree(self) -> None:
        with pytest.raises(ValueError):
            buildIndex([[1, 0]], ["A", "B"])

    def test_returns_nothing_for_an_empty_index(self) -> None:
        assert searchIndex(buildIndex([], []), [1, 0], 3) == []

    def test_retrieves_over_the_shipped_corpus(self) -> None:
        index = buildCorpusIndex()
        corpus = loadCorpus()
        question = next(
            entry for entry in corpus["questions"] if entry["id"] == "KES-QUESTION-001"
        )
        results = retrieve(embed(question["text"]), index, {"k": 5})
        assert len(results) == 5
        # The scores come back in descending order.
        for position in range(1, len(results)):
            assert results[position]["score"] <= results[position - 1]["score"]
        # And the relevant document is in there.
        assert "KES-DOC-001" in [result["id"] for result in results]

    def test_carries_the_access_information_onto_the_results(self) -> None:
        index = buildCorpusIndex()
        results = retrieve(embed("webhooks"), index, {"k": 3})
        for result in results:
            assert "tenantId" in result
            assert "accessGroups" in result


class TestAccessFilter:
    def test_honours_every_one_of_the_400_acl_cases(self) -> None:
        failures: list[str] = []
        for acl_case in ACL_CASES:
            user = USERS[acl_case["user_id"]]
            document = DOCUMENTS[acl_case["doc_id"]]
            candidates: list[ScoredId] = [
                {
                    "id": document["id"],
                    "score": 1.0,
                    "tenantId": document["tenant_id"],
                    "accessGroups": document["access_groups"],
                }
            ]
            kept = applyAccessFilter(
                candidates, user["access_groups"], {"tenantId": user["tenant_id"]}
            )
            allowed = len(kept) == 1
            if allowed != acl_case["expected_allow"]:
                failures.append(
                    f"{acl_case['id']} ({acl_case['reason']}): expected "
                    f"{acl_case['expected_allow']}, got {allowed}"
                )
        assert failures == []

    def test_fails_closed_when_the_callers_tenant_is_missing(self) -> None:
        candidates: list[ScoredId] = [
            {
                "id": "A",
                "score": 1.0,
                "tenantId": "kestrel-platform",
                "accessGroups": ["engineering"],
            }
        ]
        # The group matches, but there is no tenant to check the boundary with.
        assert applyAccessFilter(candidates, ["engineering"]) == []
        assert applyAccessFilter(candidates, ["engineering"], {"tenantId": ""}) == []
        assert (
            applyAccessFilter(
                candidates, ["engineering"], {"tenantId": "kestrel-platform"}
            )
            == candidates
        )

    def test_builds_the_same_read_rule_as_an_index_entry_predicate(self) -> None:
        user: RetrievalUser = {
            "tenantId": "kestrel-platform",
            "accessGroups": ["engineering"],
        }
        can_read = accessPredicate(user)
        assert can_read({"id": "a", "vector": [], "tenantId": "kestrel-platform", "accessGroups": ["engineering"]})
        assert not can_read({"id": "a", "vector": [], "tenantId": "kestrel-commerce", "accessGroups": ["engineering"]})
        assert not can_read({"id": "a", "vector": [], "tenantId": "kestrel-platform", "accessGroups": []})
        assert not can_read({"id": "a", "vector": [], "accessGroups": ["engineering"]})
        rows = retrieve(embed("webhooks"), buildCorpusIndex(), {"k": 40, "filter": can_read})
        assert all(row.get("tenantId") == user["tenantId"] for row in rows)
        assert not accessPredicate({"tenantId": "", "accessGroups": []})({"id": "a", "vector": []})

    def test_denies_a_document_in_another_tenant_even_with_a_shared_group(
        self,
    ) -> None:
        candidates: list[ScoredId] = [
            {
                "id": "KES-DOC-034",
                "score": 1.0,
                "tenantId": "kestrel-commerce",
                "accessGroups": ["security"],
            }
        ]
        # The caller is in the platform tenant and has the security group.
        assert (
            applyAccessFilter(
                candidates, ["security"], {"tenantId": "kestrel-platform"}
            )
            == []
        )

    def test_denies_a_document_with_no_groups_and_a_caller_with_no_groups(self) -> None:
        candidates: list[ScoredId] = [
            {"id": "A", "score": 1.0, "tenantId": "t", "accessGroups": []},
            {"id": "B", "score": 1.0, "tenantId": "t", "accessGroups": ["engineering"]},
        ]
        # A document with no access groups is denied to everyone.
        assert applyAccessFilter(
            candidates, ["engineering"], {"tenantId": "t"}
        ) == [candidates[1]]
        # A caller with no groups is denied everything.
        assert applyAccessFilter(candidates, [], {"tenantId": "t"}) == []

    def test_denies_a_candidate_whose_permissions_are_unknown(self) -> None:
        # No tenant and no groups on the candidate: there is nothing to check,
        # so the safe answer is to deny it.
        assert (
            applyAccessFilter(
                [{"id": "A", "score": 1.0}],
                ["engineering"],
                {"tenantId": "kestrel-platform"},
            )
            == []
        )

    def test_keeps_the_candidates_it_allows_in_their_original_order(self) -> None:
        candidates: list[ScoredId] = [
            {"id": "A", "score": 0.9, "tenantId": "t", "accessGroups": ["engineering"]},
            {"id": "B", "score": 0.8, "tenantId": "t", "accessGroups": ["finance"]},
            {"id": "C", "score": 0.7, "tenantId": "t", "accessGroups": ["engineering"]},
        ]
        kept = applyAccessFilter(candidates, ["engineering"], {"tenantId": "t"})
        assert [candidate["id"] for candidate in kept] == ["A", "C"]


class TestReranker:
    def test_re_orders_by_the_recorded_rerank_score(self) -> None:
        candidates: list[ScoredId] = [
            {"id": "A", "score": 0.9},
            {"id": "B", "score": 0.8},
            {"id": "C", "score": 0.7},
        ]
        reranked = rerank(
            "query", candidates, {"scores": {"A": 0.1, "B": 0.9, "C": 0.5}}
        )
        assert [candidate["id"] for candidate in reranked] == ["B", "C", "A"]
        assert reranked[0]["rerankScore"] == 0.9
        # And it says where each one came from.
        assert reranked[0]["originalRank"] == 1
        assert reranked[2]["originalRank"] == 0

    def test_keeps_a_candidate_with_no_recorded_score_after_the_ones_that_have_one(
        self,
    ) -> None:
        candidates: list[ScoredId] = [
            {"id": "A", "score": 0.9},
            {"id": "B", "score": 0.8},
        ]
        reranked = rerank("query", candidates, {"scores": {"B": 0.1}})
        assert [candidate["id"] for candidate in reranked] == ["B", "A"]
        assert reranked[1]["rerankScore"] == 0

    def test_keeps_the_original_order_when_there_are_no_scores_at_all(self) -> None:
        candidates: list[ScoredId] = [
            {"id": "A", "score": 0.9},
            {"id": "B", "score": 0.8},
        ]
        reranked = rerank("query", candidates)
        assert [candidate["id"] for candidate in reranked] == ["A", "B"]

    def test_keeps_only_the_first_k_and_drops_the_ones_below_the_minimum_score(
        self,
    ) -> None:
        candidates: list[ScoredId] = [
            {"id": "A", "score": 0.9},
            {"id": "B", "score": 0.8},
            {"id": "C", "score": 0.7},
        ]
        reranked = rerank(
            "query",
            candidates,
            {"scores": {"A": 0.5, "B": 0.9, "C": 0.2}, "k": 2, "minScore": 0.4},
        )
        assert [candidate["id"] for candidate in reranked] == ["B", "A"]


class TestHashing:
    def test_splits_a_text_into_lowercased_word_tokens(self) -> None:
        assert tokenize("Atlas accepts API traffic.") == [
            "atlas",
            "accepts",
            "api",
            "traffic",
        ]

    def test_gives_the_zero_vector_for_a_text_with_no_tokens(self) -> None:
        assert all(value == 0 for value in hashVector(""))
        assert all(value == 0 for value in hashVector("!!! ..."))

    def test_gives_the_same_vector_for_the_same_text_every_time(self) -> None:
        assert hashVector("Atlas accepts API traffic.") == hashVector(
            "Atlas accepts API traffic."
        )


class TestParityFixture:
    def test_embeds_the_parity_text_to_the_same_vector_exactly(self) -> None:
        expected = parity()["embedding"]
        vector = embed(expected["text"])
        assert vector == expected["vector"]
        assert len(vector) == expected["dimensions"]
        # And it is the vector the shipped corpus holds for that text.
        corpus = loadCorpus()
        question = next(
            entry for entry in corpus["questions"] if entry["id"] == expected["corpusId"]
        )
        assert question["vector"] == expected["vector"]

    def test_ranks_the_parity_query_the_way_the_fixture_says(self) -> None:
        expected = parity()["retrieval"]["query"]
        index = buildCorpusIndex()
        results = retrieve(embed(expected["text"]), index, {"k": expected["k"]})
        assert [result["id"] for result in results] == [
            entry["id"] for entry in expected["ranked"]
        ]
        for position, result in enumerate(results):
            assert result["score"] == pytest.approx(
                expected["ranked"][position]["score"], abs=1e-12
            )

    def test_scores_the_parity_queries_the_way_the_fixture_says(self) -> None:
        expected = parity()["retrieval"]
        assert recallAtK(expected["queries"], 3) == expected["recallAtK"]
        assert meanReciprocalRank(expected["queries"]) == expected["meanReciprocalRank"]
        assert ndcg(expected["queries"]) == expected["ndcg"]


class TestAnomalyScore:
    def test_a_vector_identical_to_the_centroid_is_never_an_anomaly(self) -> None:
        result = anomalyScore([1, 0, 0], [1, 0, 0], 0.1)
        assert result["distance"] == pytest.approx(0, abs=1e-12)
        assert result["isAnomaly"] is False

    def test_a_vector_at_a_right_angle_to_the_centroid_is_flagged(self) -> None:
        result = anomalyScore([0, 1, 0], [1, 0, 0], 0.5)
        assert result["distance"] == pytest.approx(1, abs=1e-12)
        assert result["isAnomaly"] is True

    def test_a_distance_exactly_at_the_threshold_is_not_an_anomaly(self) -> None:
        result = anomalyScore([0, 1], [1, 0], 1.0)
        assert result["distance"] == pytest.approx(1, abs=1e-12)
        assert result["isAnomaly"] is False

    def test_rejects_a_non_numeric_threshold(self) -> None:
        with pytest.raises(TypeError):
            anomalyScore([1, 0], [1, 0], "0.5")  # type: ignore[arg-type]


class TestCentroid:
    def test_the_centroid_of_one_vector_is_itself(self) -> None:
        assert centroid([[1, 2, 3]]) == [1, 2, 3]

    def test_the_centroid_is_the_dimension_by_dimension_mean(self) -> None:
        assert centroid([[0, 0], [2, 4], [4, 8]]) == pytest.approx([2, 4])

    def test_an_empty_list_of_vectors_raises(self) -> None:
        with pytest.raises(TypeError):
            centroid([])
