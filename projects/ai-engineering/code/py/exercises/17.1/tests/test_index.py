"""Exercise 17.1: assertions derive from recorded fixtures, not keyword rules."""

from __future__ import annotations

import pytest

from bookrun.target import load

target = load("index")


def test_routes_from_recorded_item_with_meaningless_query_text() -> None:
    recorded = target.RECORDED_ROUTES["Q1"]
    provider = target.create_recorded_route_provider()
    decision = target.route_query(
        {"id": "Q1", "query": "unrelated wording that matches no keyword"},
        0.75,
        provider,
    )
    assert "Q1" in provider.calls
    assert decision["route"] == recorded["route"]
    assert decision["confidence"] == recorded["confidence"]
    assert decision["routedTo"] == recorded["handler"]


def test_applies_confidence_gate_to_recorded_value() -> None:
    security = target.RECORDED_ROUTES["Q2"]
    decision = target.route_query({"id": "Q2", "query": "anything"}, 0.75)
    assert decision["route"] == security["route"]
    assert decision["routedTo"] == security["handler"]

    weak = target.route_query({"id": "Q3", "query": "anything"}, 0.75)
    assert weak["route"] == "human_triage"
    assert weak["routedTo"] == target.RECORDED_ESCALATION["handler"]
    assert weak["reasoning"] == target.RECORDED_ESCALATION["reason"]


def test_higher_threshold_without_changing_recorded_item() -> None:
    strict = target.route_query({"id": "Q4", "query": "anything"}, 0.95)
    assert strict["route"] == "human_triage"
    assert strict["confidence"] == target.RECORDED_ROUTES["Q4"]["confidence"]


def test_summarises_batch_from_recorded_decisions() -> None:
    items = [{"id": item_id, "query": f"query {item_id}"} for item_id in ("B1", "B2", "B3", "B4")]
    summary = target.route_batch(items, 0.75)
    expected = sum(target.RECORDED_ROUTES[item["id"]]["confidence"] for item in items) / len(items)
    assert summary["total"] == 4
    assert summary["automatedCount"] == 3
    assert summary["escalatedCount"] == 1
    assert summary["averageConfidence"] == round(expected, 4)
    assert len(summary["decisions"]) == 4


def test_mutation_changing_a_recorded_route_changes_the_decision() -> None:
    original = dict(target.RECORDED_ROUTES["Q2"])
    mutated = {**original, "route": "billing", "handler": "billing_handler"}
    provider = target.create_recorded_route_provider({"Q2": mutated})
    decision = target.route_query({"id": "Q2", "query": "anything"}, 0.75, provider)
    assert decision["route"] == mutated["route"]
    assert decision["routedTo"] == mutated["handler"]
    assert decision["route"] != original["route"]


def test_fails_closed_for_unrecorded_query_id() -> None:
    with pytest.raises(ValueError, match="No recorded route"):
        target.route_query({"id": "UNKNOWN", "query": "anything"}, 0.75)
