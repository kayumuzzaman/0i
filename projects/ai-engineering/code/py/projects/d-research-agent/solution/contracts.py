"""Type contracts for Project D: Deep Research Agent (Python track)."""

from __future__ import annotations

from typing import Any, Literal, NotRequired, Protocol, TypedDict

StepType = Literal["planning", "searching", "reading", "reflecting", "synthesizing"]


class ResearchPlan(TypedDict):
    question: str
    subqueries: list[str]
    strategy: str


class SearchResult(TypedDict):
    id: str
    title: str
    snippet: str
    score: float
    source: Literal["corpus", "hosted"]


class EvidenceItem(TypedDict):
    docId: str
    title: str
    snippet: str
    # The whole document. A live model reads this; the recorded one needs only the id.
    text: NotRequired[str]
    query: str


class ReflectionResult(TypedDict):
    isComplete: bool
    gaps: list[str]
    followUpQueries: list[str]
    critique: str


class ReportSection(TypedDict):
    title: str
    content: str
    citations: list[str]


class ReportReference(TypedDict, total=False):
    docId: str
    title: str
    quote: str


class ResearchReport(TypedDict):
    question: str
    title: str
    summary: str
    sections: list[ReportSection]
    references: list[ReportReference]
    sourcesUsed: list[str]
    rawMarkdown: str


class CitationVerification(TypedDict):
    valid: bool
    citedDocIds: list[str]
    # Doc IDs cited in the report that were never gathered as evidence.
    hallucinatedDocIds: list[str]
    # Doc IDs whose reference ``quote`` is not a verbatim substring of the
    # cited source document's body (fabricated or paraphrased quotes).
    unverifiedQuotes: list[str]
    # True when authored report text or a gold answer reached a provider input.
    authoredTextInRequests: bool


class StepEvent(TypedDict, total=False):
    step: StepType
    detail: str
    data: Any


class ProviderRequest(TypedDict):
    type: Literal["plan", "reflect", "synthesize"]
    payload: dict[str, Any]
    timestamp: str


class ResearchProvider(Protocol):
    requests: list[ProviderRequest]

    def plan(self, question: str) -> ResearchPlan: ...

    def reflect(
        self,
        question: str,
        plan: ResearchPlan,
        evidence: list[EvidenceItem],
    ) -> ReflectionResult: ...

    def synthesize(
        self,
        question: str,
        plan: ResearchPlan,
        evidence: list[EvidenceItem],
    ) -> ResearchReport: ...
