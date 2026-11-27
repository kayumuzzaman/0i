"""The shared learned reranker, Python side.

``rerank(query, candidates)`` returns one score per candidate, in the same
order as the candidates. The scores come from a **genuinely trained**,
feature-based learning-to-rank model: a binary logistic regression fitted
offline from the shipped Kestrel relevance labels. The learned weights, the
document-frequency table, the feature order and the held-out measurements are
pinned in ``model.json``, which both language tracks load.

This is **not** a transformer cross-encoder. It does not download or run a
neural model. It is a small linear model over six text-derived features,
trained with batch gradient descent on the corpus's ``train`` split and
evaluated on the ``validation`` and ``test`` splits it never saw.

The TypeScript twin lives in ``code/ts/shared/reranker/index.ts``: same
artifact, same features, same scores, name for name and value for value.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Required, TypedDict, cast

from shared.retrieval import CorpusDocument, loadCorpus, tokenize

#: The one artifact both tracks read (a symlink to the TypeScript copy).
MODEL_FILE = Path(__file__).with_name("model.json")


class ScoredCandidate(TypedDict, total=False):
    """A scored candidate: the shape the shared retrieval layer produces."""

    id: Required[str]
    score: Required[float]
    tenantId: str
    accessGroups: list[str]


class ScoredResult(TypedDict):
    """A candidate after the learned reranker has scored and ordered it."""

    id: str
    score: float
    rerankScore: float
    originalRank: int


class Artifact(TypedDict):
    """The pinned artifact, typed so both tracks read the same fields."""

    _comment: str
    _checked: str
    version: str
    task: str
    features: list[str]
    idf: list[list[Any]]
    defaultIdf: float
    weights: list[float]
    bias: float
    training: dict[str, Any]
    evaluation: dict[str, Any]


_cached_model: Artifact | None = None
_cached_idf: dict[str, float] | None = None
_cached_documents: dict[str, CorpusDocument] | None = None


def load_model() -> Artifact:
    """The pinned artifact, read once and cached."""
    global _cached_model
    if _cached_model is None:
        payload = json.loads(MODEL_FILE.read_text(encoding="utf-8"))
        _cached_model = cast(Artifact, payload)
    return _cached_model


def _idf_lookup() -> dict[str, float]:
    global _cached_idf
    if _cached_idf is None:
        _cached_idf = {
            str(token): float(value) for token, value in load_model()["idf"]
        }
    return _cached_idf


def _documents_by_id() -> dict[str, CorpusDocument]:
    global _cached_documents
    if _cached_documents is None:
        _cached_documents = {
            str(document["id"]): document for document in loadCorpus()["documents"]
        }
    return _cached_documents


def extract_features(query: str, candidate: ScoredCandidate) -> list[float]:
    """The pinned feature vector for one (query, candidate) pair.

    A candidate that is not in the shipped corpus gets empty text and title
    token sets: the model still scores it from the first-stage retrieval score
    and the document-length term, rather than crashing or inventing text.
    """
    model = load_model()
    idf = _idf_lookup()
    default_idf = float(model["defaultIdf"])
    document = _documents_by_id().get(candidate["id"])
    q: set[str] = set(tokenize(query))
    doc_tokens: set[str] = set(tokenize(str(document["text"]))) if document else set()
    title_tokens: set[str] = set(tokenize(str(document["title"]))) if document else set()
    sorted_q = sorted(q)
    overlap = [token for token in sorted_q if token in doc_tokens]
    denominator = sum(idf.get(token, default_idf) for token in sorted_q)
    matched = sum(idf.get(token, default_idf) for token in overlap)
    title_found = len([token for token in sorted_q if token in title_tokens])
    return [
        float(candidate["score"]),
        len(overlap) / len(q) if q else 0.0,
        matched / denominator if denominator else 0.0,
        title_found / len(q) if q else 0.0,
        math.log(1 + len(overlap)),
        math.log(1 + len(doc_tokens)),
    ]


def _logistic(z: float) -> float:
    if z >= 0:
        return 1.0 / (1.0 + math.exp(-z))
    e = math.exp(z)
    return e / (1.0 + e)


def score(query: str, candidate: ScoredCandidate) -> float:
    """The model's probability that this document answers the question.

    Rounded to six decimals so the TypeScript and Python tracks agree exactly:
    the two languages' exponentials can differ in the last bit, but not
    anywhere near the sixth decimal.
    """
    model = load_model()
    features = extract_features(query, candidate)
    z = float(model["bias"]) + sum(
        value * weight for value, weight in zip(features, model["weights"])
    )
    return round(_logistic(z), 6)


def rerank(query: str, candidates: list[ScoredCandidate]) -> list[float]:
    """Score every candidate with the trained model.

    Returns one number per candidate, in the **same order** as the input.
    """
    if not isinstance(query, str):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("query must be a string")
    if not isinstance(candidates, list):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise TypeError("rerank takes a list of candidates")
    return [score(query, candidate) for candidate in candidates]


def rerank_scored(
    query: str, candidates: list[ScoredCandidate]
) -> list[ScoredResult]:
    """Score, attach ``rerankScore``, and return candidates sorted best first.

    Ties are broken by candidate id, then by the original retrieval order, so
    the result is deterministic.
    """
    scores = rerank(query, candidates)
    results: list[ScoredResult] = [
        {
            "id": candidate["id"],
            "score": candidate["score"],
            "rerankScore": scores[index],
            "originalRank": index,
        }
        for index, candidate in enumerate(candidates)
    ]
    results.sort(key=lambda r: (-r["rerankScore"], r["id"], r["originalRank"]))
    return results


def held_out_metrics() -> dict[str, Any]:
    """The held-out measurements pinned in the artifact, for prose and tests."""
    return load_model()["evaluation"]


# Camel-case aliases keep the Python surface parallel to the TypeScript one.
loadModel = load_model
extractFeatures = extract_features
rerankScored = rerank_scored
heldOutMetrics = held_out_metrics
