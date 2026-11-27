"""Exercise 14.2's tests. The TypeScript twin is in ``code/ts/exercises/14.2/tests/``.

The numbers below come from running the solution's algorithm by hand over
the shipped fixture: for each model, rank the 40 documents by cosine
similarity to each of the twelve test questions, keep the top 5, and score
with the shared recall@5, MRR and nDCG.
"""

from __future__ import annotations

import pytest

from bookrun.target import load

index = load("index")
compare_models = index.compare_models
winners = index.winners


def test_returns_one_row_per_model_in_fixture_order() -> None:
    rows = compare_models()
    assert [row["id"] for row in rows] == [
        "kestrel-mini",
        "kestrel-base",
        "kestrel-large",
    ]
    for row in rows:
        assert set(row) == {
            "id",
            "label",
            "dims",
            "pricePerMillionTokens",
            "latencyMs",
            "metrics",
        }


def test_the_three_models_score_the_hand_computed_numbers() -> None:
    rows = {row["id"]: row for row in compare_models()}

    mini = rows["kestrel-mini"]["metrics"]
    assert mini["recallAtK"] == pytest.approx(0.5, abs=1e-9)
    assert mini["meanReciprocalRank"] == pytest.approx(0.3680555555555555, abs=1e-9)
    assert mini["ndcg"] == pytest.approx(0.3692230465061161, abs=1e-9)

    base = rows["kestrel-base"]["metrics"]
    assert base["recallAtK"] == pytest.approx(0.3333333333333333, abs=1e-9)
    assert base["meanReciprocalRank"] == pytest.approx(0.2527777777777778, abs=1e-9)
    assert base["ndcg"] == pytest.approx(0.256689934237651, abs=1e-9)

    large = rows["kestrel-large"]["metrics"]
    assert large["recallAtK"] == pytest.approx(0.5, abs=1e-9)
    assert large["meanReciprocalRank"] == pytest.approx(0.4236111111111111, abs=1e-9)
    assert large["ndcg"] == pytest.approx(0.41511059173275316, abs=1e-9)


def test_winners_break_ties_in_favour_of_the_earlier_model() -> None:
    rows = compare_models()
    result = winners(rows)
    # kestrel-mini and kestrel-large tie on recall@5 at 0.5; kestrel-mini
    # comes first, so it wins the tie.
    assert result["recallAtK"] == "kestrel-mini"
    # kestrel-large's nDCG (0.4151) is the highest, outright.
    assert result["ndcg"] == "kestrel-large"
    # kestrel-mini is cheapest and fastest by construction.
    assert result["cost"] == "kestrel-mini"
    assert result["latency"] == "kestrel-mini"


def test_a_smaller_k_changes_the_ranking_width() -> None:
    wide = compare_models(5)
    narrow = compare_models(1)
    assert len(wide) == len(narrow) == 3
    # At k=1 the metrics are at least as strict as at k=5.
    for wide_row, narrow_row in zip(wide, narrow):
        assert narrow_row["metrics"]["recallAtK"] <= wide_row["metrics"]["recallAtK"]
