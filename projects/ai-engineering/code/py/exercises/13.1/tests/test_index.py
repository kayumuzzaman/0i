"""Exercise 13.1's tests. The TypeScript twin is in
``code/ts/exercises/13.1/tests/``.
"""

from __future__ import annotations

import math
from typing import Any

import pytest

from bookrun.target import load

module = load("index")
filter_search = module.filter_search

#: A small index, so every expected answer can be written out by hand.
#:
#: "a" and "b" are the query's nearest neighbours; "c" is further away and
#: "d" is in the other direction entirely.
VECTORS = [[1, 0], [0.9, 0.1], [0, 1], [-1, 0]]
IDS = ["a", "b", "c", "d"]
TENANTS = [
    "kestrel-platform",
    "kestrel-platform",
    "kestrel-commerce",
    "kestrel-commerce",
]
GROUPS = [["engineering"], ["engineering", "support"], ["finance"], ["security"]]


def index() -> dict[str, Any]:
    return {
        "ids": IDS,
        "vectors": VECTORS,
        "tenants": TENANTS,
        "accessGroups": GROUPS,
    }


def test_returns_every_document_when_the_reader_is_in_every_group() -> None:
    report = filter_search(
        index(), [1, 0], 4, ["engineering", "support", "finance", "security"]
    )
    assert [entry["id"] for entry in report["kept"]] == ["a", "b", "c", "d"]
    assert report["dropped"] == []
    assert report["countBefore"] == 4
    assert report["countAfter"] == 4


def test_keeps_only_the_documents_the_readers_groups_allow() -> None:
    report = filter_search(index(), [1, 0], 4, ["engineering"])
    assert [entry["id"] for entry in report["kept"]] == ["a", "b"]
    assert [entry["id"] for entry in report["dropped"]] == ["c", "d"]
    assert report["countBefore"] == 4
    assert report["countAfter"] == 2


def test_drops_a_document_the_reader_cannot_read_even_when_it_is_the_nearest_one() -> None:
    # "c" is nearer than "d" but is finance-only, so a support reader loses it.
    report = filter_search(index(), [1, 0], 4, ["support"])
    assert [entry["id"] for entry in report["kept"]] == ["b"]
    assert "c" in [entry["id"] for entry in report["dropped"]]


def test_keeps_a_document_that_shares_any_one_of_its_groups_with_the_reader() -> None:
    # "b" is readable by engineering and by support, so either one is enough.
    engineering = filter_search(index(), [1, 0], 4, ["engineering"])
    support = filter_search(index(), [1, 0], 4, ["support"])
    assert [entry["id"] for entry in engineering["kept"]] == ["a", "b"]
    assert [entry["id"] for entry in support["kept"]] == ["b"]
    assert "b" in [entry["id"] for entry in support["kept"]]


def test_denies_everything_to_a_reader_with_no_groups() -> None:
    report = filter_search(index(), [1, 0], 4, [])
    assert report["kept"] == []
    assert report["countAfter"] == 0
    assert report["countBefore"] == 4


def test_denies_a_document_with_no_recorded_access_groups() -> None:
    with_unknown = {
        "ids": ["a", "b"],
        "vectors": [[1, 0], [0, 1]],
        "tenants": ["kestrel-platform", "kestrel-platform"],
        "accessGroups": [["engineering"], None],
    }
    report = filter_search(with_unknown, [1, 0], 2, ["engineering"])
    assert [entry["id"] for entry in report["kept"]] == ["a"]
    assert [entry["id"] for entry in report["dropped"]] == ["b"]


def test_reports_the_score_of_every_document_it_kept_best_first() -> None:
    report = filter_search(index(), [1, 0], 4, ["engineering"])
    assert report["kept"][0]["score"] == pytest.approx(1, abs=1e-10)
    assert report["kept"][1]["score"] == pytest.approx(0.9 / math.sqrt(0.82), abs=1e-10)


def test_reports_the_dropped_documents_with_the_reason_they_were_dropped() -> None:
    report = filter_search(index(), [1, 0], 4, ["engineering"])
    dropped = {entry["id"]: entry["reason"] for entry in report["dropped"]}
    assert dropped["c"] == "no shared access group"
    assert dropped["d"] == "no shared access group"


def test_says_a_document_in_another_tenant_was_dropped_for_its_tenant() -> None:
    report = filter_search(
        index(), [1, 0], 4, ["finance", "security"], {"tenantId": "kestrel-commerce"}
    )
    # The reader is in the Commerce tenant, so the platform documents go.
    assert [entry["id"] for entry in report["kept"]] == ["c", "d"]
    dropped = {entry["id"]: entry["reason"] for entry in report["dropped"]}
    assert dropped["a"] == "another tenant"
    assert dropped["b"] == "another tenant"


def test_refuses_a_k_below_1() -> None:
    with pytest.raises(ValueError):
        filter_search(index(), [1, 0], 0, ["engineering"])
    with pytest.raises(ValueError):
        filter_search(index(), [1, 0], -1, ["engineering"])


def test_returns_the_same_answer_every_time_it_is_asked() -> None:
    first = filter_search(index(), [1, 0], 4, ["engineering"])
    second = filter_search(index(), [1, 0], 4, ["engineering"])
    assert first["kept"] == second["kept"]
    assert first["dropped"] == second["dropped"]
