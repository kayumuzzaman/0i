"""Tests for Exercise 35.2: Canary Traffic Splitter with Automated Rollback."""

from __future__ import annotations

import math

from bookrun.target import load

ex_mod = load("index")


def test_deterministic_user_routing() -> None:
    splitter = ex_mod.CanaryTrafficSplitter(
        "v1.0", "v2.0-rc", 25, 0.2, 5
    )

    v1 = splitter.resolve_version("alice")
    v2 = splitter.resolve_version("alice")
    assert v1 == v2

    splitter.canary_percent = 0
    assert splitter.resolve_version("alice") == "v1.0"


def test_triggers_automated_rollback_on_breach() -> None:
    splitter = ex_mod.CanaryTrafficSplitter(
        "v1.0", "v2.0-rc", 100, 0.3, 5
    )

    splitter.record_result("v2.0-rc", True)
    splitter.record_result("v2.0-rc", True)
    splitter.record_result("v2.0-rc", True)
    splitter.record_result("v2.0-rc", False)
    assert splitter.is_rolled_back is False

    splitter.record_result("v2.0-rc", False)
    assert splitter.is_rolled_back is True
    assert splitter.canary_percent == 0
    assert splitter.rollback_reason is not None
    assert "Candidate error rate 40.0%" in splitter.rollback_reason

    assert splitter.resolve_version("any-user") == "v1.0"


def test_retains_candidate_when_healthy() -> None:
    splitter = ex_mod.CanaryTrafficSplitter(
        "v1.0", "v2.0-rc", 100, 0.25, 5
    )

    for _ in range(9):
        splitter.record_result("v2.0-rc", True)
    splitter.record_result("v2.0-rc", False)

    assert splitter.is_rolled_back is False
    assert splitter.canary_percent == 100
    stats = splitter.get_stats("v2.0-rc")
    assert stats.calls == 10
    assert stats.errors == 1
    assert math.isclose(stats.error_rate, 0.1, rel_tol=1e-5)
