# pyright: reportTypedDictNotRequiredAccess=false, reportUnknownVariableType=false, reportUnknownArgumentType=false

"""Provider seam for Project D: Deep Research Agent (Python track).

All reasoning is a RECORDED FIXTURE keyed by the exact question. There is no
keyword matching and no network call. Every request is recorded so tests can
prove neither gold answers nor authored quotes enter a model input. The seam
refuses a request whose payload carries authored report text.

EXAMPLE CONTENT: plans, reflections and reports are authored for study; every
quote is a verbatim substring of its cited Kestrel document and the verifier in
agent.py enforces that.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from typing import Any, Literal, TypedDict, cast

from contracts import (
    EvidenceItem,
    ProviderRequest,
    ReflectionResult,
    ReportSection,
    ResearchPlan,
    ResearchReport,
)

from shared.live import LiveProvider, live_provider, parse_json_reply


class RecordedTopic(TypedDict):
    question: str
    plan: ResearchPlan
    firstReflection: ReflectionResult
    finalReflection: ReflectionResult
    requiredDocId: str
    report: ResearchReport


RECORDED_TOPICS: list[RecordedTopic] = [
    {
        "question": (
            "Analyze the Kestrel platform incident response procedures and webhook"
            " reliability architecture"
        ),
        "plan": {
            "question": (
                "Analyze the Kestrel platform incident response procedures and webhook"
                " reliability architecture"
            ),
            "subqueries": [
                "Platform service map and service ownership",
                "Incident commander closing criteria and update cadence",
            ],
            "strategy": (
                "Map core service responsibilities across Atlas, Relay, and Finch, evaluate "
                "incident severity protocols, and inspect webhook delivery contracts."
            ),
        },
        "firstReflection": {
            "isComplete": False,
            "gaps": [
                "Missing specific retry intervals and delivery queue draining guarantees for Relay webhooks"
            ],
            "followUpQueries": ["Relay webhook delivery contract and retry policy"],
            "critique": (
                "Platform service topology and incident triage rules gathered, but webhook "
                "retry guarantees remain incomplete."
            ),
        },
        "finalReflection": {
            "isComplete": True,
            "gaps": [],
            "followUpQueries": [],
            "critique": (
                "Comprehensive evidence collected covering service ownership, incident "
                "command lifecycle, and webhook retry contracts."
            ),
        },
        "requiredDocId": "KES-DOC-005",
        "report": {
            "question": (
                "Analyze the Kestrel platform incident response procedures and webhook"
                " reliability architecture"
            ),
            "title": (
                "Kestrel Platform Architecture: Incident Response and Webhook Reliability"
            ),
            "summary": (
                "An investigation into Kestrel's platform service topology, incident "
                "management protocols, and webhook delivery guarantees."
            ),
            "sections": [
                {
                    "title": "Platform Service Boundaries and Architecture",
                    "content": (
                        "Kestrel's platform core comprises Atlas (handling API ingress), Relay "
                        "(managing outbound webhooks), and Finch (building document indices) "
                        "[KES-DOC-001]. The primary database serves as the ultimate authority "
                        "for permissions, while search indices remain purely derived views."
                    ),
                    "citations": ["KES-DOC-001"],
                },
                {
                    "title": "Incident Commander Roles and Cadence",
                    "content": (
                        "During an active severity-one incident, support must broadcast updates "
                        "every 15 minutes, regardless of new findings [KES-DOC-002]. Closure "
                        "requires the owning service to pass health checks and affected queues "
                        "to drain for two consecutive inspection intervals."
                    ),
                    "citations": ["KES-DOC-002"],
                },
                {
                    "title": "Webhook Delivery Reliability and Queue Draining",
                    "content": (
                        "Relay makes at most five delivery attempts over 24 hours before moving "
                        "an event to the dead-letter queue, and deduplicates on tenant ID and "
                        "event ID [KES-DOC-005]. During dependency disruptions, triage engineers "
                        "must confirm queue health directly rather than inferring state from "
                        "upstream API status."
                    ),
                    "citations": ["KES-DOC-005"],
                },
                {
                    "title": "Search Tool Methodology Comparison",
                    "content": (
                        "Corpus search accurately isolated internal architectural contracts with "
                        "zero external data exposure. In contrast, hosted web search surface "
                        "generic industry webhook patterns without capturing Kestrel-specific "
                        "operational invariants."
                    ),
                    "citations": ["KES-DOC-001", "KES-DOC-005"],
                },
            ],
            "references": [
                {
                    "docId": "KES-DOC-001",
                    "title": "Platform service map",
                    "quote": (
                        "Relay delivers webhooks; Atlas accepts API traffic and Finch builds "
                        "the document index."
                    ),
                },
                {
                    "docId": "KES-DOC-002",
                    "title": "On-call handoff and incident roles",
                    "quote": (
                        "Support posts a severity-one incident update every 15 minutes, even "
                        "when there is no new finding."
                    ),
                },
                {
                    "docId": "KES-DOC-005",
                    "title": "Relay webhook delivery contract",
                    "quote": (
                        "Relay makes at most five delivery attempts over 24 hours before moving "
                        "an event to the dead-letter queue."
                    ),
                },
            ],
            "sourcesUsed": ["KES-DOC-001", "KES-DOC-002", "KES-DOC-005"],
            "rawMarkdown": "",
        },
    },
    {
        "question": (
            "Compare document permission authorities between Atlas, Finch, and the primary"
            " database"
        ),
        "plan": {
            "question": (
                "Compare document permission authorities between Atlas, Finch, and the primary"
                " database"
            ),
            "subqueries": [
                "Platform service map and database authority",
                "Platform retrieval authorization rules",
            ],
            "strategy": (
                "Trace document access enforcement points across ingress APIs, vector index "
                "retrieval, and database authorities."
            ),
        },
        "firstReflection": {
            "isComplete": False,
            "gaps": ["Need retrieval authorization contract details"],
            "followUpQueries": ["Platform retrieval authorization"],
            "critique": "Service map located; checking retrieval authorization layer.",
        },
        "finalReflection": {
            "isComplete": True,
            "gaps": [],
            "followUpQueries": [],
            "critique": (
                "Clear consensus that the database holds canonical permissions authority."
            ),
        },
        "requiredDocId": "KES-DOC-008",
        "report": {
            "question": (
                "Compare document permission authorities between Atlas, Finch, and the primary"
                " database"
            ),
            "title": "Document Permission Authority in Kestrel Architecture",
            "summary": (
                "Analysis of authorization boundaries across storage, indexing, and serving tiers."
            ),
            "sections": [
                {
                    "title": "The Authority Hierarchy",
                    "content": (
                        "The primary database is the sole authority for document permissions "
                        "[KES-DOC-001]. The Finch index is merely a derived view and must never "
                        "act as an independent permission decision point."
                    ),
                    "citations": ["KES-DOC-001"],
                },
                {
                    "title": "Retrieval-Time Access Filtering",
                    "content": (
                        "Platform retrieval enforces pre-scoring access filters at query time to "
                        "ensure unauthorized documents are never scored or transferred into "
                        "language model contexts [KES-DOC-008]."
                    ),
                    "citations": ["KES-DOC-008"],
                },
            ],
            "references": [
                {
                    "docId": "KES-DOC-001",
                    "title": "Platform service map",
                    "quote": (
                        "The primary database is the authority for document permissions, not the"
                        " search index."
                    ),
                },
                {
                    "docId": "KES-DOC-008",
                    "title": "Platform retrieval authorization",
                    "quote": (
                        "A reader must have the same tenant ID and at least one matching access "
                        "group; missing identity or empty document groups deny access."
                    ),
                },
            ],
            "sourcesUsed": ["KES-DOC-001", "KES-DOC-008"],
            "rawMarkdown": "",
        },
    },
    {
        "question": "Evaluate tenant isolation and data deletion policies across Kestrel",
        "plan": {
            "question": "Evaluate tenant isolation and data deletion policies across Kestrel",
            "subqueries": [
                "Platform deletion cascade policy",
                "Platform data policy and residency",
            ],
            "strategy": "Examine tenant boundaries and deletion cascades.",
        },
        "firstReflection": {
            "isComplete": True,
            "gaps": [],
            "followUpQueries": [],
            "critique": (
                "Policies gathered for tenant data residency and deletion cascades."
            ),
        },
        "finalReflection": {
            "isComplete": True,
            "gaps": [],
            "followUpQueries": [],
            "critique": "Sufficient evidence for deletion and residency compliance.",
        },
        "requiredDocId": "KES-DOC-011",
        "report": {
            "question": "Evaluate tenant isolation and data deletion policies across Kestrel",
            "title": "Tenant Isolation and Data Deletion Policies",
            "summary": (
                "Evaluation of multi-tenant isolation and automated deletion guarantees."
            ),
            "sections": [
                {
                    "title": "Deletion Cascade Requirements",
                    "content": (
                        "A tenant deletion must delete or tombstone the subject's primary records, "
                        "vectors, answer caches, memory, traces, evaluation copies and training "
                        "exports, and each registered store must acknowledge the deletion ledger "
                        "entry [KES-DOC-011]."
                    ),
                    "citations": ["KES-DOC-011"],
                },
                {
                    "title": "Data Residency and Provider Routing",
                    "content": (
                        "Platform uses local-only model endpoints by default, and any external-provider "
                        "fallback must preserve the allowed region, retention mode and data-use "
                        "permissions or fail closed [KES-DOC-012]."
                    ),
                    "citations": ["KES-DOC-012"],
                },
            ],
            "references": [
                {
                    "docId": "KES-DOC-011",
                    "title": "Platform deletion cascade",
                    "quote": (
                        "Delete or tombstone the subject's primary records, vectors, answer caches,"
                        " memory, traces, evaluation copies and training exports."
                    ),
                },
                {
                    "docId": "KES-DOC-012",
                    "title": "Platform data policy and residency",
                    "quote": (
                        "Use local-only endpoints by default; external providers require an explicit"
                        " tenant policy approval."
                    ),
                },
            ],
            "sourcesUsed": ["KES-DOC-011", "KES-DOC-012"],
            "rawMarkdown": "",
        },
    },
]


def authored_quotes() -> list[str]:
    return [
        ref["quote"]
        for topic in RECORDED_TOPICS
        for ref in topic["report"]["references"]
        if ref.get("quote")
    ]


FORBIDDEN_KEYS = {
    "reference_answer",
    "referenceAnswer",
    "relevant_doc_ids",
    "relevantDocIds",
    "gold",
    "split",
    "quote",
    "rawMarkdown",
}


def assert_safe_request_payload(payload: dict[str, Any], gathered: Sequence[str] = ()) -> None:
    """Fail closed if a request payload would carry authored report text.

    A quote that stands in one of the ``gathered`` documents came from there.
    """
    serialized = json.dumps(payload)
    for quote in authored_quotes():
        if quote in serialized and not any(quote in source for source in gathered):
            raise ValueError("Authored quote leaked into a provider request payload")

    def walk(value: object) -> None:
        if isinstance(value, dict):
            for key, child in value.items():
                if str(key) in FORBIDDEN_KEYS:
                    raise ValueError(f'Forbidden field "{key}" in provider request')
                walk(child)
        elif isinstance(value, list):
            for child in value:
                walk(child)

    walk(payload)


class RecordedResearchProvider:
    """Deterministic offline provider replaying recorded research reasoning."""

    def __init__(self) -> None:
        self.requests: list[ProviderRequest] = []

    def _find_topic(self, question: str) -> RecordedTopic:
        for topic in RECORDED_TOPICS:
            if topic["question"] == question:
                return topic
        raise ValueError(f'No recorded research topic found for question: "{question}"')

    def _record(self, kind: Literal["plan", "reflect", "synthesize"], payload: dict[str, Any]) -> None:
        assert_safe_request_payload(payload)
        from datetime import UTC, datetime

        self.requests.append(
            {
                "type": kind,
                "payload": payload,
                "timestamp": datetime.now(UTC).isoformat(),
            }
        )

    def plan(self, question: str) -> ResearchPlan:
        self._record("plan", {"question": question})
        topic = self._find_topic(question)
        return {
            "question": question,
            "subqueries": list(topic["plan"]["subqueries"]),
            "strategy": topic["plan"]["strategy"],
        }

    def reflect(
        self, question: str, plan: ResearchPlan, evidence: list[EvidenceItem]
    ) -> ReflectionResult:
        self._record(
            "reflect",
            {
                "question": question,
                "subqueries": plan["subqueries"],
                "evidenceCount": len(evidence),
                "evidenceDocIds": [item["docId"] for item in evidence],
            },
        )
        topic = self._find_topic(question)
        has_required = any(item["docId"] == topic["requiredDocId"] for item in evidence)
        if not has_required and topic["firstReflection"]["followUpQueries"]:
            return cast(ReflectionResult, dict(topic["firstReflection"]))
        return cast(ReflectionResult, dict(topic["finalReflection"]))

    def synthesize(
        self, question: str, plan: ResearchPlan, evidence: list[EvidenceItem]
    ) -> ResearchReport:
        self._record(
            "synthesize",
            {
                "question": question,
                "planStrategy": plan["strategy"],
                "evidenceCount": len(evidence),
                "evidenceDocIds": [item["docId"] for item in evidence],
            },
        )
        base = self._find_topic(question)["report"]
        lines: list[str] = [
            f"# {base['title']}",
            "",
            f"> **Research Question:** {question}",
            "",
            "## Executive Summary",
            base["summary"],
            "",
        ]
        for section in base["sections"]:
            lines.extend([f"## {section['title']}", section["content"], ""])
        lines.append("## References")
        lines.append("")
        for ref in base["references"]:
            quote = f' — "{ref["quote"]}"' if ref.get("quote") else ""
            lines.append(f"- **[{ref['docId']}]** *{ref['title']}*{quote}")
        return {**base, "question": question, "rawMarkdown": "\n".join(lines)}


# ---------------------------------------------------------------------------
# Live mode (LIVE=1): a local model plans, reflects and writes the report.
# ---------------------------------------------------------------------------

_STRINGS: dict[str, Any] = {"type": "array", "items": {"type": "string"}}

PLAN_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["subqueries", "strategy"],
    "properties": {"subqueries": _STRINGS, "strategy": {"type": "string"}},
}
REFLECT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["isComplete", "gaps", "followUpQueries", "critique"],
    "properties": {
        "isComplete": {"type": "boolean"},
        "gaps": _STRINGS,
        "followUpQueries": _STRINGS,
        "critique": {"type": "string"},
    },
}
REPORT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["title", "summary", "sections"],
    "properties": {
        "title": {"type": "string"},
        "summary": {"type": "string"},
        "sections": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["title", "content", "citations"],
                "properties": {
                    "title": {"type": "string"},
                    "content": {"type": "string"},
                    "citations": _STRINGS,
                },
            },
        },
    },
}


def _evidence_text(evidence: list[EvidenceItem]) -> str:
    return "\n".join(f"[{e['docId']}] {e['title']}: {e.get('text', e['snippet'])}" for e in evidence)


def _strings(value: Any) -> list[str]:
    return [str(v) for v in value] if isinstance(value, list) else []


class LiveResearchProvider:
    """The research provider over a local model (``LIVE=1``, ``shared.live``).

    Each step asks for JSON with a schema and parses it; a reply that does not
    parse raises, naming the step. The report's references are built from the
    evidence the agent gathered, never from the model's say-so, and carry no
    quote, so ``verify_citations`` still catches a cited id that was never
    gathered.
    """

    def __init__(self, live: LiveProvider) -> None:
        self.live = live
        self.requests: list[ProviderRequest] = []

    def _ask(self, kind: Literal["plan", "reflect", "synthesize"], system: str, prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
        from datetime import UTC, datetime

        self.requests.append(
            {"type": kind, "payload": {"prompt": prompt}, "timestamp": datetime.now(UTC).isoformat()}
        )
        result = self.live.chat(
            [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
            {"structuredOutput": {"name": kind, "schema": schema}},
        )
        data = parse_json_reply(result["text"])
        if not isinstance(data, dict):
            raise TypeError(f"the live model's {kind} answer is not a JSON object")
        return cast(dict[str, Any], data)

    def plan(self, question: str) -> ResearchPlan:
        data = self._ask(
            "plan",
            "You plan research. Split the question into two to four search queries.",
            question,
            PLAN_SCHEMA,
        )
        return {
            "question": question,
            "subqueries": _strings(data.get("subqueries"))[:4] or [question],
            "strategy": str(data.get("strategy", "")),
        }

    def reflect(
        self, question: str, plan: ResearchPlan, evidence: list[EvidenceItem]
    ) -> ReflectionResult:
        data = self._ask(
            "reflect",
            "You check research for gaps. Say whether the evidence answers the question; "
            "if not, give up to two follow-up search queries.",
            f"Question: {question}\n\nEvidence:\n{_evidence_text(evidence)}",
            REFLECT_SCHEMA,
        )
        return {
            "isComplete": bool(data.get("isComplete")),
            "gaps": _strings(data.get("gaps")),
            "followUpQueries": _strings(data.get("followUpQueries"))[:2],
            "critique": str(data.get("critique", "")),
        }

    def synthesize(
        self, question: str, plan: ResearchPlan, evidence: list[EvidenceItem]
    ) -> ResearchReport:
        data = self._ask(
            "synthesize",
            "You write a short research report from the evidence only. Cite evidence by "
            "its id in square brackets, such as KES-DOC-001.",
            f"Question: {question}\n\nEvidence:\n{_evidence_text(evidence)}",
            REPORT_SCHEMA,
        )
        raw_sections = cast(list[Any], data.get("sections") or [])
        sections: list[ReportSection] = [
            {
                "title": str(section.get("title", "")),
                "content": str(section.get("content", "")),
                "citations": _strings(section.get("citations")),
            }
            for section in (cast(dict[str, Any], x) for x in raw_sections if isinstance(x, dict))
        ]
        cited = {c for section in sections for c in section["citations"]}
        titles = {e["docId"]: e["title"] for e in evidence}
        references = [{"docId": d, "title": titles.get(d, "(not gathered)")} for d in sorted(cited)]
        title = str(data.get("title", question))
        summary = str(data.get("summary", ""))
        lines = [f"# {title}", "", f"> **Research Question:** {question}", "", "## Executive Summary", summary, ""]
        for section in sections:
            lines.extend([f"## {section['title']}", section["content"], ""])
        lines.extend(["## References", ""])
        lines.extend(f"- **[{r['docId']}]** *{r['title']}*" for r in references)
        return cast(
            ResearchReport,
            {
                "question": question,
                "title": title,
                "summary": summary,
                "sections": sections,
                "references": references,
                "sourcesUsed": sorted(cited & set(titles)),
                "rawMarkdown": "\n".join(lines),
            },
        )


def research_provider_from_env() -> RecordedResearchProvider | LiveResearchProvider:
    """Offline: the recorded provider. With ``LIVE=1``: a local model (``shared.live``)."""
    live = live_provider()
    return RecordedResearchProvider() if live is None else LiveResearchProvider(live)
