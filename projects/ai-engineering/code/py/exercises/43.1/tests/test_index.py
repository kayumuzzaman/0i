"""Tests for Exercise 43.1: Tenant Quota Enforcer."""

from bookrun.target import load

ex = load("index")


def test_allows_consumption_within_quota() -> None:
    res = ex.check_quota(2000, 500, 5000)
    assert res["allowed"] is True
    assert res["remaining"] == 2500


def test_rejects_consumption_exceeding_quota() -> None:
    res = ex.check_quota(4800, 500, 5000)
    assert res["allowed"] is False
    assert res["remaining"] == 200
