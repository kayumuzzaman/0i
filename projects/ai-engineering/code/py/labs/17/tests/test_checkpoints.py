"""Lab 17 tests: each pattern is driven by recorded provider calls."""

from __future__ import annotations

import pytest

from bookrun.target import load

patterns = load("patterns")

FLAWED_DRAFT = (
    "The incident happened because of careless developer made a stupid mistake "
    "in deployment."
)
PERFECT_DRAFT = (
    "Timeline: 2026-11-21 10:00 UTC - Alerts. Impact: 50 customers affected. "
    "Action items: Patch cluster. Postmortem was blameless."
)


def test_chaining_runs_recorded_extract_and_plan() -> None:
    provider = patterns.create_recorded_provider()
    result = patterns.run_prompt_chaining(
        {
            "id": "KES-INC-101",
            "title": "Auth token verification failure outage",
            "rawText": "Users experiencing login timeouts across all clusters.",
        },
        provider,
    )
    assert result["details"]["service"] == "auth-service"
    assert result["details"]["severity"] == "SEV1"
    assert result["plan"]["escalationTeam"] == "Security & Identity"
    assert result["plan"]["estimatedTtrMinutes"] == 15
    assert provider.calls == ["extract:KES-INC-101", "plan:auth-service:SEV1"]


def test_chaining_database_incident() -> None:
    result = patterns.run_prompt_chaining(
        {
            "id": "KES-INC-102",
            "title": "Postgres connection deadlock degradation",
            "rawText": "Billing DB experiencing elevated locks and slow query latencies.",
        }
    )
    assert result["details"]["service"] == "billing-db"
    assert result["plan"]["escalationTeam"] == "Database Reliability"
    assert result["plan"]["estimatedTtrMinutes"] == 60


def test_routing_uses_recorded_classifications() -> None:
    cases = [
        ("TCK-001", "billing", "Billing Support"),
        ("TCK-002", "access", "Access Control"),
        ("TCK-003", "technical", "Technical Diagnostics"),
    ]
    provider = patterns.create_recorded_provider()
    for ticket_id, category, label in cases:
        result = patterns.run_routing(
            {"id": ticket_id, "customerId": "CUST-42", "message": "any wording"},
            provider,
        )
        assert result["category"] == category
        assert label in result["response"]
        assert "CUST-42" in result["response"]
    assert provider.calls == ["route:TCK-001", "route:TCK-002", "route:TCK-003"]


def test_parallel_workers_isolate_faulty_service() -> None:
    bundle = {
        "incidentId": "KES-INC-200",
        "logsByService": {
            "api-gateway": ["INFO ingress request received"],
            "auth-service": ["INFO token validated"],
            "billing-db": ["ERROR deadlock detected", "FATAL transaction aborted 500"],
        },
    }
    provider = patterns.create_recorded_provider()
    result = patterns.run_parallel_log_analysis(bundle, provider)
    assert len(result["serviceAnalyses"]) == 3
    assert result["primarySuspectService"] == "billing-db"
    assert "3 detected fault signatures" in result["rootCauseHypothesis"]
    assert "synthesize:billing-db:3" in provider.calls


def test_evaluator_optimizer_converges_via_recorded_calls() -> None:
    provider = patterns.create_recorded_provider()
    result = patterns.run_evaluator_optimizer(FLAWED_DRAFT, 4, provider)
    assert result["converged"] is True
    assert result["iterations"] >= 2
    assert "Timeline:" in result["finalDraft"]
    assert "Impact:" in result["finalDraft"]
    assert "Action Items:" in result["finalDraft"]
    assert "careless" not in result["finalDraft"]
    assert f"optimize:{FLAWED_DRAFT}" in provider.calls
    assert result["history"][-1]["evaluation"]["score"] == 100


def test_perfect_draft_converges_immediately() -> None:
    result = patterns.run_evaluator_optimizer(PERFECT_DRAFT, 3)
    assert result["converged"] is True
    assert result["iterations"] == 1


def test_mutation_unrecorded_request_fails_closed() -> None:
    provider = patterns.create_recorded_provider({})
    with pytest.raises(ValueError, match="No recorded model response"):
        patterns.run_routing(
            {"id": "UNKNOWN", "customerId": "C", "message": "x"}, provider
        )
