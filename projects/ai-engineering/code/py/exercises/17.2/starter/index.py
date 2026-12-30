# pyright: reportTypedDictNotRequiredAccess=false

"""Exercise 17.2 Starter: evaluator-optimizer on a recorded rubric seam.

TODO: implement ``evaluate_postmortem``, ``refine_postmortem`` and
``run_optimization_loop`` using ``RecordedRubricProvider``. No keyword scan may
grade or rewrite a draft. At the cap, ``finalDraft`` is the draft with the
highest total score, and the newer one on a tie.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from shared.agents import AgentMessage, MockAgentProvider


class RubricScores(TypedDict):
    accuracy: int
    completeness: int
    clarity: int
    actionability: int


class RubricEvaluation(TypedDict):
    scores: RubricScores
    totalScore: int
    passed: bool
    feedback: list[str]


class IterationRecord(TypedDict):
    iteration: int
    draft: str
    totalScore: int
    scores: RubricScores
    feedback: list[str]


class OptimizationRun(TypedDict):
    finalDraft: str
    converged: bool
    iterations: int
    history: list[IterationRecord]


class RecordedEvaluation(TypedDict):
    scores: RubricScores
    feedback: list[str]


FLAWED_DRAFT = "The DB crashed. It was human error by on-call engineer."
# The recorded model replies, given: the tests read them from this file, so leave them as they are.
REFINED_DRAFT_1 = (
    "The DB crashed. Timeline: 14:00 UTC alerts fired. Root cause: lock contention."
)
REFINED_DRAFT_2 = """# Incident Summary
## Timeline
- 14:00 UTC: Alerts fired
- 14:30 UTC: Service recovered
## Root Cause
Connection pool exhaustion under write spike.
## Impact
50 customers affected with elevated latency.
## Action Items
- Deploy pool limits (Owner: @database-team, ETA: Q4)"""
QUALITY_DRAFT = """# Incident Summary
## Timeline
- 10:00 UTC: Anomaly detected
- 10:15 UTC: Mitigated
## Root Cause
Connection pool exhaustion during spike.
## Impact
50 customers affected with elevated latency.
## Action Items
- Deploy connection pool limits (Owner: @database-team, ETA: Q4)
The postmortem is blameless and verified."""
NEUTRAL_DRAFT = "Normal incident draft with some info."
NEUTRAL_REF_1 = "Normal incident draft with some info. Timeline: 14:00 UTC."
NEUTRAL_REF_2 = (
    "Normal incident draft with some info. Timeline: 14:00 UTC. Impact: 50 customers."
)

RECORDED_EVALUATIONS: dict[str, RecordedEvaluation] = {
    FLAWED_DRAFT: {
        "scores": {
            "accuracy": 3,
            "completeness": 1,
            "clarity": 2,
            "actionability": 1,
        },
        "feedback": [
            "Accuracy: Replace individual blame with systemic root cause analysis.",
            "Completeness: Ensure timeline, root cause, impact and preventative actions are present.",
            "Actionability: Assign concrete action items with owners.",
        ],
    },
    REFINED_DRAFT_1: {
        "scores": {
            "accuracy": 4,
            "completeness": 3,
            "clarity": 3,
            "actionability": 3,
        },
        "feedback": [
            "Clarity: Structure the postmortem with clear headers.",
            "Actionability: Assign concrete owners and completion targets.",
        ],
    },
    REFINED_DRAFT_2: {
        "scores": {
            "accuracy": 4,
            "completeness": 4,
            "clarity": 4,
            "actionability": 4,
        },
        "feedback": [],
    },
    QUALITY_DRAFT: {
        "scores": {
            "accuracy": 4,
            "completeness": 4,
            "clarity": 4,
            "actionability": 4,
        },
        "feedback": [],
    },
    NEUTRAL_DRAFT: {
        "scores": {
            "accuracy": 3,
            "completeness": 3,
            "clarity": 3,
            "actionability": 3,
        },
        "feedback": ["Completeness: Add a customer impact statement."],
    },
    NEUTRAL_REF_1: {
        "scores": {
            "accuracy": 3,
            "completeness": 3,
            "clarity": 3,
            "actionability": 3,
        },
        "feedback": ["Actionability: Assign a concrete owner."],
    },
    NEUTRAL_REF_2: {
        "scores": {
            "accuracy": 3,
            "completeness": 3,
            "clarity": 3,
            "actionability": 3,
        },
        "feedback": ["Actionability: Add a completion target."],
    },
}
RECORDED_REFINEMENTS: dict[str, str] = {
    FLAWED_DRAFT: REFINED_DRAFT_1,
    REFINED_DRAFT_1: REFINED_DRAFT_2,
    NEUTRAL_DRAFT: NEUTRAL_REF_1,
    NEUTRAL_REF_1: NEUTRAL_REF_2,
}


class RecordedRubricProvider:
    def __init__(
        self,
        evaluations: dict[str, RecordedEvaluation] | None = None,
        refinements: dict[str, str] | None = None,
    ) -> None:
        self.calls: list[str] = []
        self._evaluations = RECORDED_EVALUATIONS if evaluations is None else evaluations
        self._refinements = RECORDED_REFINEMENTS if refinements is None else refinements

    @staticmethod
    def _replay(key: str, fixture: object) -> str:
        message: AgentMessage = MockAgentProvider(
            [{"role": "assistant", "content": json.dumps(fixture)}]
        ).generate_next([{"role": "user", "content": key}])
        return str(message["content"])

    def evaluate(self, draft: str) -> RecordedEvaluation:
        self.calls.append(f"evaluate:{draft}")
        fixture = self._evaluations.get(draft)
        if fixture is None:
            raise ValueError(f"No recorded evaluation for draft: {draft}")
        return json.loads(self._replay(draft, fixture))

    def refine(self, draft: str, feedback: list[str]) -> str:
        self.calls.append(f"refine:{draft}")
        fixture = self._refinements.get(draft)
        if fixture is None:
            raise ValueError(
                f"No recorded refinement for draft: {draft}. Feedback: {'; '.join(feedback)}"
            )
        return str(json.loads(self._replay(draft, fixture)))


def create_recorded_rubric_provider(
    evaluations: dict[str, RecordedEvaluation] | None = None,
    refinements: dict[str, str] | None = None,
) -> RecordedRubricProvider:
    return RecordedRubricProvider(evaluations, refinements)


def evaluate_postmortem(
    draft: str,
    target_score: int = 16,
    provider: RecordedRubricProvider | None = None,
) -> RubricEvaluation:
    raise NotImplementedError("TODO: implement evaluate_postmortem in Exercise 17.2")


def refine_postmortem(
    draft: str,
    feedback: list[str],
    provider: RecordedRubricProvider | None = None,
) -> str:
    raise NotImplementedError("TODO: implement refine_postmortem in Exercise 17.2")


def run_optimization_loop(
    initial_draft: str,
    target_score: int = 16,
    max_iterations: int = 4,
    provider: RecordedRubricProvider | None = None,
) -> OptimizationRun:
    raise NotImplementedError("TODO: implement run_optimization_loop in Exercise 17.2")
