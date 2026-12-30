# pyright: reportTypedDictNotRequiredAccess=false

"""Exercise 17.1 Starter: confidence-based routing on a recorded seam.

TODO: implement ``predict_route_and_confidence``, ``route_query`` and
``route_batch`` using ``RecordedRouteProvider``. Never scan query text for
keywords; unrecorded ids must fail closed.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Literal, TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from shared.agents import AgentMessage, MockAgentProvider

RouteTarget = Literal["billing", "security", "infrastructure", "human_triage"]
Candidate = Literal["billing", "security", "infrastructure"]


class QueryItem(TypedDict):
    id: str
    query: str


class RoutingDecision(TypedDict):
    id: str
    route: RouteTarget
    confidence: float
    routedTo: str
    reasoning: str


class BatchRoutingSummary(TypedDict):
    decisions: list[RoutingDecision]
    total: int
    automatedCount: int
    escalatedCount: int
    averageConfidence: float


class RecordedRoute(TypedDict):
    route: Candidate
    confidence: float
    handler: str
    matches: int


class RecordedEscalation(TypedDict):
    handler: str
    reason: str


# The recorded model replies, given: the tests read them from this file, so leave them as they are.
RECORDED_ROUTES: dict[str, RecordedRoute] = {
    "Q1": {
        "route": "billing",
        "confidence": 0.92,
        "handler": "billing_handler",
        "matches": 2,
    },
    "Q2": {
        "route": "security",
        "confidence": 0.88,
        "handler": "security_handler",
        "matches": 2,
    },
    "Q3": {
        "route": "billing",
        "confidence": 0.31,
        "handler": "billing_handler",
        "matches": 1,
    },
    "Q4": {
        "route": "infrastructure",
        "confidence": 0.81,
        "handler": "infrastructure_handler",
        "matches": 1,
    },
    "B1": {
        "route": "billing",
        "confidence": 0.91,
        "handler": "billing_handler",
        "matches": 2,
    },
    "B2": {
        "route": "security",
        "confidence": 0.89,
        "handler": "security_handler",
        "matches": 2,
    },
    "B3": {
        "route": "infrastructure",
        "confidence": 0.84,
        "handler": "infrastructure_handler",
        "matches": 2,
    },
    "B4": {
        "route": "billing",
        "confidence": 0.2,
        "handler": "billing_handler",
        "matches": 0,
    },
}

RECORDED_ESCALATION: RecordedEscalation = {
    "handler": "human_triage_queue",
    "reason": "Escalated to human review.",
}


class RecordedRouteProvider:
    def __init__(
        self,
        routes: dict[str, RecordedRoute] | None = None,
        escalation: RecordedEscalation | None = None,
    ) -> None:
        self.calls: list[str] = []
        self._routes = RECORDED_ROUTES if routes is None else routes
        self._escalation = RECORDED_ESCALATION if escalation is None else escalation

    @staticmethod
    def _replay(key: str, fixture: object) -> str:
        message: AgentMessage = MockAgentProvider(
            [{"role": "assistant", "content": json.dumps(fixture)}]
        ).generate_next([{"role": "user", "content": key}])
        return str(message["content"])

    def predict(self, query_id: str) -> RecordedRoute:
        self.calls.append(query_id)
        fixture = self._routes.get(query_id)
        if fixture is None:
            raise ValueError(f"No recorded route for query id: {query_id}")
        return json.loads(self._replay(query_id, fixture))

    def human_triage(self) -> RecordedEscalation:
        return json.loads(self._replay("human_triage", self._escalation))


def create_recorded_route_provider(
    routes: dict[str, RecordedRoute] | None = None,
    escalation: RecordedEscalation | None = None,
) -> RecordedRouteProvider:
    return RecordedRouteProvider(routes, escalation)


def predict_route_and_confidence(
    query_id: str, provider: RecordedRouteProvider | None = None
) -> dict[str, Any]:
    raise NotImplementedError("TODO: implement predict_route_and_confidence in Exercise 17.1")


def route_query(
    item: QueryItem,
    threshold: float = 0.75,
    provider: RecordedRouteProvider | None = None,
) -> RoutingDecision:
    raise NotImplementedError("TODO: implement route_query in Exercise 17.1")


def route_batch(
    items: list[QueryItem],
    threshold: float = 0.75,
    provider: RecordedRouteProvider | None = None,
) -> BatchRoutingSummary:
    raise NotImplementedError("TODO: implement route_batch in Exercise 17.1")
