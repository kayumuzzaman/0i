"""Exercise 14.1's tests. The TypeScript twin is in ``code/ts/exercises/14.1/tests/``.

The numbers below were produced by the shared retrieval layer and the shared
measurement layer over the twelve held-out test questions: they are the same
numbers Lab 14 reports for the document-level metric, and the evidence
coverage is the hand-checked count of questions whose first chunk carries the
evidence quote.
"""

from __future__ import annotations

import pytest

from bookrun.target import load

target = load("index")

chunk_size_report = target.chunk_size_report
compare_chunk_sizes = target.compare_chunk_sizes


def test_measures_the_twelve_held_out_test_questions() -> None:
    report = chunk_size_report(400, 80, 3)
    assert report["questionCount"] == 12
    assert len(report["rows"]) == 12
    assert report["chunkSize"] == 400
    assert report["overlap"] == 80
    assert report["k"] == 3


def test_the_document_level_metric_does_not_move_with_the_chunk_size() -> None:
    reports = compare_chunk_sizes([400, 200, 120, 100], 80, 3)
    first = reports[0]["documentRecall"]
    assert first["recallAtK"] == pytest.approx(0.4166666666666667, abs=1e-9)
    assert first["meanReciprocalRank"] == pytest.approx(
        0.40277777777777785, abs=1e-9
    )
    assert first["ndcg"] == pytest.approx(0.37922087855997044, abs=1e-9)
    for report in reports:
        assert report["documentRecall"]["recallAtK"] == pytest.approx(
            first["recallAtK"], abs=1e-9
        )
        assert report["documentRecall"]["meanReciprocalRank"] == pytest.approx(
            first["meanReciprocalRank"], abs=1e-9
        )
        assert report["documentRecall"]["ndcg"] == pytest.approx(
            first["ndcg"], abs=1e-9
        )


def test_the_evidence_coverage_does_move_with_the_chunk_size() -> None:
    reports = compare_chunk_sizes([400, 200, 120, 100], 80, 3)
    # A 400-character chunk holds the whole document, so the evidence is
    # there whenever the right document is at the top: 3 of 12.
    assert reports[0]["evidenceCoverage"] == pytest.approx(0.25, abs=1e-9)
    assert reports[1]["evidenceCoverage"] == pytest.approx(0.25, abs=1e-9)
    # A 120-character chunk holds only the first lines of the document, and
    # one of the three answers falls outside them: 2 of 12.
    assert reports[2]["evidenceCoverage"] == pytest.approx(
        0.16666666666666666, abs=1e-9
    )
    assert reports[3]["evidenceCoverage"] == pytest.approx(
        0.16666666666666666, abs=1e-9
    )
    # Smaller chunks never help: the coverage never rises above the widest
    # chunk's.
    widest = reports[0]["evidenceCoverage"]
    for report in reports:
        assert report["evidenceCoverage"] <= widest + 1e-12


def test_the_citation_is_the_first_chunk_of_the_best_retrieved_document() -> None:
    report = chunk_size_report(400, 80, 3)
    row = report["rows"][0]
    assert row["id"] == "KES-QUESTION-039"
    assert row["ranked"] == ["KES-DOC-028", "KES-DOC-001", "KES-DOC-036"]
    assert row["relevantDocIds"] == ["KES-DOC-020"]
    assert row["documentHit"] is False
    assert row["citationChunkId"] == "KES-DOC-028-0"
    assert row["citationText"].startswith("Commerce credit approval matrix")
    assert row["evidenceInCitation"] is False


def test_a_narrower_chunk_changes_the_citation_but_not_the_ranking() -> None:
    wide = chunk_size_report(400, 80, 3)
    narrow = chunk_size_report(120, 24, 3)
    assert [row["ranked"] for row in narrow["rows"]] == [
        row["ranked"] for row in wide["rows"]
    ]
    wide_text = wide["rows"][0]["citationText"]
    narrow_text = narrow["rows"][0]["citationText"]
    assert len(narrow_text) < len(wide_text)
    assert narrow["rows"][0]["citationText"].startswith("Commerce credit")


def test_the_reports_keep_the_order_they_were_asked_for() -> None:
    reports = compare_chunk_sizes([400, 100, 200], 80, 3)
    assert [report["chunkSize"] for report in reports] == [400, 100, 200]


def test_an_overlap_at_or_above_the_chunk_size_is_refused() -> None:
    with pytest.raises(ValueError):
        chunk_size_report(100, 100, 3)
    with pytest.raises(ValueError):
        chunk_size_report(100, 200, 3)
    with pytest.raises(ValueError):
        chunk_size_report(0, 0, 3)
