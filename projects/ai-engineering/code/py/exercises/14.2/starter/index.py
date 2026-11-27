"""Exercise 14.2: compare three embedding models, offline.

A reader choosing an embedding model for a real RAG system weighs four
things: how much of what matters it finds (recall@k), how high it ranks the
right answer (nDCG), what it costs, and how long it takes. This exercise
measures all four for three models on Kestrel's twelve held-out test
questions, from vectors the book ships -- no model download and no network.

**What the three "models" really are.** They are **not** three real
embedding models. Each one is the book's shared lookup embedding
(``shared.retrieval.embed``, via ``code/py/shared/retrieval``) truncated to a
different number of leading dimensions: Kestrel-mini keeps the first 16 of
the vector's 64 dimensions, Kestrel-base the first 32, and Kestrel-large all
64. That stands in for three real models of different size, the way a real
embedding API's dimension setting trades vector size for signal. The price
per million tokens and the latency are **EXAMPLE** numbers the book assigned,
not a real provider's pricing: they exist so the comparison has a cost axis
and a latency axis, the same ones Chapter 12 discusses for a real choice.

The fixture at ``exercises/14.2/fixture/models.json`` carries, for each
model, the (truncated) vector for every one of the 40 Kestrel documents and
every one of the twelve test-split questions. Nothing is computed from a
live API; everything here was precomputed once and shipped.

YOUR CHANGE: implement ``compare_models``.

- For each model, rank the 40 documents against each question's vector with
  the shared ``cosineSimilarity``, keep the top ``k``, and score the ranking
  for every question with the shared ``retrievalMetrics`` (recall@k, MRR,
  nDCG) -- the same arithmetic Chapter 14's lab uses, not a private copy.
- A tie in the per-document ranking keeps the document that comes first in
  the fixture's document order (the same rule the shared ``searchIndex``
  uses).
- Return one row per model, in the fixture's model order, each with the
  model's ``id``, ``label``, ``dims``, ``pricePerMillionTokens``,
  ``latencyMs`` and its ``metrics``.

``winners`` is already implemented: once you have the rows, it reports which
model wins on each measure (recall@k and nDCG: highest wins; cost and
latency: lowest wins), breaking a tie in favour of the model that comes
first in the rows you pass it.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any, TypedDict

from shared.metrics import RetrievalMetrics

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

# Where this data came from, so the reader can say it out loud.
PROVENANCE: str = FIXTURE_DATA["provenance"]

# The twelve held-out test questions, each with its relevant document id.
QUESTIONS: list[dict[str, Any]] = FIXTURE_DATA["questions"]

# The three models' metadata and precomputed vectors.
MODELS: list[dict[str, Any]] = FIXTURE_DATA["models"]

# How many results each model's ranking keeps. Five matches the lab's
# default retrieval width.
DEFAULT_K = 5


def compare_models(k: int = DEFAULT_K) -> list[ModelResult]:
    raise NotImplementedError(
        "not implemented yet: rank each model's documents with "
        "shared.retrieval.cosineSimilarity and score the ranking with "
        "shared.metrics.retrievalMetrics"
    )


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
    """Which model wins on each measure.

    recall@k and nDCG: highest wins. Cost and latency: lowest wins. A tie
    is broken in favour of the model that comes first in ``results``.
    """
    return {
        "recallAtK": _best(results, lambda r: r["metrics"]["recallAtK"], highest=True),
        "ndcg": _best(results, lambda r: r["metrics"]["ndcg"], highest=True),
        "cost": _best(results, lambda r: r["pricePerMillionTokens"], highest=False),
        "latency": _best(results, lambda r: r["latencyMs"], highest=False),
    }
