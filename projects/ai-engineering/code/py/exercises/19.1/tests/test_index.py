# pyright: reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportMissingImports=false, reportAttributeAccessIssue=false

"""Exercise 19.1 tests on the real LangGraph runtime (Python track)."""

from __future__ import annotations

from bookrun.target import load

ex_mod = load("index")


def test_routes_standard_billing_inquiry() -> None:
    graph = ex_mod.build_inquiry_graph()
    result = graph.invoke(
        {
            "inquiry": "Can you send the invoice for last month's charges?",
            "trace": [],
        }
    )
    assert result["category"] == "billing"
    assert result["priority"] == "standard"
    assert result["assignedQueue"] == "billing-support"
    assert result["trace"] == ["classify", "billing"]


def test_routes_urgent_technical_inquiry_and_escalates() -> None:
    graph = ex_mod.build_inquiry_graph()
    result = graph.invoke(
        {
            "inquiry": "Emergency production down: Gateway database connection failed!",
            "trace": [],
        }
    )
    assert result["category"] == "technical"
    assert result["assignedQueue"] == "urgent-incident-response"
    assert result["trace"] == ["classify", "technical", "escalate"]


def test_routes_security_inquiry() -> None:
    graph = ex_mod.build_inquiry_graph()
    result = graph.invoke(
        {
            "inquiry": "Potential API auth token leak detected in public repository.",
            "trace": [],
        }
    )
    assert result["assignedQueue"] == "security-operations"
    assert result["trace"] == ["classify", "security"]


def test_recorded_classifier_fails_closed() -> None:
    try:
        ex_mod.RecordedClassifier().classify("unknown inquiry")
    except ValueError:
        pass
    else:
        raise AssertionError("unrecorded inquiry must fail closed")


def test_mutation_recorded_fixture_changes_route() -> None:
    class Mutated:
        def classify(self, _inquiry: str) -> dict[str, str]:
            return {"category": "security", "priority": "urgent"}

    graph = ex_mod.build_inquiry_graph(Mutated())
    result = graph.invoke({"inquiry": "anything", "trace": []})
    assert result["trace"] == ["classify", "security", "escalate"]
