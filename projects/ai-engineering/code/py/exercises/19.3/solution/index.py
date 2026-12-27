# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportTypedDictNotRequiredAccess=false, reportUnknownLambdaType=false

"""Exercise 19.3: index-free vs vector search on a REAL LangGraph graph.

Both strategies are genuinely executed: grep scans the caller's documents;
vector search embeds with the shared retrieval layer and ranks by cosine
similarity. The report says whether each strategy found the labelled target: grep
among the documents that match, vector search in its top k. A vector search has a
score for every document, so without a k it would always "find" the target.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path
from typing import Annotated, Any, TypedDict

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from shared.graph import END, append_messages, create_graph, last_value
from shared.retrieval import cosineSimilarity, embed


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
            matches.append(SearchMatch(id=doc["id"], score=float(hits)))
    return sorted(matches, key=lambda m: m["score"], reverse=True)


def vector_search(
    query: str, documents: list[DocumentRecord], k: int = 1
) -> list[SearchMatch]:
    # Only the document's text is embedded. Its id is metadata, which is what
    # grep is for: a hashed bag of words of "KES-DOC-002" shares no word with
    # any document's text, so it scores 0 against all of them and the top k is
    # no answer at all.
    query_vector = embed(query)
    matches = [
        SearchMatch(
            id=doc["id"],
            score=cosineSimilarity(query_vector, embed(doc["text"])),
        )
        for doc in documents
    ]
    return sorted(matches, key=lambda m: m["score"], reverse=True)[:k]


def compare_search_strategies(
    query: str, documents: list[DocumentRecord], target_id: str, k: int = 1
) -> ComparisonReport:
    grep_matches = index_free_grep_search(query, documents)
    vector_matches = vector_search(query, documents, k)
    found_grep = any(m["id"] == target_id for m in grep_matches)
    found_vector = any(m["id"] == target_id for m in vector_matches)
    exact_id = bool(re.match(r"^[A-Z]{3}-[A-Z0-9-]+$", query.strip(), re.IGNORECASE))

    if found_grep and not found_vector:
        approach = "grep"
    elif found_vector and not found_grep:
        approach = "vector"
    elif exact_id:
        approach = "grep"
    else:
        approach = "hybrid"

    return {
        "grepRecall": 1.0 if found_grep else 0.0,
        "vectorRecall": 1.0 if found_vector else 0.0,
        "exactIdentifierFound": found_grep,
        "recommendedApproach": approach,
    }


def build_search_graph():
    return create_graph(
        SearchState,
        {
            "grep": lambda s: {
                "grepMatches": index_free_grep_search(s["query"], s["documents"]),
                "trace": ["grep"],
            },
            "vector": lambda s: {
                "vectorMatches": vector_search(s["query"], s["documents"]),
                "trace": ["vector"],
            },
            "compare": lambda s: {
                "report": compare_search_strategies(
                    s["query"], s["documents"], s["targetId"]
                ),
                "trace": ["compare"],
            },
        },
        [("grep", "vector"), ("vector", "compare"), ("compare", END)],
        entry="grep",
    )


def run_comparison(
    query: str, documents: list[DocumentRecord], target_id: str
) -> ComparisonReport:
    out: Any = build_search_graph().invoke(
        {"query": query, "documents": list(documents), "targetId": target_id, "trace": []}
    )
    return out["report"]
