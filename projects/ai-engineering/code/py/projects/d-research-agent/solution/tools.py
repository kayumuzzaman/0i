"""Research Tools implementation for Project D: Deep Research Agent (Python track).

Implements search across the cached Kestrel document corpus using
shared.retrieval and compares against provider hosted search, wrapped in
safe ToolDefinitions using shared.agents.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from contracts import SearchResult

from shared.agents import ToolDefinition, ToolRegistry
from shared.retrieval import (
    RetrievalUser,
    access_predicate,
    build_corpus_index,
    embed,
    search_index,
)

DOCUMENTS_JSONL = (
    Path(__file__).resolve().parents[4]
    / "shared"
    / "kestrel"
    / "full"
    / "documents.jsonl"
)

_cached_full_docs: list[dict[str, Any]] | None = None


def load_full_documents() -> list[dict[str, Any]]:
    """Loads all 40 full documents from code/shared/kestrel/full/documents.jsonl."""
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


STOP_WORDS = {
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "by",
    "for",
    "from",
    "has",
    "he",
    "in",
    "is",
    "it",
    "its",
    "of",
    "on",
    "or",
    "that",
    "the",
    "to",
    "was",
    "were",
    "with",
}


def _readable_documents(reader: RetrievalUser) -> list[dict[str, Any]]:
    """The documents this reader may read, by Project C's rule: retrievable, same tenant
    and at least one shared access group. Filter before the scoring, so that a denied
    document is never scored, listed or fetched."""
    may_read = access_predicate(reader)
    return [
        doc
        for doc in load_full_documents()
        if doc["default_retrievable"]
        and may_read(
            {
                "id": doc["id"],
                "vector": [],
                "tenantId": doc["tenant_id"],
                "accessGroups": doc["access_groups"],
            }
        )
    ]


def create_corpus_search_tool(reader: RetrievalUser) -> ToolDefinition:
    """Searches the cached Kestrel corpus using semantic retrieval from shared.retrieval

    and keyword relevance across the documents that the reader may read.
    """
    docs = _readable_documents(reader)
    index = build_corpus_index()

    def execute_corpus_search(
        query: str, limit: float = 5
    ) -> list[SearchResult]:
        if not query or not isinstance(query, str):  # pyright: ignore[reportUnnecessaryIsInstance]
            raise TypeError('Parameter "query" must be a non-empty string')

        k = max(1, min(10, int(limit)))

        # 1. Vector similarity search via shared.retrieval
        query_vec = embed(query)
        vector_hits = search_index(index, query_vec, 15, access_predicate(reader))

        # 2. Keyword relevance scoring across title and full body
        terms = [
            t
            for t in re.sub(r"[^a-z0-9\s]", " ", query.lower()).split()
            if len(t) > 1 and t not in STOP_WORDS
        ]

        scored_docs: list[tuple[dict[str, Any], float]] = []
        for doc in docs:
            v_hit = next((h for h in vector_hits if h["id"] == doc["id"]), None)
            v_score = max(0.0, float(v_hit["score"])) if v_hit else 0.0

            kw_score = 0.0
            lower_title = doc.get("title", "").lower()
            lower_body = doc.get("body", "").lower()
            doc_id_lower = doc.get("id", "").lower()

            for term in terms:
                if term in lower_title:
                    kw_score += 6.0
                if term in lower_body:
                    kw_score += 2.0
                if doc_id_lower == term:
                    kw_score += 10.0

            total_score = v_score * 3.0 + kw_score
            scored_docs.append((doc, total_score))

        scored_docs.sort(key=lambda x: x[1], reverse=True)
        top_hits = scored_docs[:k]

        results: list[SearchResult] = []
        for doc, score in top_hits:
            clean_body = (
                re.sub(r"^#+ [^\n]+\n+", "", doc.get("body", ""))
                .replace("> SYNTHETIC FICTION:", "")
                .strip()
            )
            snippet = clean_body[:300]
            if len(clean_body) >= 300:
                snippet += "..."

            results.append(
                {
                    "id": doc["id"],
                    "title": doc.get("title", doc["id"]),
                    "snippet": snippet,
                    "score": round(score, 2),
                    "source": "corpus",
                }
            )

        return results

    return {
        "name": "corpus_search",
        "description": "Search the internal document corpus using semantic vector similarity and keyword relevance.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "Search query describing what information is needed.",
                },
                "limit": {
                    "type": "number",
                    "description": "Maximum number of search results to return (1-10).",
                },
            },
            "required": ["query"],
        },
        "execute": execute_corpus_search,
    }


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
    """Recorded hosted-search fixture keyed by exact query.

    No network call and no rewrite of the local corpus. An unrecorded query
    returns no results, so the tool can never invent a citation.
    """

    def execute_hosted_search(query: str, limit: float = 5) -> list[SearchResult]:
        k = max(1, min(10, int(limit)))
        return list(HOSTED_SEARCH_FIXTURE.get(query, []))[:k]

    return {
        "name": "hosted_search",
        "description": (
            "Recorded hosted-search fixture keyed by query; no network call and no "
            "result for an unrecorded query."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Exact recorded search query."},
                "limit": {"type": "number", "description": "Maximum results to retrieve."},
            },
            "required": ["query"],
        },
        "execute": execute_hosted_search,
    }


def create_fetch_document_tool(reader: RetrievalUser) -> ToolDefinition:
    """Fetches the full text and metadata for a specific document from the corpus. A
    document that the reader may not read is "not found", so the answer does not reveal
    that it exists."""
    docs = _readable_documents(reader)

    def execute_fetch_document(
        docId: str = "", doc_id: str = ""
    ) -> dict[str, Any]:
        target_id = docId or doc_id
        if not target_id:
            raise ValueError('Missing required parameter "docId"')

        doc = next((d for d in docs if d["id"] == target_id), None)
        if not doc:
            raise KeyError(
                f'Document with ID "{target_id}" not found in corpus'
            )

        return {
            "id": doc["id"],
            "title": doc.get("title", doc["id"]),
            "text": doc.get("body", ""),
            "tenantId": doc.get("tenant_id", ""),
            "accessGroups": doc.get("access_groups", []),
        }

    return {
        "name": "fetch_document",
        "description": "Fetch the complete full-text body and metadata of a document by its document ID.",
        "parameters": {
            "type": "object",
            "properties": {
                "docId": {
                    "type": "string",
                    "description": "The unique document ID (e.g. KES-DOC-001).",
                },
            },
            "required": ["docId"],
        },
        "execute": execute_fetch_document,
    }


def create_research_tool_registry(reader: RetrievalUser) -> ToolRegistry:
    """Creates and registers all research tools in a ToolRegistry from shared.agents. The
    reader comes from the login, never from the model's tool arguments."""
    registry = ToolRegistry()
    registry.register(create_corpus_search_tool(reader))
    registry.register(create_hosted_search_tool())
    registry.register(create_fetch_document_tool(reader))
    return registry
