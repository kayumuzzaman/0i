from __future__ import annotations

import pytest

from bookrun.target import load

index = load("index")


def test_rank_for_query_finds_the_relevant_document() -> None:
    results = index.rank_for_query("Which platform service delivers webhooks?")
    assert len(results) == 5
    assert results[0]["id"] == "KES-DOC-001"


def test_rank_for_query_moves_with_the_query() -> None:
    first = index.rank_for_query("Which platform service delivers webhooks?")
    second = index.rank_for_query("How do I reset a password in the customer portal?")
    assert first[0]["id"] != second[0]["id"]


def test_storage_cost_at_float32() -> None:
    assert index.storage_cost(40, 384) == 40 * 384 * 4
    assert index.storage_cost(0, 384) == 0
    assert index.storage_cost(40, 0) == 0


def test_storage_cost_quantised_is_a_quarter() -> None:
    full = index.storage_cost(40, 384, False)
    quantised = index.storage_cost(40, 384, True)
    assert quantised == full // 4
    assert quantised == 40 * 384 * 1


def test_storage_cost_rejects_negative_inputs() -> None:
    with pytest.raises(ValueError):
        index.storage_cost(-1, 384)
    with pytest.raises(ValueError):
        index.storage_cost(40, -1)
