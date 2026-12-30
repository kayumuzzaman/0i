# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportTypedDictNotRequiredAccess=false

"""DeepResearchAgent for Project D, built on a REAL LangGraph graph.

Plan -> [Search & Read -> Reflect]* -> Synthesize -> Verify. Nodes, the
conditional loop and step events are executed by LangGraph through
``shared.graph``. The provider and both search tools are recorded fixtures at
typed seams; nothing goes online. The verifier rejects fabricated quotes and
any authored report text that reaches a model input.
"""

from __future__ import annotations

import json
import re
import sys
import uuid
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Annotated, Any, TypedDict, cast

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from contracts import (
    CitationVerification,
    EvidenceItem,
    ProviderRequest,
    ReflectionResult,
    ResearchPlan,
    ResearchProvider,
    ResearchReport,
    SearchResult,
    StepEvent,
)
from provider import (
    assert_safe_request_payload,
    authored_quotes,
    research_provider_from_env,
)
from tools import create_research_tool_registry, load_full_documents

from shared.agents import ToolCall, ToolRegistry
from shared.graph import (
    END,
    MemoryCheckpointer,
    append_messages,
    create_graph,
    last_value,
    thread_config,
)
from shared.retrieval import RetrievalUser


class ResearchState(TypedDict, total=False):
    question: Annotated[str, last_value]
    plan: Annotated[ResearchPlan | None, last_value]
    evidence: Annotated[list[EvidenceItem], append_messages]
    followUpQueries: Annotated[list[str], last_value]
    isComplete: Annotated[bool, last_value]
    iteration: Annotated[int, last_value]
    report: Annotated[ResearchReport | None, last_value]
    verification: Annotated[CitationVerification | None, last_value]
    lastNode: Annotated[str, last_value]


class DeepResearchAgent:
    """Autonomous deep research agent coordinating retrieval and synthesis."""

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
        # Offline: the recordings. With LIVE=1: a local model (shared.live).
        self.provider: ResearchProvider = provider or research_provider_from_env()
        self.tools: ToolRegistry = tool_registry or create_research_tool_registry(reader)
        self.max_iterations = max_iterations
        self.search_limit = search_limit
        self.on_step = on_step

    def get_provider(self) -> ResearchProvider:
        return self.provider

    def get_tool_registry(self) -> ToolRegistry:
        return self.tools

    def plan(self, question: str) -> ResearchPlan:
        plan = self.provider.plan(question)
        if self.on_step:
            self.on_step(
                {
                    "step": "planning",
                    "detail": f"Created plan with {len(plan['subqueries'])} subqueries",
                    "data": plan,
                }
            )
        return plan

    def search_and_read(
        self,
        subqueries: Sequence[str],
        existing_evidence: Sequence[EvidenceItem] = (),
    ) -> list[EvidenceItem]:
        evidence: list[EvidenceItem] = list(existing_evidence)
        seen_doc_ids = {item["docId"] for item in evidence}
        for query in subqueries:
            if self.on_step:
                self.on_step(
                    {
                        "step": "searching",
                        "detail": f'Searching corpus for: "{query}"',
                        "data": {"query": query},
                    }
                )
            search_call: ToolCall = {
                "id": f"call-search-{uuid.uuid4().hex[:6]}",
                "name": "corpus_search",
                "arguments": {"query": query, "limit": self.search_limit},
            }
            search_result = self.tools.execute(search_call)
            raw = search_result.get("result")
            if search_result.get("isError") or not isinstance(raw, list):
                continue
            for hit in raw:
                doc_id = hit["id"]
                if doc_id in seen_doc_ids:
                    continue
                if self.on_step:
                    self.on_step(
                        {
                            "step": "reading",
                            "detail": f"Reading document {doc_id}: {hit['title']}",
                            "data": {"docId": doc_id},
                        }
                    )
                fetch_call: ToolCall = {
                    "id": f"call-fetch-{uuid.uuid4().hex[:6]}",
                    "name": "fetch_document",
                    "arguments": {"docId": doc_id},
                }
                fetch_result = self.tools.execute(fetch_call)
                doc = fetch_result.get("result")
                if not fetch_result.get("isError") and doc:
                    seen_doc_ids.add(doc_id)
                    evidence.append(
                        {
                            "docId": doc["id"],
                            "title": doc["title"],
                            "snippet": hit["snippet"],
                            "text": doc["text"],
                            "query": query,
                        }
                    )
        return evidence

    def reflect(
        self, question: str, plan: ResearchPlan, evidence: list[EvidenceItem]
    ) -> ReflectionResult:
        reflection = self.provider.reflect(question, plan, evidence)
        if self.on_step:
            detail = (
                "Evidence sufficient; ready to synthesize"
                if reflection["isComplete"]
                else (
                    f"Identified {len(reflection['gaps'])} information gaps: "
                    + "; ".join(reflection["gaps"])
                )
            )
            self.on_step({"step": "reflecting", "detail": detail, "data": reflection})
        return reflection

    def synthesize(
        self, question: str, plan: ResearchPlan, evidence: list[EvidenceItem]
    ) -> ResearchReport:
        if self.on_step:
            self.on_step(
                {
                    "step": "synthesizing",
                    "detail": f"Synthesizing final report from {len(evidence)} sources",
                    "data": {"evidenceCount": len(evidence)},
                }
            )
        return self.provider.synthesize(question, plan, evidence)

    def verify_citations(
        self,
        report: ResearchReport,
        evidence: Sequence[EvidenceItem],
        requests: Sequence[ProviderRequest] | None = None,
    ) -> CitationVerification:
        """Verify cited docs, verbatim quotes and the no-authored-text boundary."""
        evidence_ids = {item["docId"] for item in evidence}
        cited_doc_ids: set[str] = set(
            re.findall(r"\[(KES-DOC-\d+)\]", report["rawMarkdown"])
        )
        for section in report.get("sections", []):
            for citation in section.get("citations", []):
                cited_doc_ids.add(citation)
        hallucinated_doc_ids = sorted(cited_doc_ids.difference(evidence_ids))

        body_by_id = {d["id"]: d.get("body", "") for d in load_full_documents()}
        unverified_quotes: list[str] = []
        for ref in report.get("references", []):
            quote = ref.get("quote")
            if not quote:
                continue
            doc_id = ref.get("docId")
            body = body_by_id.get(doc_id) if doc_id else None
            if body is None or quote not in body:
                unverified_quotes.append(doc_id or "<missing docId>")
        unverified_quotes = sorted(unverified_quotes)

        # A sentence of a gathered document is a source, so a model may read and copy it.
        gathered = [item.get("text", item["snippet"]) for item in evidence]
        all_requests = list(self.provider.requests if requests is None else requests)
        forbidden_text = [
            *authored_quotes(),
            *[section["content"] for section in report.get("sections", [])],
            *[ref.get("quote", "") for ref in report.get("references", [])],
        ]
        forbidden_text = [
            text
            for text in forbidden_text
            if len(text) > 0 and not any(text in source for source in gathered)
        ]
        authored_text_in_requests = False
        for request in all_requests:
            payload = json.dumps(request["payload"])
            if any(text in payload for text in forbidden_text):
                authored_text_in_requests = True
            try:
                assert_safe_request_payload(request["payload"], gathered)
            except ValueError:
                authored_text_in_requests = True

        return {
            "valid": (
                not hallucinated_doc_ids
                and not unverified_quotes
                and not authored_text_in_requests
            ),
            "citedDocIds": sorted(cited_doc_ids),
            "hallucinatedDocIds": hallucinated_doc_ids,
            "unverifiedQuotes": unverified_quotes,
            "authoredTextInRequests": authored_text_in_requests,
        }

    def compare_search(self, query: str) -> dict[str, list[SearchResult]]:
        corpus_call: ToolCall = {
            "id": "call-corpus-compare",
            "name": "corpus_search",
            "arguments": {"query": query, "limit": 5},
        }
        hosted_call: ToolCall = {
            "id": "call-hosted-compare",
            "name": "hosted_search",
            "arguments": {"query": query, "limit": 5},
        }
        return {
            "corpusResults": self.tools.execute(corpus_call).get("result") or [],
            "hostedResults": self.tools.execute(hosted_call).get("result") or [],
        }

    # region deep-research-loop
    def run(self, question: str) -> ResearchReport:
        """The complete deep research loop, executed by a real LangGraph graph."""

        def plan_step(state: ResearchState) -> dict[str, Any]:
            return {"plan": self.plan(state["question"]), "lastNode": "planStep"}

        def search_step(state: ResearchState) -> dict[str, Any]:
            queries = state.get("followUpQueries") or cast(ResearchPlan, state["plan"])["subqueries"]
            before = len(state.get("evidence", []))
            all_evidence = self.search_and_read(queries, state.get("evidence", []))
            return {
                "evidence": all_evidence[before:],
                "followUpQueries": [],
                "lastNode": "search",
            }

        def reflect_step(state: ResearchState) -> dict[str, Any]:
            reflection = self.reflect(
                state["question"], cast(ResearchPlan, state["plan"]), state.get("evidence", [])
            )
            return {
                "followUpQueries": list(reflection["followUpQueries"]),
                "isComplete": reflection["isComplete"],
                "iteration": state.get("iteration", 0) + 1,
                "lastNode": "reflect",
            }

        def synthesize_step(state: ResearchState) -> dict[str, Any]:
            return {
                "report": self.synthesize(
                    state["question"], cast(ResearchPlan, state["plan"]), state.get("evidence", [])
                ),
                "lastNode": "synthesize",
            }

        def verify_step(state: ResearchState) -> dict[str, Any]:
            verification = self.verify_citations(cast(ResearchReport, state["report"]), state.get("evidence", []))
            if not verification["valid"]:
                problems: list[str] = []
                if verification["hallucinatedDocIds"]:
                    problems.append(
                        "hallucinated document(s): "
                        + ", ".join(verification["hallucinatedDocIds"])
                    )
                if verification["unverifiedQuotes"]:
                    problems.append(
                        "quote not found in source for: "
                        + ", ".join(verification["unverifiedQuotes"])
                    )
                if verification["authoredTextInRequests"]:
                    problems.append("authored report text reached a provider request")
                raise ValueError("Citation verification failed: " + "; ".join(problems))
            return {"verification": verification, "lastNode": "verify"}

        def router(state: ResearchState) -> str:
            # Three reasons to stop: the reflection says the evidence is
            # complete, the iteration limit is reached, or there is nothing to search.
            stop = (
                state.get("isComplete", False)
                or state.get("iteration", 0) >= self.max_iterations
                or not state.get("followUpQueries")
            )
            return "synthesize" if stop else "search"

        graph = create_graph(
            ResearchState,
            {
                "planStep": plan_step,
                "search": search_step,
                "reflect": reflect_step,
                "synthesize": synthesize_step,
                "verify": verify_step,
            },
            [
                ("planStep", "search"),
                ("search", "reflect"),
                ("synthesize", "verify"),
                ("verify", END),
            ],
            conditional_edges={"reflect": router},
            checkpointer=MemoryCheckpointer(),
        )
        final_state = cast(
            ResearchState,
            graph.invoke(
                {
                    "question": question,
                    "evidence": [],
                    "followUpQueries": [],
                    "isComplete": False,
                    "iteration": 0,
                },
                config=thread_config(f"research-{len(question)}-{uuid.uuid4().hex[:8]}"),
            ),
        )
        return cast(ResearchReport, final_state["report"])

    # endregion deep-research-loop
