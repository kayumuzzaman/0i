# pyright: reportTypedDictNotRequiredAccess=false
"""Provider interface for Project D (Python starter).

The recorded plans, reflections and reports are given: they stand in for the
model's replies, and the acceptance tests read them from this file, so leave
them as they are. EXAMPLE CONTENT: they are authored for study, and every
``quote`` is a verbatim substring of its cited Kestrel document.

Your work is the provider around them: look a topic up by its exact question,
log every request in ``requests``, and never put a report's text in a request.
"""

from __future__ import annotations

from typing import TypedDict

from contracts import (
    EvidenceItem,
    ProviderRequest,
    ReflectionResult,
    ResearchPlan,
    ResearchReport,
)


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


class RecordedResearchProvider:
    def __init__(self) -> None:
        self.requests: list[ProviderRequest] = []

    def plan(self, question: str) -> ResearchPlan:
        raise NotImplementedError("return the recorded plan")

    def reflect(
        self,
        question: str,
        plan: ResearchPlan,
        evidence: list[EvidenceItem],
    ) -> ReflectionResult:
        raise NotImplementedError("return the recorded reflection")

    def synthesize(
        self,
        question: str,
        plan: ResearchPlan,
        evidence: list[EvidenceItem],
    ) -> ResearchReport:
        raise NotImplementedError("return the recorded report")
