"""Lab 17 Starter: four workflow patterns driven by recorded model calls.

TODO: wire each pattern to ``RecordedPatternProvider`` instead of keywords.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Literal, TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.agents import AgentMessage, MockAgentProvider

Severity = Literal["SEV1", "SEV2", "SEV3"]
TicketCategory = Literal["billing", "technical", "access"]


class IncidentInput(TypedDict):
    id: str
    title: str
    rawText: str


class ExtractedIncident(TypedDict):
    incidentId: str
    service: str
    severity: Severity
    symptom: str


class MitigationPlan(TypedDict):
    incidentId: str
    immediateAction: str
    escalationTeam: str
    estimatedTtrMinutes: int


class ChainingResult(TypedDict):
    details: ExtractedIncident
    plan: MitigationPlan


class TicketInput(TypedDict):
    id: str
    customerId: str
    message: str


class RoutingResult(TypedDict):
    ticketId: str
    category: TicketCategory
    response: str
    handledBy: str


class LogBundle(TypedDict):
    incidentId: str
    logsByService: dict[str, list[str]]


class ServiceAnalysis(TypedDict):
    service: str
    errorCount: int
    anomalyDetected: bool
    summary: str


class ParallelAnalysisResult(TypedDict):
    incidentId: str
    serviceAnalyses: list[ServiceAnalysis]
    primarySuspectService: str
    rootCauseHypothesis: str


class RubricEvaluation(TypedDict):
    score: int
    passed: bool
    hasTimeline: bool
    hasCustomerImpact: bool
    hasActionItems: bool
    hasNoBlameLanguage: bool
    feedback: list[str]


class EvaluationStep(TypedDict):
    iteration: int
    draft: str
    evaluation: RubricEvaluation


class EvaluatorOptimizerResult(TypedDict):
    finalDraft: str
    converged: bool
    iterations: int
    history: list[EvaluationStep]


class RecordedPatternProvider:
    def __init__(self, fixtures: dict[str, AgentMessage]) -> None:
        self.calls: list[str] = []
        self._fixtures = fixtures

    def next(self, key: str) -> AgentMessage:
        self.calls.append(key)
        fixture = self._fixtures.get(key)
        if fixture is None:
            raise ValueError(f"No recorded model response for: {key}")
        return MockAgentProvider([fixture]).generate_next(
            [{"role": "user", "content": key}]
        )


# The recorded model replies, given: the tests read them from this file, so leave them as they are.
IMPROVED_DRAFT = (
    "The incident happened because of a systemic configuration gap in deployment.\n"
    "Timeline: 2026-11-21 14:00 UTC - Alerts; 14:25 UTC - Mitigated.\n"
    "Impact: 4.2% of API requests experienced elevated latency.\n"
    "Action Items: Add automated failover tests and improve alerts."
)
PERFECT_DRAFT = (
    "Timeline: 2026-11-21 10:00 UTC - Alerts. Impact: 50 customers affected. "
    "Action items: Patch cluster. Postmortem was blameless."
)
FLAWED_DRAFT = (
    "The incident happened because of careless developer made a stupid mistake "
    "in deployment."
)
PATTERN_FIXTURES: dict[str, AgentMessage] = {
    "extract:KES-INC-101": {
        "role": "assistant",
        "content": json.dumps({"service": "auth-service", "severity": "SEV1"}),
    },
    "plan:auth-service:SEV1": {
        "role": "assistant",
        "content": json.dumps(
            {
                "immediateAction": "Drain affected pods and verify token signing keys.",
                "escalationTeam": "Security & Identity",
                "estimatedTtrMinutes": 15,
            }
        ),
    },
    "extract:KES-INC-102": {
        "role": "assistant",
        "content": json.dumps({"service": "billing-db", "severity": "SEV2"}),
    },
    "plan:billing-db:SEV2": {
        "role": "assistant",
        "content": json.dumps(
            {
                "immediateAction": "Terminate long-running lock queries and scale read replicas.",
                "escalationTeam": "Database Reliability",
                "estimatedTtrMinutes": 60,
            }
        ),
    },
    "route:TCK-001": {"role": "assistant", "content": json.dumps({"category": "billing"})},
    "route:TCK-002": {"role": "assistant", "content": json.dumps({"category": "access"})},
    "route:TCK-003": {"role": "assistant", "content": json.dumps({"category": "technical"})},
    "analyze:api-gateway": {
        "role": "assistant",
        "content": json.dumps(
            {
                "errorCount": 0,
                "anomalyDetected": False,
                "summary": "Service api-gateway healthy. 1 line checked with no critical errors.",
            }
        ),
    },
    "analyze:auth-service": {
        "role": "assistant",
        "content": json.dumps(
            {
                "errorCount": 0,
                "anomalyDetected": False,
                "summary": "Service auth-service healthy. 1 line checked with no critical errors.",
            }
        ),
    },
    "analyze:billing-db": {
        "role": "assistant",
        "content": json.dumps(
            {
                "errorCount": 3,
                "anomalyDetected": True,
                "summary": "Service billing-db showed 3 anomalies/errors across 2 inspected log records.",
            }
        ),
    },
    "synthesize:billing-db:3": {
        "role": "assistant",
        "content": json.dumps(
            {
                "primarySuspectService": "billing-db",
                "rootCauseHypothesis": "Root cause originated in billing-db with 3 detected fault signatures.",
            }
        ),
    },
    f"evaluate:{FLAWED_DRAFT}": {
        "role": "assistant",
        "content": json.dumps(
            {
                "score": 25,
                "passed": False,
                "hasTimeline": False,
                "hasCustomerImpact": False,
                "hasActionItems": False,
                "hasNoBlameLanguage": False,
                "feedback": [
                    "Missing explicit incident timeline with UTC timestamps.",
                    "Missing clear customer impact statement.",
                    "Missing preventative action items or next steps.",
                    "Contains blame-oriented language.",
                ],
            }
        ),
    },
    f"optimize:{FLAWED_DRAFT}": {
        "role": "assistant",
        "content": json.dumps({"draft": IMPROVED_DRAFT}),
    },
    f"evaluate:{IMPROVED_DRAFT}": {
        "role": "assistant",
        "content": json.dumps(
            {
                "score": 100,
                "passed": True,
                "hasTimeline": True,
                "hasCustomerImpact": True,
                "hasActionItems": True,
                "hasNoBlameLanguage": True,
                "feedback": [],
            }
        ),
    },
    f"evaluate:{PERFECT_DRAFT}": {
        "role": "assistant",
        "content": json.dumps(
            {
                "score": 100,
                "passed": True,
                "hasTimeline": True,
                "hasCustomerImpact": True,
                "hasActionItems": True,
                "hasNoBlameLanguage": True,
                "feedback": [],
            }
        ),
    },
}


def create_recorded_provider(
    fixtures: dict[str, AgentMessage] | None = None,
) -> RecordedPatternProvider:
    return RecordedPatternProvider(PATTERN_FIXTURES if fixtures is None else fixtures)


def extract_incident_details(
    incident: IncidentInput, provider: RecordedPatternProvider
) -> ExtractedIncident:
    raise NotImplementedError("TODO: implement extract_incident_details in the starter")


def generate_mitigation_plan(
    details: ExtractedIncident, provider: RecordedPatternProvider
) -> MitigationPlan:
    raise NotImplementedError("TODO: implement generate_mitigation_plan in the starter")


def run_prompt_chaining(
    incident: IncidentInput,
    provider: RecordedPatternProvider | None = None,
) -> ChainingResult:
    raise NotImplementedError("TODO: implement run_prompt_chaining in the starter")


def run_routing(
    ticket: TicketInput, provider: RecordedPatternProvider | None = None
) -> RoutingResult:
    raise NotImplementedError("TODO: implement run_routing in the starter")


def analyze_service_log(
    service: str, provider: RecordedPatternProvider
) -> ServiceAnalysis:
    raise NotImplementedError("TODO: implement analyze_service_log in the starter")


def run_parallel_log_analysis(
    bundle: LogBundle, provider: RecordedPatternProvider | None = None
) -> ParallelAnalysisResult:
    raise NotImplementedError("TODO: implement run_parallel_log_analysis in the starter")


def evaluate_incident_draft(
    draft: str, provider: RecordedPatternProvider
) -> RubricEvaluation:
    raise NotImplementedError("TODO: implement evaluate_incident_draft in the starter")


def optimize_incident_draft(
    draft: str, provider: RecordedPatternProvider
) -> str:
    raise NotImplementedError("TODO: implement optimize_incident_draft in the starter")


def run_evaluator_optimizer(
    initial_draft: str,
    max_iterations: int = 3,
    provider: RecordedPatternProvider | None = None,
) -> EvaluatorOptimizerResult:
    raise NotImplementedError("TODO: implement run_evaluator_optimizer in the starter")
