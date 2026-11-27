"""Research Tools starter implementation (Python track)."""

from __future__ import annotations

from typing import Any

from contracts import SearchResult

from shared.agents import ToolDefinition, ToolRegistry


def create_corpus_search_tool() -> ToolDefinition:
    """Step 2: Implement internal corpus search using shared.retrieval."""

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


def create_hosted_search_tool() -> ToolDefinition:
    """Step 3: Implement hosted search tool."""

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


def create_fetch_document_tool() -> ToolDefinition:
    """Step 4: Implement document fetch tool."""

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


def create_research_tool_registry() -> ToolRegistry:
    registry = ToolRegistry()
    registry.register(create_corpus_search_tool())
    registry.register(create_hosted_search_tool())
    registry.register(create_fetch_document_tool())
    return registry
