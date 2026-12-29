"""Tests for Exercise 33.3: deletion coordinator."""

from __future__ import annotations

import hashlib
import hmac
from dataclasses import asdict
from typing import Any

import pytest

from bookrun.target import load

ex = load("index")


def setup() -> tuple[Any, dict[str, Any], dict[str, Any], dict[str, Any]]:
    coord = ex.DeletionCoordinator("receipt-key")
    sql: dict[str, Any] = {}
    vector: dict[str, Any] = {}
    cache: dict[str, Any] = {}
    coord.register_sink("sql", sql)
    coord.register_sink("vector", vector)
    coord.register_sink("cache", cache)
    coord.record_user_object("sql", "row_1", ex.StoredRecord("u1", "profile"))
    coord.record_user_object("sql", "row_2", ex.StoredRecord("u1", "message"))
    coord.record_user_object("sql", "row_3", ex.StoredRecord("u2", "message"))
    coord.record_user_object("vector", "emb_1", ex.StoredRecord("u1", "chunk"))
    return coord, sql, vector, cache


def test_deletes_everywhere_and_leaves_others() -> None:
    coord, sql, vector, _ = setup()
    receipt = coord.delete_user("u1")
    assert receipt.purged_by_sink == {"cache": 0, "sql": 2, "vector": 1}
    assert list(sql) == ["row_3"]
    assert vector == {}
    assert receipt.verified is True
    assert receipt.failed_sinks == []


def test_names_the_user_only_by_a_keyed_hash() -> None:
    coord, *_ = setup()
    receipt = coord.delete_user("u1")
    expected = hmac.new(b"receipt-key", b"u1", hashlib.sha256).hexdigest()[:16]
    assert receipt.subject_ref == expected
    assert ex.subject_ref("receipt-key", "u1") == expected
    assert "u1" not in str(asdict(receipt))
    assert ex.subject_ref("other-key", "u1") != expected


def test_refuses_unknown_sink() -> None:
    coord, *_ = setup()
    with pytest.raises(KeyError):
        coord.record_user_object("debug_dump", "x", ex.StoredRecord("u1", "?"))


def test_reread_catches_a_store_that_ignores_deletes() -> None:
    class StickySink(dict[str, Any]):
        def __delitem__(self, key: str) -> None:  # claims success, deletes nothing
            return None

    coord, *_ = setup()
    replica = StickySink()
    coord.register_sink("replica", replica)
    coord.record_user_object("replica", "r1", ex.StoredRecord("u1", "copy"))
    receipt = coord.delete_user("u1")
    assert receipt.verified is False
    assert receipt.failed_sinks == ["replica"]
