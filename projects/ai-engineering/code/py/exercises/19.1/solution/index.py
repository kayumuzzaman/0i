# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportTypedDictNotRequiredAccess=false, reportUnknownLambdaType=false

"""Exercise 19.1: conditional routing edges on a REAL LangGraph graph.

Classification is a recorded fixture injected at a typed classifier seam. No
keyword rule decides the category: an unknown inquiry fails closed.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Annotated, Any, Literal, TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from shared.graph import END, append_messages, create_graph, last_value

Category = Literal["billing", "technical", "security"]
Priority = Literal["standard", "urgent"]


class InquiryState(TypedDict, total=False):
    inquiry: Annotated[str, last_value]
    category: Annotated[Category | None, last_value]
    priority: Annotated[Priority | None, last_value]
    assignedQueue: Annotated[str | None, last_value]
    response: Annotated[str | None, last_value]
    trace: Annotated[list[str], append_messages]


class Classification(TypedDict):
    category: Category
    priority: Priority


RECORDED_CLASSIFICATIONS: dict[str, Classification] = {
    "Can you send the invoice for last month's charges?": {
        "category": "billing",
        "priority": "standard",
    },
    "Emergency production down: Gateway database connection failed!": {
        "category": "technical",
        "priority": "urgent",
    },
    "Potential API auth token leak detected in public repository.": {
        "category": "security",
        "priority": "standard",
    },
}


class RecordedClassifier:
    """A recorded provider seam: responses are keyed by the exact request."""

    def classify(self, inquiry: str) -> Classification:
        recorded = RECORDED_CLASSIFICATIONS.get(inquiry)
        if recorded is None:
            raise ValueError(f"No recorded classification for inquiry: {inquiry}")
        return dict(recorded)  # type: ignore[return-value]


def classify_node(state: InquiryState, classifier: RecordedClassifier) -> dict[str, Any]:
    recorded = classifier.classify(state["inquiry"])
    return {
        "category": recorded["category"],
        "priority": recorded["priority"],
        "trace": ["classify"],
    }


def billing_handler(state: InquiryState) -> dict[str, Any]:
    return {
        "assignedQueue": "billing-support",
        "response": f'Billing team has queued inquiry: "{state["inquiry"]}"',
        "trace": ["billing"],
    }


def technical_handler(state: InquiryState) -> dict[str, Any]:
    return {
        "assignedQueue": "technical-support",
        "response": f'Technical team has queued diagnostic run for: "{state["inquiry"]}"',
        "trace": ["technical"],
    }


def security_handler(state: InquiryState) -> dict[str, Any]:
    return {
        "assignedQueue": "security-operations",
        "response": f'Security team alerted for immediate triage: "{state["inquiry"]}"',
        "trace": ["security"],
    }


def escalation_handler(state: InquiryState) -> dict[str, Any]:
    return {
        "assignedQueue": "urgent-incident-response",
        "response": f"[ESCALATED-URGENT] {state.get('response') or state['inquiry']}",
        "trace": ["escalate"],
    }


def route_by_category(state: InquiryState) -> str:
    return state.get("category") or "technical"


def route_by_priority(state: InquiryState) -> str:
    return "escalate" if state.get("priority") == "urgent" else END


def build_inquiry_graph(classifier: RecordedClassifier | None = None):
    classifier = classifier or RecordedClassifier()
    return create_graph(
        InquiryState,
        {
            "classify": lambda s: classify_node(s, classifier),
            "billing": billing_handler,
            "technical": technical_handler,
            "security": security_handler,
            "escalate": escalation_handler,
        },
        [("escalate", END)],
        conditional_edges={
            "classify": route_by_category,
            "billing": route_by_priority,
            "technical": route_by_priority,
            "security": route_by_priority,
        },
        entry="classify",
    )
