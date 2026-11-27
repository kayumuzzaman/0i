"""Lab 17 Starter: four workflow patterns driven by recorded model calls.

TODO: wire each pattern to ``RecordedPatternProvider`` instead of keywords.
"""

from __future__ import annotations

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


PATTERN_FIXTURES: dict[str, AgentMessage] = {}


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
