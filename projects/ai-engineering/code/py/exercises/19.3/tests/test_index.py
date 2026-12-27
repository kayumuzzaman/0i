# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportMissingImports=false, reportAttributeAccessIssue=false

"""Exercise 19.3 tests: both strategies really execute in a graph."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")

CORPUS = [
    {
        "id": "KES-DOC-001",
        "text": "Workspace access permissions and tenant isolation guidelines.",
    },
    {
        "id": "KES-DOC-002",
        "text": "Relay webhook retry failure and task deduplication.",
    },
    {
        "id": "KES-DOC-003",
        "text": "Billing tier calculation for enterprise platform usage.",
    },
]


def test_grep_scan_finds_document() -> None:
    results = ex.index_free_grep_search("tenant isolation", CORPUS)
    assert results
    assert results[0]["id"] == "KES-DOC-001"


def test_vector_search_embeds_and_ranks() -> None:
    results = ex.vector_search("webhook retry", CORPUS, 3)
    assert len(results) == 3
    assert results[0]["id"] == "KES-DOC-002"
    # k is 1 unless the caller asks for more.
    assert ex.vector_search("webhook retry", CORPUS) == [results[0]]


def test_reports_a_miss_when_the_target_is_not_in_the_top_k_of_the_vector_search() -> None:
    doc_id = "KES-DOC-002"
    # The id is in no document's text, so the identifier's vector scores 0
    # against every document and the top 1 is not the target.
    top = ex.vector_search(doc_id, CORPUS)[0]
    assert top["id"] != doc_id
    assert top["score"] == 0.0
    report = ex.compare_search_strategies(doc_id, CORPUS, doc_id)
    assert report["vectorRecall"] == 0.0
    assert report["grepRecall"] == 1.0
    assert report["recommendedApproach"] == "grep"
    # With k as large as the corpus, no search can miss.
    wide = ex.compare_search_strategies(doc_id, CORPUS, doc_id, len(CORPUS))
    assert wide["vectorRecall"] == 1.0


def test_exact_identifier_prefers_grep() -> None:
    report = ex.run_comparison("KES-DOC-002", CORPUS, "KES-DOC-002")
    assert report["exactIdentifierFound"] is True
    assert report["grepRecall"] == 1.0
    assert report["vectorRecall"] == 0.0
    assert report["recommendedApproach"] == "grep"


def test_mutation_measured_report_reflects_both_strategies() -> None:
    report = ex.run_comparison("webhook retry failure", CORPUS, "KES-DOC-002")
    assert report["vectorRecall"] == 1.0
    assert report["grepRecall"] == 1.0
    assert report["recommendedApproach"] == "hybrid"


def test_graph_visits_nodes_in_order() -> None:
    out = ex.build_search_graph().invoke(
        {"query": "billing tier", "documents": CORPUS, "targetId": "KES-DOC-003", "trace": []}
    )
    assert out["trace"] == ["grep", "vector", "compare"]
    assert out["report"] is not None
