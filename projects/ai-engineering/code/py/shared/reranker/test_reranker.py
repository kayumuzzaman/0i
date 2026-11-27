"""Tests for the shared trained reranker (Python twin of the TS suite)."""

from __future__ import annotations

import json
from pathlib import Path

from shared.reranker import (
    ScoredCandidate,
    extract_features,
    held_out_metrics,
    load_model,
    rerank,
    rerank_scored,
    score,
)
from shared.retrieval import loadCorpus, tokenize

PARITY = json.loads(Path(__file__).with_name("parity.json").read_text(encoding="utf-8"))


def test_artifact_holds_trained_weights():
    model = load_model()
    assert model["features"] == [
        "retrieval_score",
        "coverage",
        "idf_coverage",
        "title_coverage",
        "overlap_log",
        "doc_len_log",
    ]
    assert model["weights"] == [
        0.17929844,
        0.22473644,
        0.22636692,
        0.16564475,
        0.77572535,
        -1.1666087,
    ]
    assert model["bias"] == -0.41609827
    assert model["training"]["pairs"] == 2496
    assert model["training"]["positives"] == 78
    assert model["training"]["split"] == "train"


def test_held_out_metrics_improve():
    metrics = held_out_metrics()
    for split in ("validation", "test"):
        entry = metrics[split]
        assert entry["after"]["meanReciprocalRank"] > entry["before"]["meanReciprocalRank"]
        assert entry["after"]["ndcg"] > entry["before"]["ndcg"]
        assert entry["after"]["recallAtK"] == entry["before"]["recallAtK"]
    assert metrics["test"]["before"]["meanReciprocalRank"] == 0.423611
    assert metrics["test"]["after"]["meanReciprocalRank"] == 0.583333
    assert metrics["test"]["before"]["ndcg"] == 0.415111
    assert metrics["test"]["after"]["ndcg"] == 0.518858


def test_exact_parity_with_the_pinned_scores():
    for case in PARITY["cases"]:
        assert rerank(case["question"], case["candidates"]) == case["scores"]


def test_scores_one_per_candidate_in_order():
    candidates = PARITY["cases"][0]["candidates"]
    assert rerank("anything", []) == []
    assert len(rerank("anything", candidates)) == len(candidates)


def test_unknown_candidate_is_scored_without_crashing():
    scores = rerank("a question", [{"id": "KES-DOC-UNKNOWN", "score": 0.2}])
    assert len(scores) == 1
    assert 0.0 <= scores[0] <= 1.0


def test_scores_differ_from_the_old_lexical_formula():
    model = load_model()
    idf = {token: value for token, value in model["idf"]}
    question = "Which platform service delivers webhooks?"
    candidate: ScoredCandidate = {"id": "KES-DOC-001", "score": 0.52704627669473}
    q = sorted(set(tokenize(question)))
    document = next(
        doc for doc in loadCorpus()["documents"] if doc["id"] == candidate["id"]
    )
    doc_tokens = set(tokenize(document["text"]))
    found = [token for token in q if token in doc_tokens]
    matched = sum(idf.get(token, model["defaultIdf"]) for token in found)
    old = 1 - __import__("math").exp((-matched * (len(found) / len(q))) / 6)
    assert old > 0.5
    assert abs(score(question, candidate) - old) > 0.1


def test_features_are_deterministic():
    features = extract_features(
        "Which platform service delivers webhooks?",
        {"id": "KES-DOC-001", "score": 0.5},
    )
    assert len(features) == 6
    assert features[0] == 0.5
    assert all(isinstance(value, float) for value in features)


def test_rerank_scored_orders_stably():
    from shared.retrieval import buildCorpusIndex, embed, retrieve

    index = buildCorpusIndex()
    query = "Which platform service delivers webhooks?"
    candidates = retrieve(embed(query), index, {"k": 10})
    ranked = rerank_scored(query, candidates)
    assert len(ranked) == len(candidates)
    assert all(
        ranked[i]["rerankScore"] <= ranked[i - 1]["rerankScore"]
        for i in range(1, len(ranked))
    )
    assert {c["id"] for c in ranked} == {c["id"] for c in candidates}
