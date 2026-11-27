"""Tests for Exercise 36.2: Human Handoff Router."""

from bookrun.target import load

ex = load("index")


def test_routes_urgent_security_incidents() -> None:
    router = ex.HumanHandoffRouter()
    res = router.route(
        ex.HandoffRequest(
            ticket_id="tk-9901",
            user_message="Production cluster reports potential data leak in customer bucket",
            confidence_score=0.90,
        )
    )
    assert res.priority == "URGENT"
    assert res.target_queue == "INCIDENT_RESPONSE"


def test_routes_billing_inquiries() -> None:
    router = ex.HumanHandoffRouter()
    res = router.route(
        ex.HandoffRequest(
            ticket_id="tk-9902",
            user_message="I need a refund for the extra charge on my last invoice",
            confidence_score=0.85,
        )
    )
    assert res.priority == "MEDIUM"
    assert res.target_queue == "BILLING_OPERATIONS"


def test_routes_low_confidence_queries() -> None:
    router = ex.HumanHandoffRouter()
    res = router.route(
        ex.HandoffRequest(
            ticket_id="tk-9903",
            user_message="How do I configure MTLS between Istio gateways and external Envoy proxy?",
            confidence_score=0.42,
        )
    )
    assert res.priority == "HIGH"
    assert res.target_queue == "TIER_2_TECHNICAL"
