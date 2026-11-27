"""Provider interface for Project D (Python starter).

The recorded reasoning fixtures live with the reference solution, not here: a
starter that contained every finished report would hand the reader the model's
answers. Implement a recorded provider in this file, or inject one through
``DeepResearchAgent(provider=...)``.
"""

from __future__ import annotations

from typing import Any

from contracts import (
    EvidenceItem,
    ProviderRequest,
    ReflectionResult,
    ResearchPlan,
    ResearchReport,
)

# No fixtures ship with the starter; add your own EXAMPLE recordings.
RECORDED_TOPICS: list[dict[str, Any]] = []


class RecordedResearchProvider:
    def __init__(self) -> None:
        self.requests: list[ProviderRequest] = []

    def plan(self, question: str) -> ResearchPlan:
        raise NotImplementedError("provide a recorded research plan")

    def reflect(
        self,
        question: str,
        plan: ResearchPlan,
        evidence: list[EvidenceItem],
    ) -> ReflectionResult:
        raise NotImplementedError("provide recorded reflection")

    def synthesize(
        self,
        question: str,
        plan: ResearchPlan,
        evidence: list[EvidenceItem],
    ) -> ResearchReport:
        raise NotImplementedError("provide a recorded report")
