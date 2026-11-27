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
    results = ex.vector_search("webhook retry", CORPUS)
    assert len(results) == 3
    assert results[0]["id"] == "KES-DOC-002"


def test_exact_identifier_prefers_grep() -> None:
    report = ex.run_comparison("KES-DOC-002", CORPUS, "KES-DOC-002")
    assert report["exactIdentifierFound"] is True
    assert report["grepRecall"] == 1.0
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
