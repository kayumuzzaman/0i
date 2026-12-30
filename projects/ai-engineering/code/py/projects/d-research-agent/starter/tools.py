"""Research Tools starter implementation (Python track)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from contracts import SearchResult

from shared.agents import ToolDefinition, ToolRegistry
from shared.retrieval import RetrievalUser

DOCUMENTS_JSONL = (
    Path(__file__).resolve().parents[4]
    / "shared"
    / "kestrel"
    / "full"
    / "documents.jsonl"
)

_cached_full_docs: list[dict[str, Any]] | None = None


def load_full_documents() -> list[dict[str, Any]]:
    """All 40 full documents. Given: filter them by the reader before you use them."""
    global _cached_full_docs
    if _cached_full_docs is not None:
        return _cached_full_docs

    docs: list[dict[str, Any]] = []
    if DOCUMENTS_JSONL.exists():
        for line in DOCUMENTS_JSONL.read_text(encoding="utf-8").splitlines():
            line_str = line.strip()
            if not line_str or line_str.startswith("#"):
                continue
            try:
                docs.append(json.loads(line_str))
            except (json.JSONDecodeError, ValueError):
                continue

    _cached_full_docs = docs
    return docs


def create_corpus_search_tool(reader: RetrievalUser) -> ToolDefinition:
    """Step 2: Implement internal corpus search using shared.retrieval. Score only the
    documents that the reader may read (Project C's rule; see access_predicate)."""

    def execute_corpus_search(
        query: str, limit: float = 5
    ) -> list[SearchResult]:
        raise NotImplementedError(
            "Not implemented: Step 2: Implement corpus_search tool"
        )

    return {
        "name": "corpus_search",
        "description": "Search the internal document corpus.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "limit": {"type": "number"},
            },
            "required": ["query"],
        },
        "execute": execute_corpus_search,
    }


#: Recorded web-shaped results, keyed by the exact query. Given.
HOSTED_SEARCH_FIXTURE: dict[str, list[SearchResult]] = {
    "Platform service map and service ownership": [
        {
            "id": "WEB-001",
            "title": "[Web] Public guide to service ownership patterns",
            "snippet": (
                "Generic industry guidance on mapping service ownership and ingress "
                "responsibilities."
            ),
            "score": 0.71,
            "source": "hosted",
        }
    ],
    "Incident commander closing criteria and update cadence": [
        {
            "id": "WEB-002",
            "title": "[Web] Public incident response playbook",
            "snippet": "Generic advice on update cadence and closure criteria.",
            "score": 0.68,
            "source": "hosted",
        }
    ],
    "Relay webhook delivery contract and retry policy": [
        {
            "id": "WEB-003",
            "title": "[Web] Public webhook retry patterns",
            "snippet": "Generic discussion of exponential backoff and dead-letter queues.",
            "score": 0.73,
            "source": "hosted",
        }
    ],
    "Platform retrieval authorization rules": [
        {
            "id": "WEB-004",
            "title": "[Web] Public guide to pre-filtering access control",
            "snippet": "Generic patterns for tenant and group based access filtering.",
            "score": 0.7,
            "source": "hosted",
        }
    ],
    "Platform deletion cascade policy": [
        {
            "id": "WEB-005",
            "title": "[Web] Public data deletion guidance",
            "snippet": "Generic guidance on tombstones and deletion ledgers.",
            "score": 0.66,
            "source": "hosted",
        }
    ],
    "Platform data policy and residency": [
        {
            "id": "WEB-006",
            "title": "[Web] Public data residency overview",
            "snippet": "Generic discussion of regional routing and retention modes.",
            "score": 0.64,
            "source": "hosted",
        }
    ],
    "platform incident response protocols": [
        {
            "id": "WEB-007",
            "title": "[Web] Public incident response overview",
            "snippet": (
                "Generic industry overview of incident response protocols and escalation."
            ),
            "score": 0.7,
            "source": "hosted",
        }
    ],
}


def create_hosted_search_tool() -> ToolDefinition:
    """Step 3: Implement the hosted search tool over HOSTED_SEARCH_FIXTURE. An
    unrecorded query returns no results."""

    def execute_hosted_search(
        query: str, limit: float = 5
    ) -> list[SearchResult]:
        raise NotImplementedError(
            "Not implemented: Step 3: Implement hosted_search tool"
        )

    return {
        "name": "hosted_search",
        "description": "Provider hosted web search.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "limit": {"type": "number"},
            },
            "required": ["query"],
        },
        "execute": execute_hosted_search,
    }


def create_fetch_document_tool(reader: RetrievalUser) -> ToolDefinition:
    """Step 4: Implement document fetch tool. A document that the reader may not read is
    "not found", like one that does not exist."""

    def execute_fetch_document(
        docId: str = "", doc_id: str = ""
    ) -> dict[str, Any]:
        raise NotImplementedError(
            "Not implemented: Step 4: Implement fetch_document tool"
        )

    return {
        "name": "fetch_document",
        "description": "Fetch document text by ID.",
        "parameters": {
            "type": "object",
            "properties": {
                "docId": {"type": "string"},
            },
            "required": ["docId"],
        },
        "execute": execute_fetch_document,
    }


def create_research_tool_registry(reader: RetrievalUser) -> ToolRegistry:
    registry = ToolRegistry()
    registry.register(create_corpus_search_tool(reader))
    registry.register(create_hosted_search_tool())
    registry.register(create_fetch_document_tool(reader))
    return registry
