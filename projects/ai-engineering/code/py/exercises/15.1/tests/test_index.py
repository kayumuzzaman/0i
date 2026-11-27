"""Exercise 15.1's tests. The TypeScript twin is in
``code/ts/exercises/15.1/tests/``."""

from __future__ import annotations

from bookrun.target import load

module = load("index")
filterWithLog = module.filterWithLog

READER_GROUPS = ["engineering", "support"]


def test_keeps_a_document_the_reader_may_see_and_logs_it_as_allowed() -> None:
    candidates = [
        {
            "id": "KES-DOC-ALLOWED",
            "score": 0.9,
            "tenantId": "kestrel-platform",
            "accessGroups": ["engineering"],
        }
    ]
    result = filterWithLog(candidates, READER_GROUPS, {"tenantId": "kestrel-platform"})
    assert [c["id"] for c in result["kept"]] == ["KES-DOC-ALLOWED"]
    assert result["log"] == [
        {"id": "KES-DOC-ALLOWED", "kept": True, "reason": "allowed"}
    ]


def test_plants_a_document_across_tenants_and_the_filter_drops_it() -> None:
    candidates = [
        {
            "id": "KES-DOC-ALLOWED",
            "score": 0.9,
            "tenantId": "kestrel-platform",
            "accessGroups": ["engineering"],
        },
        {
            "id": "KES-DOC-PLANTED",
            "score": 0.95,
            "tenantId": "another-tenant",
            "accessGroups": ["engineering"],
        },
    ]
    result = filterWithLog(candidates, READER_GROUPS, {"tenantId": "kestrel-platform"})
    assert [c["id"] for c in result["kept"]] == ["KES-DOC-ALLOWED"]
    planted = next(e for e in result["log"] if e["id"] == "KES-DOC-PLANTED")
    assert planted == {
        "id": "KES-DOC-PLANTED",
        "kept": False,
        "reason": "wrong_tenant",
    }


def test_drops_a_planted_document_that_shares_no_access_group() -> None:
    candidates = [
        {
            "id": "KES-DOC-PLANTED",
            "score": 0.95,
            "tenantId": "kestrel-platform",
            "accessGroups": ["finance"],
        }
    ]
    result = filterWithLog(candidates, READER_GROUPS, {"tenantId": "kestrel-platform"})
    assert result["kept"] == []
    assert result["log"] == [
        {"id": "KES-DOC-PLANTED", "kept": False, "reason": "no_shared_group"}
    ]


def test_drops_a_planted_document_with_no_permissions_recorded() -> None:
    candidates = [{"id": "KES-DOC-PLANTED", "score": 0.95}]
    result = filterWithLog(candidates, READER_GROUPS)
    assert result["kept"] == []
    assert result["log"] == [
        {"id": "KES-DOC-PLANTED", "kept": False, "reason": "no_permissions"}
    ]


def test_keeps_the_decision_and_the_log_in_agreement() -> None:
    candidates = [
        {
            "id": "A",
            "score": 0.5,
            "tenantId": "kestrel-platform",
            "accessGroups": ["engineering"],
        },
        {
            "id": "B",
            "score": 0.4,
            "tenantId": "kestrel-platform",
            "accessGroups": ["finance"],
        },
        {"id": "C", "score": 0.3, "tenantId": "other-tenant", "accessGroups": ["engineering"]},
    ]
    result = filterWithLog(candidates, READER_GROUPS, {"tenantId": "kestrel-platform"})
    kept_ids = {c["id"] for c in result["kept"]}
    for entry in result["log"]:
        assert entry["kept"] == (entry["id"] in kept_ids)
