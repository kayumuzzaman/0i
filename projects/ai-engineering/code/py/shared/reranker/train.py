"""Train the offline learning-to-rank model used by ``shared.reranker``.

Run with ``uv run python -m shared.reranker.train`` from ``code/py``. It reads
only the shipped Kestrel corpus and writes ``model.json`` (the shared artifact
both language tracks load). No model is downloaded and no network is used.
``model.json`` is a link to ``code/ts/shared/reranker/model.json``, so this
writes the TypeScript track's file. The trainer writes plain indented JSON;
the committed file is the same JSON in Biome's layout, so run
``pnpm exec biome format --write shared/reranker/model.json`` from ``code/ts``
afterwards, and ``git diff`` shows only a change in the model itself.

## What is trained

A binary logistic-regression reranker over (question, candidate-document)
pairs. For every question in the corpus's ``train`` split we retrieve its top
40 documents and label each pair 1 when the document is in the question's
``relevant_doc_ids`` and 0 otherwise. The six features are pinned in
``model.json``; gradient descent minimises the L2-regularised log loss. The
learned weights and bias, the document-frequency table, and the held-out
metrics are frozen in the artifact.

This is a **feature-based learning-to-rank model**. It is trained from labels
on text-derived features; it is NOT a transformer cross-encoder, and no neural
network is run here.
"""

from __future__ import annotations

import math
from collections import Counter
from pathlib import Path
from typing import Any

from shared.retrieval import (
    Corpus,
    CorpusDocument,
    ScoredId,
    buildCorpusIndex,
    embed,
    loadCorpus,
    retrieve,
    tokenize,
)

#: The ordered feature names. Kept in the artifact so both tracks agree.
FEATURES = [
    "retrieval_score",
    "coverage",
    "idf_coverage",
    "title_coverage",
    "overlap_log",
    "doc_len_log",
]

#: Training hyper-parameters (also frozen in the artifact).
EPOCHS = 400
LEARNING_RATE = 0.1
L2 = 1e-4
CANDIDATES = 40
ROUND = 10
#: Learned weights are pinned to fewer decimals so the two languages, whose
#: libm exponentials can differ in the last bits, agree exactly.
WEIGHT_ROUND = 8


def _logistic(z: float) -> float:
    """The logistic function, stable for large positive and negative z."""
    if z >= 0:
        return 1.0 / (1.0 + math.exp(-z))
    e = math.exp(z)
    return e / (1.0 + e)


def _idf_table(
    documents: list[CorpusDocument],
) -> tuple[dict[str, float], float]:
    """The pinned inverse-document-frequency table over document texts."""
    n = len(documents)
    df: Counter[str] = Counter()
    for document in documents:
        for token in set(tokenize(document["text"])):
            df[token] += 1
    idf = {
        token: round(math.log((n + 1) / (count + 1)) + 1.0, ROUND)
        for token, count in sorted(df.items())
    }
    default = round(math.log(n + 1) + 1.0, ROUND)
    return idf, default


def feature_vector(
    query: str,
    candidate: ScoredId,
    doc_tokens: dict[str, set[str]],
    title_tokens: dict[str, set[str]],
    idf: dict[str, float],
    default_idf: float,
) -> list[float]:
    """The six pinned features for one (query, candidate) pair."""
    q = set(tokenize(query))
    doc_id = candidate["id"]
    dt = doc_tokens.get(doc_id, set())
    tt = title_tokens.get(doc_id, set())
    overlap = q & dt
    denominator = sum(idf.get(token, default_idf) for token in sorted(q))
    return [
        candidate["score"],
        len(overlap) / len(q) if q else 0.0,
        sum(idf.get(token, default_idf) for token in sorted(overlap)) / denominator
        if denominator
        else 0.0,
        len(q & tt) / len(q) if q else 0.0,
        math.log(1 + len(overlap)),
        math.log(1 + len(dt)),
    ]


def _pairs(
    corpus: Corpus,
    split: str,
    doc_tokens: dict[str, set[str]],
    title_tokens: dict[str, set[str]],
    idf: dict[str, float],
    default_idf: float,
) -> tuple[list[list[float]], list[float]]:
    index = buildCorpusIndex()
    features: list[list[float]] = []
    labels: list[float] = []
    for question in corpus["questions"]:
        if question["split"] != split:
            continue
        relevant = set(question["relevantDocIds"])
        for candidate in retrieve(embed(question["text"]), index, {"k": CANDIDATES}):
            features.append(
                feature_vector(
                    question["text"], candidate, doc_tokens, title_tokens, idf, default_idf
                )
            )
            labels.append(1.0 if candidate["id"] in relevant else 0.0)
    return features, labels


def _fit(features: list[list[float]], labels: list[float]) -> tuple[list[float], float]:
    """Batch gradient descent on the L2-regularised logistic loss."""
    weights = [0.0] * len(FEATURES)
    bias = 0.0
    n = len(labels)
    for _ in range(EPOCHS):
        dw = [0.0] * len(weights)
        db = 0.0
        for row, label in zip(features, labels):
            error = _logistic(bias + sum(a * w for a, w in zip(row, weights))) - label
            for j, value in enumerate(row):
                dw[j] += error * value
            db += error
        for j in range(len(weights)):
            weights[j] -= LEARNING_RATE * (dw[j] / n + L2 * weights[j])
        bias -= LEARNING_RATE * db / n
    return [round(v, WEIGHT_ROUND) for v in weights], round(bias, WEIGHT_ROUND)


def _metrics(
    corpus: Corpus,
    split: str,
    weights: list[float],
    bias: float,
    doc_tokens: dict[str, set[str]],
    title_tokens: dict[str, set[str]],
    idf: dict[str, float],
    default: float,
) -> dict[str, Any]:
    """Measure plain retrieval (before) and the trained reranker (after)."""
    from shared.metrics import retrievalMetrics

    index = buildCorpusIndex()
    before: list[dict[str, Any]] = []
    after: list[dict[str, Any]] = []
    k = 5
    for question in corpus["questions"]:
        if question["split"] != split:
            continue
        candidates = retrieve(embed(question["text"]), index, {"k": k})
        before.append(
            {"ranked": [c["id"] for c in candidates], "relevant": question["relevantDocIds"]}
        )
        scored = sorted(
            candidates,
            key=lambda c: (
                -round(
                    _logistic(
                        bias
                        + sum(
                            a * w
                            for a, w in zip(
                                feature_vector(
                                    question["text"],
                                    c,
                                    doc_tokens,
                                    title_tokens,
                                    idf,
                                    default,
                                ),
                                weights,
                            )
                        )
                    ),
                    6,
                ),
                c["id"],
            ),
        )
        after.append(
            {"ranked": [c["id"] for c in scored], "relevant": question["relevantDocIds"]}
        )
    def rounded(queries: list[dict[str, Any]]) -> dict[str, float]:
        m = retrievalMetrics(queries, k)
        return {
            "recallAtK": round(float(m["recallAtK"]), 6),
            "meanReciprocalRank": round(float(m["meanReciprocalRank"]), 6),
            "ndcg": round(float(m["ndcg"]), 6),
        }

    return {
        "before": rounded(before),
        "after": rounded(after),
        "questions": len(before),
        "k": k,
    }


def build_artifact() -> dict[str, Any]:
    """Build the complete pinned artifact from the shipped corpus."""
    corpus = loadCorpus()
    documents = corpus["documents"]
    doc_tokens = {d["id"]: set(tokenize(d["text"])) for d in documents}
    title_tokens = {d["id"]: set(tokenize(d["title"])) for d in documents}
    idf, default = _idf_table(documents)
    features, labels = _pairs(corpus, "train", doc_tokens, title_tokens, idf, default)
    weights, bias = _fit(features, labels)
    return {
        "_comment": (
            "Pinned feature-based learning-to-rank model, trained offline from the "
            "shipped Kestrel labels. NOT a transformer cross-encoder: no model was "
            "downloaded or run. Trained on the 'train' split only; validation and "
            "test are held out. Both language tracks load this one artifact."
        ),
        "_checked": "2026-11-25",
        "version": "1.0.0",
        "task": "binary logistic regression over (question, candidate-document) relevance pairs",
        "features": FEATURES,
        # A sorted list of pairs, not an object: JavaScript object key order is
        # numeric-first, Python dict order is insertion order. Pairs agree.
        "idf": [[token, value] for token, value in sorted(idf.items())],
        "defaultIdf": default,
        "weights": weights,
        "bias": bias,
        "training": {
            "split": "train",
            "pairs": len(labels),
            "positives": int(sum(labels)),
            "candidates": CANDIDATES,
            "epochs": EPOCHS,
            "learningRate": LEARNING_RATE,
            "l2": L2,
            "objective": "L2-regularised logistic log loss, batch gradient descent",
        },
        "evaluation": {
            split: _metrics(
                corpus, split, weights, bias, doc_tokens, title_tokens, idf, default
            )
            for split in ("train", "validation", "test")
        },
    }


def main() -> None:
    import json

    artifact = build_artifact()
    target = Path(__file__).with_name("model.json")
    target.write_text(f"{json.dumps(artifact, indent=2, ensure_ascii=False)}\n", encoding="utf-8")
    print(f"wrote {target}: weights={artifact['weights']} bias={artifact['bias']}")
    for split, values in artifact["evaluation"].items():
        print(split, values)


if __name__ == "__main__":
    main()
