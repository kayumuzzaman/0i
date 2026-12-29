"""Tests for Exercise 20.3: Multi-Agent Consensus Aggregator."""

from __future__ import annotations

import pytest

from bookrun.target import load

ex = load("index")


def test_approves_when_majority_votes_approve() -> None:
    votes = [
        {"agent": "Security", "decision": "approve"},
        {"agent": "Performance", "decision": "approve"},
        {"agent": "Compliance", "decision": "reject"},
        {"agent": "Documentation", "decision": "abstain"},
    ]

    result = ex.evaluate_consensus(votes, 0.6)
    assert result["approved"] is True
    assert result["approvals"] == 2
    assert result["rejections"] == 1
    assert result["abstentions"] == 1
    assert result["ratio"] == pytest.approx(0.67, 0.01)


def test_rejects_when_approval_ratio_below_threshold() -> None:
    votes = [
        {"agent": "Security", "decision": "reject"},
        {"agent": "Performance", "decision": "approve"},
        {"agent": "Compliance", "decision": "reject"},
    ]

    result = ex.evaluate_consensus(votes, 0.5)
    assert result["approved"] is False
    assert result["approvals"] == 1
    assert result["rejections"] == 2
    assert result["ratio"] == pytest.approx(0.33, 0.01)


def test_a_panel_where_nobody_voted_has_approved_nothing() -> None:
    everyone_abstains = [{"agent": "Security", "decision": "abstain"}, {"agent": "Compliance", "decision": "abstain"}]
    for votes in ([], everyone_abstains):
        for threshold in (0.0, 0.5):
            assert ex.evaluate_consensus(votes, threshold)["approved"] is False
