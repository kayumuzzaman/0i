# pyright: reportTypedDictNotRequiredAccess=false

"""Lab 17: four workflow patterns, each driven by recorded model calls.

Every decision a model would make (extraction, planning, routing, log triage,
evaluation, rewriting) is a recorded fixture injected through the shared agent
provider. Nothing classifies by scanning keywords, and an unrecorded request
fails closed.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Literal, TypedDict, cast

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
    """A typed provider seam: fixtures are keyed by an explicit request id."""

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


def recorded(message: AgentMessage, key: str) -> Any:
    try:
        return json.loads(message["content"])
    except (json.JSONDecodeError, TypeError):
        raise ValueError(f"Unparseable recorded model response for: {key}")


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
    key = f"extract:{incident['id']}"
    details = recorded(provider.next(key), key)
    return {
        "incidentId": incident["id"],
        "service": details["service"],
        "severity": details["severity"],
        "symptom": incident["title"],
    }


def generate_mitigation_plan(
    details: ExtractedIncident, provider: RecordedPatternProvider
) -> MitigationPlan:
    key = f"plan:{details['service']}:{details['severity']}"
    plan = recorded(provider.next(key), key)
    return cast(MitigationPlan, {"incidentId": details["incidentId"], **plan})


def run_prompt_chaining(
    incident: IncidentInput,
    provider: RecordedPatternProvider | None = None,
) -> ChainingResult:
    provider = provider or create_recorded_provider()
    details = extract_incident_details(incident, provider)
    plan = generate_mitigation_plan(details, provider)
    return {"details": details, "plan": plan}


def handler_for(category: str) -> tuple[str, str]:
    if category == "billing":
        return "Billing Support", "BillingHandler"
    if category == "access":
        return "Access Control", "AccessHandler"
    return "Technical Diagnostics", "TechnicalHandler"


def run_routing(
    ticket: TicketInput, provider: RecordedPatternProvider | None = None
) -> RoutingResult:
    provider = provider or create_recorded_provider()
    key = f"route:{ticket['id']}"
    category = recorded(provider.next(key), key)["category"]
    label, handled_by = handler_for(category)
    return {
        "ticketId": ticket["id"],
        "category": category,
        "handledBy": handled_by,
        "response": (
            f"[{label}] Ticket {ticket['id']} received for customer "
            f"{ticket['customerId']}."
        ),
    }


def analyze_service_log(
    service: str, provider: RecordedPatternProvider
) -> ServiceAnalysis:
    key = f"analyze:{service}"
    analysis = recorded(provider.next(key), key)
    return cast(ServiceAnalysis, {"service": service, **analysis, "anomalyDetected": analysis["errorCount"] > 0})


def run_parallel_log_analysis(
    bundle: LogBundle, provider: RecordedPatternProvider | None = None
) -> ParallelAnalysisResult:
    provider = provider or create_recorded_provider()
    analyses = [
        analyze_service_log(service, provider)
        for service in bundle["logsByService"]
    ]
    suspect = max(analyses, key=lambda a: a["errorCount"])
    key = f"synthesize:{suspect['service']}:{suspect['errorCount']}"
    hypothesis = recorded(provider.next(key), key)["rootCauseHypothesis"]
    return {
        "incidentId": bundle["incidentId"],
        "serviceAnalyses": analyses,
        "primarySuspectService": suspect["service"],
        "rootCauseHypothesis": hypothesis,
    }


def evaluate_incident_draft(
    draft: str, provider: RecordedPatternProvider
) -> RubricEvaluation:
    key = f"evaluate:{draft}"
    return recorded(provider.next(key), key)


def optimize_incident_draft(
    draft: str, provider: RecordedPatternProvider
) -> str:
    key = f"optimize:{draft}"
    return recorded(provider.next(key), key)["draft"]


def run_evaluator_optimizer(
    initial_draft: str,
    max_iterations: int = 3,
    provider: RecordedPatternProvider | None = None,
) -> EvaluatorOptimizerResult:
    provider = provider or create_recorded_provider()
    current = initial_draft
    history: list[EvaluationStep] = []
    converged = False
    for i in range(1, max_iterations + 1):
        evaluation = evaluate_incident_draft(current, provider)
        history.append({"iteration": i, "draft": current, "evaluation": evaluation})
        if evaluation["passed"]:
            converged = True
            break
        if i < max_iterations:
            current = optimize_incident_draft(current, provider)
    return {
        "finalDraft": current,
        "converged": converged,
        "iterations": len(history),
        "history": history,
    }
