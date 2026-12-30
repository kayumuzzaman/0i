# pyright: reportTypedDictNotRequiredAccess=false

"""Exercise 17.2: evaluator-optimizer driven by recorded rubric decisions.

Scores, feedback and rewrites come from recorded items keyed by the exact draft
text, returned through the shared agent provider. Summing the scores and
applying the pass threshold is real policy on those recorded values; no keyword
scan grades or rewrites the draft.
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
    """Typed seam over the shared provider."""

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
    provider = provider or create_recorded_rubric_provider()
    recorded = provider.evaluate(draft)
    scores = recorded["scores"]
    total = (
        scores["accuracy"]
        + scores["completeness"]
        + scores["clarity"]
        + scores["actionability"]
    )
    passed = (
        total >= target_score
        and scores["accuracy"] >= 3
        and scores["completeness"] >= 3
        and scores["clarity"] >= 3
        and scores["actionability"] >= 3
    )
    return {
        "scores": scores,
        "totalScore": total,
        "passed": passed,
        "feedback": list(recorded["feedback"]),
    }


def refine_postmortem(
    draft: str,
    feedback: list[str],
    provider: RecordedRubricProvider | None = None,
) -> str:
    provider = provider or create_recorded_rubric_provider()
    return provider.refine(draft, feedback)


def run_optimization_loop(
    initial_draft: str,
    target_score: int = 16,
    max_iterations: int = 4,
    provider: RecordedRubricProvider | None = None,
) -> OptimizationRun:
    provider = provider or create_recorded_rubric_provider()
    current = initial_draft
    best_draft, best_score = initial_draft, 0
    history: list[IterationRecord] = []
    converged = False
    for i in range(1, max_iterations + 1):
        evaluation = evaluate_postmortem(current, target_score, provider)
        history.append(
            {
                "iteration": i,
                "draft": current,
                "totalScore": evaluation["totalScore"],
                "scores": evaluation["scores"],
                "feedback": evaluation["feedback"],
            }
        )
        if evaluation["passed"]:
            converged = True
            break
        # A rewrite can be worse. On a tie, keep the newer draft.
        if evaluation["totalScore"] >= best_score:
            best_draft, best_score = current, evaluation["totalScore"]
        if i < max_iterations:
            current = refine_postmortem(current, evaluation["feedback"], provider)
    return {
        "finalDraft": current if converged else best_draft,
        "converged": converged,
        "iterations": len(history),
        "history": history,
    }
