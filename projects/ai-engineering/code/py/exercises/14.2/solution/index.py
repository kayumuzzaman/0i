"""Exercise 14.2's solution. See ``exercises/14.2/starter/index.py`` for the contract."""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any, TypedDict

from shared.metrics import RetrievalMetrics, retrievalMetrics
from shared.retrieval import cosineSimilarity

FIXTURE = Path(__file__).resolve().parents[1] / "fixture" / "models.json"


class ModelResult(TypedDict):
    id: str
    label: str
    dims: int
    pricePerMillionTokens: float
    latencyMs: float
    metrics: RetrievalMetrics


def _load_fixture() -> dict[str, Any]:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


FIXTURE_DATA: dict[str, Any] = _load_fixture()
PROVENANCE: str = FIXTURE_DATA["provenance"]
QUESTIONS: list[dict[str, Any]] = FIXTURE_DATA["questions"]
MODELS: list[dict[str, Any]] = FIXTURE_DATA["models"]
DEFAULT_K = 5


def compare_models(k: int = DEFAULT_K) -> list[ModelResult]:
    results: list[ModelResult] = []
    for model in MODELS:
        doc_vectors: dict[str, list[float]] = model["docVectors"]
        queries: list[dict[str, Any]] = []
        for question in QUESTIONS:
            query_vector = model["questionVectors"][question["id"]]
            # Stable sort over the fixture's own document order, so two
            # documents with the same score keep the order the shared
            # searchIndex would give them.
            scored = sorted(
                doc_vectors.items(),
                key=lambda item: -cosineSimilarity(query_vector, item[1]),
            )[:k]
            queries.append(
                {
                    "ranked": [doc_id for doc_id, _ in scored],
                    "relevant": question["relevantDocIds"],
                }
            )
        results.append(
            {
                "id": model["id"],
                "label": model["label"],
                "dims": model["dims"],
                "pricePerMillionTokens": model["pricePerMillionTokens"],
                "latencyMs": model["latencyMs"],
                "metrics": retrievalMetrics(queries, k),
            }
        )
    return results


def _best(rows: list[ModelResult], key: Callable[[ModelResult], float], *, highest: bool) -> str:
    chosen_id: str | None = None
    chosen_value: float | None = None
    for row in rows:
        value = key(row)
        if chosen_value is None or (value > chosen_value if highest else value < chosen_value):
            chosen_id, chosen_value = row["id"], value
    assert chosen_id is not None
    return chosen_id


def winners(results: list[ModelResult]) -> dict[str, str]:
    return {
        "recallAtK": _best(results, lambda r: r["metrics"]["recallAtK"], highest=True),
        "ndcg": _best(results, lambda r: r["metrics"]["ndcg"], highest=True),
        "cost": _best(results, lambda r: r["pricePerMillionTokens"], highest=False),
        "latency": _best(results, lambda r: r["latencyMs"], highest=False),
    }
