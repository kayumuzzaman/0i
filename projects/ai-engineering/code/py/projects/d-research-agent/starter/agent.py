"""DeepResearchAgent starter implementation (Python track)."""

from __future__ import annotations

from collections.abc import Callable, Sequence

from contracts import (
    CitationVerification,
    EvidenceItem,
    ReflectionResult,
    ResearchPlan,
    ResearchProvider,
    ResearchReport,
    SearchResult,
    StepEvent,
)
from provider import RecordedResearchProvider
from tools import create_research_tool_registry

from shared.agents import ToolRegistry
from shared.retrieval import RetrievalUser


class DeepResearchAgent:
    """Autonomous deep research agent starter."""

    def __init__(
        self,
        # Who asks. The tools show this reader only the documents that they may read.
        reader: RetrievalUser,
        provider: ResearchProvider | None = None,
        tool_registry: ToolRegistry | None = None,
        max_iterations: int = 3,
        search_limit: int = 3,
        on_step: Callable[[StepEvent], None] | None = None,
    ) -> None:
        self.provider: ResearchProvider = (
            provider or RecordedResearchProvider()
        )
        self.tools: ToolRegistry = (
            tool_registry or create_research_tool_registry(reader)
        )
        self.max_iterations = max_iterations
        self.search_limit = search_limit
        self.on_step = on_step

    def get_provider(self) -> ResearchProvider:
        return self.provider

    def get_tool_registry(self) -> ToolRegistry:
        return self.tools

    def plan(self, question: str) -> ResearchPlan:
        raise NotImplementedError("Not implemented: Step 1: Implement planning")

    def search_and_read(
        self,
        subqueries: Sequence[str],
        existing_evidence: Sequence[EvidenceItem] = (),
    ) -> list[EvidenceItem]:
        raise NotImplementedError(
            "Not implemented: Step 5: Implement search_and_read"
        )

    def reflect(
        self,
        question: str,
        plan: ResearchPlan,
        evidence: list[EvidenceItem],
    ) -> ReflectionResult:
        raise NotImplementedError(
            "Not implemented: Step 6: Implement reflection"
        )

    def synthesize(
        self,
        question: str,
        plan: ResearchPlan,
        evidence: list[EvidenceItem],
    ) -> ResearchReport:
        raise NotImplementedError(
            "Not implemented: Step 7: Implement synthesis"
        )

    def verify_citations(
        self,
        report: ResearchReport,
        evidence: Sequence[EvidenceItem],
    ) -> CitationVerification:
        raise NotImplementedError(
            "Not implemented: Step 8: Implement verify_citations"
        )

    def compare_search(
        self,
        query: str,
    ) -> dict[str, list[SearchResult]]:
        raise NotImplementedError(
            "Not implemented: Step 9: Implement compare_search"
        )

    def run(self, question: str) -> ResearchReport:
        raise NotImplementedError("Not implemented: Step 10: Implement run")
