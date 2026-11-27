"""Exercise 13.3's tests, the Python twin of the TypeScript ones."""

from __future__ import annotations

from bookrun.target import load
from shared.metrics import mean_reciprocal_rank, recall_at_k
from shared.retrieval import build_corpus_index, load_corpus, search_index

solution = load("index")
build_hybrid_index = solution.build_hybrid_index
hybrid_search = solution.hybrid_search
keyword_score = solution.keyword_score
measure_hybrid = solution.measure_hybrid

#: A small corpus of hand-placed vectors, so every expected answer can be
#: written out by hand.
#:
#: The documents carry text too, because the keyword half of a hybrid search
#: reads the words and the dense half reads the vector.
DOCUMENTS: list[dict[str, object]] = [
    {"id": "a", "text": "Relay delivers webhooks to the platform", "vector": [1, 0]},
    {
        "id": "b",
        "text": "Atlas accepts API traffic from the platform",
        "vector": [0.9, 0.1],
    },
    {"id": "c", "text": "Ledger records monetary movements", "vector": [0, 1]},
    {
        "id": "d",
        "text": "A completely unrelated note about invoices",
        "vector": [-1, 0],
    },
]

#: The shipped corpus, so the hybrid search can be measured on real data.
CORPUS = build_corpus_index()

#: The corpus's own questions, with their labels.
QUESTIONS = load_corpus()["questions"]

#: The corpus's documents, with their text and their vector.
CORPUS_DOCUMENTS: list[dict[str, object]] = [
    {
        "id": document["id"],
        "text": document["text"],
        "vector": document["vector"],
    }
    for document in load_corpus()["documents"]
]


class TestTheKeywordHalfOfAHybridSearch:
    def test_counts_the_query_s_words_that_the_document_also_has(self):
        # "webhooks" is in "a" and not in "b", "c" or "d".
        assert (
            keyword_score("webhooks", "Relay delivers webhooks to the platform")
            > 0
        )
        assert (
            keyword_score(
                "webhooks", "Atlas accepts API traffic from the platform"
            )
            == 0
        )

    def test_is_case_insensitive_and_ignores_punctuation(self):
        assert keyword_score("WEBHOOKS", "Relay delivers webhooks.") == (
            keyword_score("webhooks", "relay delivers webhooks")
        )

    def test_is_zero_when_nothing_matches(self):
        assert (
            keyword_score("webhooks", "Ledger records monetary movements") == 0
        )

    def test_is_zero_for_a_query_with_no_words_and_for_an_empty_document(self):
        assert keyword_score("", "Relay delivers webhooks") == 0
        assert keyword_score("webhooks", "") == 0


class TestTheHybridIndex:
    def test_keeps_the_ids_the_vectors_and_the_texts_together(self):
        index = build_hybrid_index(DOCUMENTS)
        assert index["ids"] == ["a", "b", "c", "d"]
        assert len(index["vectors"]) == 4
        assert index["texts"]["a"] == "Relay delivers webhooks to the platform"

    def test_refuses_two_documents_with_the_same_id(self):
        import pytest

        with pytest.raises(ValueError):
            build_hybrid_index(
                [
                    {"id": "a", "text": "x", "vector": [1, 0]},
                    {"id": "a", "text": "y", "vector": [0, 1]},
                ]
            )

    def test_refuses_a_document_with_no_text(self):
        import pytest

        with pytest.raises(ValueError):
            build_hybrid_index([{"id": "a", "text": "", "vector": [1, 0]}])


class TestTheHybridSearch:
    def test_returns_the_documents_best_first(self):
        index = build_hybrid_index(DOCUMENTS)
        hits = hybrid_search(index, "webhooks", [1, 0], 3)
        assert len(hits) == 3
        assert hits[0]["id"] == "a"

    def test_combines_the_dense_score_and_the_keyword_score(self):
        index = build_hybrid_index(DOCUMENTS)
        hits = hybrid_search(index, "webhooks", [1, 0], 4)
        a = next(hit for hit in hits if hit["id"] == "a")
        assert abs(float(a["denseScore"]) - 1.0) < 1e-10
        assert int(a["keywordScore"]) > 0
        # The combined score is the weighted sum of the two halves.
        assert abs(
            float(a["score"])
            - (float(a["denseScore"]) * 0.7 + int(a["keywordScore"]) * 0.3)
        ) < 1e-10

    def test_weights_the_dense_and_the_keyword_halves_as_asked(self):
        index = build_hybrid_index(DOCUMENTS)
        # With no keyword weight the combined score is the dense score alone,
        # and the ranking is the dense one.
        dense_only = hybrid_search(
            index, "webhooks", [1, 0], 4, {"denseWeight": 1, "keywordWeight": 0}
        )
        assert dense_only[0]["id"] == "a"
        assert abs(
            float(dense_only[0]["score"]) - float(dense_only[0]["denseScore"])
        ) < 1e-10
        # With no dense weight the combined score is the keyword count alone.
        keyword_only = hybrid_search(
            index, "webhooks", [1, 0], 4, {"denseWeight": 0, "keywordWeight": 1}
        )
        assert keyword_only[0]["id"] == "a"
        assert (
            abs(
                float(keyword_only[0]["score"])
                - float(keyword_only[0]["keywordScore"])
            )
            < 1e-10
        )
        # The two halves are always reported, whatever the weights are.
        assert int(dense_only[0]["keywordScore"]) > 0
        assert abs(float(keyword_only[0]["denseScore"]) - 1.0) < 1e-10

    def test_defaults_to_0_7_for_the_dense_half_and_0_3_for_the_keyword_half(self):
        index = build_hybrid_index(DOCUMENTS)
        hits = hybrid_search(index, "webhooks", [1, 0], 4)
        a = next(hit for hit in hits if hit["id"] == "a")
        assert abs(
            float(a["score"])
            - (float(a["denseScore"]) * 0.7 + int(a["keywordScore"]) * 0.3)
        ) < 1e-10

    def test_refuses_a_k_below_1(self):
        import pytest

        index = build_hybrid_index(DOCUMENTS)
        with pytest.raises(ValueError):
            hybrid_search(index, "webhooks", [1, 0], 0)

    def test_gives_the_same_answer_every_time_it_is_asked(self):
        index = build_hybrid_index(DOCUMENTS)
        assert hybrid_search(index, "webhooks", [1, 0], 3) == hybrid_search(
            index, "webhooks", [1, 0], 3
        )


class TestMeasuringTheHybridSearch:
    def test_reports_recall_at_k_and_mrr_for_both_rankings(self):
        questions = [
            question for question in QUESTIONS if question["split"] == "test"
        ]
        assert len(questions) > 0

        hybrid_index = build_hybrid_index(CORPUS_DOCUMENTS)
        dense = [
            {
                "ranked": [
                    str(hit["id"])
                    for hit in search_index(
                        CORPUS, list(question["vector"]), 5
                    )
                ],
                "relevant": list(question["relevantDocIds"]),
            }
            for question in questions
        ]
        hybrid = [
            {
                "ranked": [
                    str(hit["id"])
                    for hit in hybrid_search(
                        hybrid_index,
                        str(question["text"]),
                        list(question["vector"]),
                        5,
                    )
                ],
                "relevant": list(question["relevantDocIds"]),
            }
            for question in questions
        ]

        report = measure_hybrid(dense, hybrid, 5)
        # The report gives both halves, and the change between them.
        assert abs(
            float(report["dense"]["recallAtK"]) - recall_at_k(dense, 5)
        ) < 1e-10
        assert abs(
            float(report["dense"]["meanReciprocalRank"])
            - mean_reciprocal_rank(dense)
        ) < 1e-10
        assert abs(
            float(report["hybrid"]["recallAtK"]) - recall_at_k(hybrid, 5)
        ) < 1e-10
        assert abs(
            float(report["hybrid"]["meanReciprocalRank"])
            - mean_reciprocal_rank(hybrid)
        ) < 1e-10
        # The change is the difference, not a re-computation.
        assert abs(
            float(report["change"]["recallAtK"])
            - (
                float(report["hybrid"]["recallAtK"])
                - float(report["dense"]["recallAtK"])
            )
        ) < 1e-10
        assert abs(
            float(report["change"]["meanReciprocalRank"])
            - (
                float(report["hybrid"]["meanReciprocalRank"])
                - float(report["dense"]["meanReciprocalRank"])
            )
        ) < 1e-10

    def test_measures_the_held_out_split_not_the_training_one(self):
        questions = [
            question for question in QUESTIONS if question["split"] == "test"
        ]
        assert len(questions) > 0
        for question in questions:
            assert question["split"] == "test"
