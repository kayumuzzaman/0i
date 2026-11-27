"""Public exports for Project D: Deep Research Agent (Python solution)."""

from .agent import DeepResearchAgent
from .provider import RECORDED_TOPICS, RecordedResearchProvider
from .tools import (
    create_corpus_search_tool,
    create_fetch_document_tool,
    create_hosted_search_tool,
    create_research_tool_registry,
    load_full_documents,
)
from .types import (
    CitationVerification,
    EvidenceItem,
    ReflectionResult,
    ReportReference,
    ReportSection,
    ResearchPlan,
    ResearchProvider,
    ResearchReport,
    SearchResult,
    StepEvent,
)

__all__ = [
    "RECORDED_TOPICS",
    "CitationVerification",
    "DeepResearchAgent",
    "EvidenceItem",
    "RecordedResearchProvider",
    "ReflectionResult",
    "ReportReference",
    "ReportSection",
    "ResearchPlan",
    "ResearchProvider",
    "ResearchReport",
    "SearchResult",
    "StepEvent",
    "create_corpus_search_tool",
    "create_fetch_document_tool",
    "create_hosted_search_tool",
    "create_research_tool_registry",
    "load_full_documents",
]
