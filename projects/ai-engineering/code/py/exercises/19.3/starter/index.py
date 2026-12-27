# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportTypedDictNotRequiredAccess=false

"""Exercise 19.3 Starter: real index-free vs vector comparison in a graph.

TODO: implement ``vector_search``, ``compare_search_strategies`` and
``build_search_graph`` with the shared retrieval layer. ``vector_search`` embeds
the query and each document's text (not its id) and returns the top k; the report says whether each strategy found the target: grep among its
matches, vector search in its top k.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Annotated, TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from shared.graph import append_messages, last_value


class DocumentRecord(TypedDict):
    id: str
    text: str


class SearchMatch(TypedDict):
    id: str
    score: float


class ComparisonReport(TypedDict):
    # One document is labelled, so each recall is 1 (found) or 0 (missed).
    grepRecall: float
    vectorRecall: float
    exactIdentifierFound: bool
    recommendedApproach: str


class SearchState(TypedDict, total=False):
    query: Annotated[str, last_value]
    documents: Annotated[list[DocumentRecord], last_value]
    targetId: Annotated[str, last_value]
    grepMatches: Annotated[list[SearchMatch], last_value]
    vectorMatches: Annotated[list[SearchMatch], last_value]
    report: Annotated[ComparisonReport | None, last_value]
    trace: Annotated[list[str], append_messages]


def index_free_grep_search(
    query: str, documents: list[DocumentRecord]
) -> list[SearchMatch]:
    terms = [t for t in query.lower().split() if len(t) > 2]
    matches: list[SearchMatch] = []
    for doc in documents:
        text = doc["text"].lower()
        doc_id = doc["id"].lower()
        hits = 0
        for term in terms:
            if term in doc_id:
                hits += 5
            if term in text:
                hits += 1
        if hits > 0:
            matches.append({"id": doc["id"], "score": hits})
    return sorted(matches, key=lambda m: m["score"], reverse=True)


def vector_search(
    query: str, documents: list[DocumentRecord], k: int = 1
) -> list[SearchMatch]:
    raise NotImplementedError("TODO: implement vector_search in the starter")


def compare_search_strategies(
    query: str, documents: list[DocumentRecord], target_id: str, k: int = 1
) -> ComparisonReport:
    raise NotImplementedError("TODO: implement compare_search_strategies in the starter")


def build_search_graph():
    raise NotImplementedError("TODO: implement build_search_graph in the starter")


def run_comparison(
    query: str, documents: list[DocumentRecord], target_id: str
) -> ComparisonReport:
    raise NotImplementedError("TODO: implement run_comparison in the starter")
