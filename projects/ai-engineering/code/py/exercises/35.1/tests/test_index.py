"""Tests for Exercise 35.1: Multi-Tenant Token Quota & Cost Attribution Tracker."""

from __future__ import annotations

import math

from bookrun.target import load

ex_mod = load("index")


def test_tracks_token_consumption_and_costs() -> None:
    tracker = ex_mod.TenantQuotaTracker()
    tracker.register_tenant("acme-corp", 10_000, 0.00002)

    r1 = tracker.consume_tokens("acme-corp", 4_000)
    assert r1.allowed is True
    assert r1.remaining == 6_000
    assert math.isclose(r1.cost_usd, 0.08, rel_tol=1e-5)

    r2 = tracker.consume_tokens("acme-corp", 5_000)
    assert r2.allowed is True
    assert r2.remaining == 1_000
    assert math.isclose(r2.cost_usd, 0.18, rel_tol=1e-5)


def test_blocks_consumption_when_quota_exceeded() -> None:
    tracker = ex_mod.TenantQuotaTracker()
    tracker.register_tenant("startup-dev", 1_000, 0.00001)

    tracker.consume_tokens("startup-dev", 800)
    breach = tracker.consume_tokens("startup-dev", 300)

    assert breach.allowed is False
    assert breach.remaining == 200

    usage = tracker.get_tenant_usage("startup-dev")
    assert usage is not None
    assert usage.tokens_used == 800


def test_resets_period_and_summarizes_usage() -> None:
    tracker = ex_mod.TenantQuotaTracker()
    tracker.register_tenant("enterprise-x", 5_000, 0.00005)
    tracker.consume_tokens("enterprise-x", 4_000)

    tracker.reset_period("enterprise-x")
    usage = tracker.get_tenant_usage("enterprise-x")
    assert usage is not None
    assert usage.tokens_used == 0
    assert usage.remaining == 5_000

    r3 = tracker.consume_tokens("enterprise-x", 2_000)
    assert r3.allowed is True
    assert r3.remaining == 3_000
