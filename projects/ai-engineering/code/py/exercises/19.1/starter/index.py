# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportTypedDictNotRequiredAccess=false

"""Exercise 19.1 Starter: conditional routing edges on a real LangGraph graph.

TODO: implement ``route_by_category``, ``route_by_priority`` and
``build_inquiry_graph``. Classification must use the recorded seam.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Annotated, Any, Literal, TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from shared.graph import append_messages, last_value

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
    raise NotImplementedError("TODO: implement route_by_category in the starter")


def route_by_priority(state: InquiryState) -> str:
    raise NotImplementedError("TODO: implement route_by_priority in the starter")


def build_inquiry_graph(classifier: RecordedClassifier | None = None):
    raise NotImplementedError("TODO: implement build_inquiry_graph in the starter")
