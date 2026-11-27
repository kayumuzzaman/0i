#!/usr/bin/env python3
"""
Precompute script for Chapter 13: Vector databases.

Writes the data the HNSW step-through playground needs, and the numbers the
chapter quotes. Everything is produced by the book's **shared retrieval layer**
(`code/py/shared/retrieval/`) and by the shared metrics module
(`code/py/shared/metrics/`), so the playground, the code examples and the
page all quote one set of numbers (M5 ruling R32).

## Offline, always

Nothing here downloads a model, calls an API or touches the network. The
embedding is a **lookup over the corpus's own precomputed vectors**, not a
model running in-process (R26), and the vectors are shipped as data in
`code/shared/retrieval/corpus.json`.

## The outputs

- `assets/data/chapter13-hnsw-graph.js` — the HNSW graph over the shipped
  corpus: the layers, the links and the documents' labels.
- `assets/data/chapter13-hnsw-walks.js` — the walk, layer by layer, for
  every demo query, so the playground steps through a walk the code produced.

Run it with:

    uv run --project tools python tools/precompute/hnsw-index.py
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).parent.parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "code" / "py"))

from shared.metrics.metrics import mean_reciprocal_rank, recall_at_k  # noqa: E402
from shared.retrieval import (  # noqa: E402
    build_corpus_index,
    build_hnsw,
    hnsw_search,
    load_corpus,
    search_hnsw,
    search_index,
)

sys.path.insert(0, str(Path(__file__).parent))
from common import CHECKED, emit_js, guard_live  # noqa: E402

ASSETS_DATA = REPO_ROOT / "assets" / "data"

#: The script that generated the files, named in the header of each.
SCRIPT = "hnsw-index.py"

#: The demo queries the playground steps through. Every one of them is a
#: real question from the corpus's own question set, and each one names the
#: document that answers it.
QUERIES = [
    {
        "id": "KES-QUESTION-001",
        "text": "Which platform service delivers webhooks?",
        "expected": "KES-DOC-001",
    },
    {
        "id": "KES-QUESTION-033",
        "text": "How long is a Kestrel export download link valid?",
        "expected": "KES-DOC-017",
    },
    {
        "id": "KES-QUESTION-011",
        "text": "How long does Atlas retain an idempotency result?",
        "expected": "KES-DOC-006",
    },
    {
        "id": "KES-QUESTION-053",
        "text": "When does a Commerce credit need two reviewers?",
        "expected": "KES-DOC-028",
    },
    {
        "id": "KES-QUESTION-059",
        "text": "What watermark identifies Mosaic report freshness?",
        "expected": "KES-DOC-031",
    },
    {
        "id": "KES-QUESTION-049",
        "text": "Which Commerce service records monetary movements?",
        "expected": "KES-DOC-026",
    },
]


def build_graph_data() -> dict[str, Any]:
    """The HNSW graph over the shipped corpus, as the playground draws it."""
    corpus = load_corpus()
    index = build_corpus_index()
    graph = build_hnsw(index["vectors"], index["ids"])

    # How many documents live on each layer, and which ones.
    members: dict[int, list[str]] = {}
    for entry_id in index["ids"]:
        level = int(graph["levels_of"][entry_id])
        members.setdefault(level, []).append(entry_id)

    documents = [
        {
            "id": document["id"],
            "title": document["title"],
            "level": int(graph["levels_of"][document["id"]]),
        }
        for document in corpus["documents"]
    ]

    return {
        "provenance": (
            "EXAMPLE: the shipped Kestrel corpus with its precomputed vectors. "
            "The graph is built by code/py/labs/13/hnsw.py, and the vectors "
            "come from code/shared/retrieval/corpus.json. No model runs and "
            "no network call is made."
        ),
        "checked": CHECKED,
        "dimensions": int(corpus["dimensions"]),
        "levels": int(graph["levels"]),
        "documentCount": len(index["ids"]),
        "documents": documents,
        "layers": [
            {
                "level": level,
                "count": len(members.get(level, [])),
                "members": members.get(level, []),
            }
            for level in sorted(members.keys(), reverse=True)
        ],
        "links": [
            {
                "from": entry_id,
                "level": int(level),
                "to": list(neighbours),
            }
            for entry_id, by_layer in graph["neighbours"].items()
            for level, neighbours in by_layer.items()
        ],
    }


def build_walk_data() -> dict[str, Any]:
    """The walk, layer by layer, for every demo query."""
    corpus = load_corpus()
    index = build_corpus_index()
    graph = build_hnsw(index["vectors"], index["ids"])

    walks = []
    for query in QUERIES:
        question = next(
            entry
            for entry in corpus["questions"]
            if entry["id"] == query["id"]
        )
        trace = search_hnsw(graph, question["vector"], 5)
        exact = search_index(index, question["vector"], 5)
        walks.append(
            {
                "id": query["id"],
                "text": query["text"],
                "expected": query["expected"],
                "steps": [
                    {
                        "layer": int(step["layer"]),
                        "entry": step["entry"],
                        "visited": list(step["visited"]),
                        "best": step["best"],
                    }
                    for step in trace["steps"]
                ],
                "hits": [
                    {"id": hit["id"], "score": round(float(hit["score"]), 6)}
                    for hit in trace["hits"]
                ],
                "exact": [str(hit["id"]) for hit in exact],
                "agrees": [hit["id"] for hit in trace["hits"]]
                == [hit["id"] for hit in exact],
            }
        )

    return {
        "provenance": (
            "EXAMPLE: the walks the book's own HNSW code produced on the "
            "shipped Kestrel corpus. Nothing here is typed by hand."
        ),
        "checked": CHECKED,
        "walks": walks,
    }


def build_metrics_data() -> dict[str, Any]:
    """The retrieval numbers the chapter quotes, measured on the test split."""
    corpus = load_corpus()
    index = build_corpus_index()
    graph = build_hnsw(index["vectors"], index["ids"])

    test_split = [
        question for question in corpus["questions"] if question["split"] == "test"
    ]

    def measure(rankings: list[dict[str, Any]]) -> dict[str, float]:
        return {
            "recallAtK": round(recall_at_k(rankings, 5), 6),
            "meanReciprocalRank": round(mean_reciprocal_rank(rankings), 6),
        }

    dense = [
        {
            "ranked": [
                str(hit["id"]) for hit in search_index(index, question["vector"], 5)
            ],
            "relevant": list(question["relevantDocIds"]),
        }
        for question in test_split
    ]
    approximate = [
        {
            "ranked": [
                str(hit["id"])
                for hit in hnsw_search(graph, question["vector"], 5)
            ],
            "relevant": list(question["relevantDocIds"]),
        }
        for question in test_split
    ]

    dense_metrics = measure(dense)
    approximate_metrics = measure(approximate)

    return {
        "provenance": (
            "EXAMPLE: the shared metrics module, measured on the held-out "
            "test split of the shipped Kestrel questions."
        ),
        "checked": CHECKED,
        "k": 5,
        "testQuestions": len(test_split),
        "dense": dense_metrics,
        "hnsw": approximate_metrics,
        "change": {
            "recallAtK": round(
                approximate_metrics["recallAtK"] - dense_metrics["recallAtK"], 6
            ),
            "meanReciprocalRank": round(
                approximate_metrics["meanReciprocalRank"]
                - dense_metrics["meanReciprocalRank"],
                6,
            ),
        },
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="write nothing; fail if the files on disk differ",
    )
    args = parser.parse_args()
    guard_live(SCRIPT)

    outputs = {
        ASSETS_DATA / "chapter13-hnsw-graph.js": (
            "CH13_HNSW_GRAPH",
            "the HNSW graph over the shipped Kestrel corpus",
            build_graph_data(),
        ),
        ASSETS_DATA / "chapter13-hnsw-walks.js": (
            "CH13_HNSW_WALKS",
            "the layer-by-layer HNSW walks for the demo queries",
            build_walk_data(),
        ),
        ASSETS_DATA / "chapter13-retrieval-metrics.js": (
            "CH13_RETRIEVAL_METRICS",
            "the retrieval numbers the chapter quotes, on the held-out split",
            build_metrics_data(),
        ),
    }

    stale = 0
    for path, (variable, description, data) in outputs.items():
        text = emit_js(variable, data, description, SCRIPT)
        if args.check:
            current = path.read_text(encoding="utf-8") if path.is_file() else ""
            if current != text:
                stale += 1
                print(f"  stale: {path.relative_to(REPO_ROOT)}")
        else:
            path.write_text(text, encoding="utf-8")
            print(f"  wrote {path.relative_to(REPO_ROOT)}")
    if args.check:
        if stale:
            print(f"{stale} file(s) differ from the generated output")
            return 1
        print("the playground data matches the generated output")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
