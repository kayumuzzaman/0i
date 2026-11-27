"""The reranker before-and-after: recall@k, MRR and nDCG on the held-out
split of the Kestrel questions, with and without the trained reranker.

The "after" scores come from ``shared.reranker``: a genuine feature-based
learning-to-rank model fitted offline from the Kestrel labels, with its
learned weights pinned in ``shared.reranker/model.json``. It is NOT a
transformer cross-encoder and no model is downloaded or run live. Both
language tracks load the same artifact, so neither can disagree about a
number.

Everything else here is the shared layer: ``buildCorpusIndex``, ``embed``,
``retrieve``, ``rerank`` and ``recallAtK``/``meanReciprocalRank``/``ndcg``.
This file only wires them together and prints the result.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

# code/py goes on the path so `shared.retrieval` imports by name when the
# example is run directly instead of through pytest.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

# region reranker-before-after
from shared.metrics import RankedQuery, retrievalMetrics
from shared.reranker import rerank as learnedRerank
from shared.retrieval import (
    Corpus,
    buildCorpusIndex,
    embed,
    rerank,
    retrieve,
)


def run(corpus: Corpus, k: int) -> None:
    index = buildCorpusIndex()
    test_questions = [q for q in corpus["questions"] if q["split"] == "test"]

    before: list[RankedQuery] = []
    after: list[RankedQuery] = []
    for question in test_questions:
        candidates = retrieve(embed(question["text"]), index, {"k": k})
        before.append(
            {"ranked": [c["id"] for c in candidates], "relevant": question["relevantDocIds"]}
        )
        scores = learnedRerank(question["text"], candidates)
        score_by_id: dict[str, Any] = {
            candidate["id"]: scores[i] for i, candidate in enumerate(candidates)
        }
        reranked = rerank(question["text"], candidates, {"scores": score_by_id})
        after.append(
            {"ranked": [c["id"] for c in reranked], "relevant": question["relevantDocIds"]}
        )

    before_metrics = retrievalMetrics(before, k)
    after_metrics = retrievalMetrics(after, k)

    print(f"Held-out questions: {len(test_questions)}, k = {k}")
    print()
    print("            recall@k    MRR       nDCG")
    print(
        f"before      {before_metrics['recallAtK']:.4f}      "
        f"{before_metrics['meanReciprocalRank']:.4f}    {before_metrics['ndcg']:.4f}"
    )
    print(
        f"after       {after_metrics['recallAtK']:.4f}      "
        f"{after_metrics['meanReciprocalRank']:.4f}    {after_metrics['ndcg']:.4f}"
    )


# endregion reranker-before-after

if __name__ == "__main__":
    from shared.retrieval import loadCorpus

    run(loadCorpus(), 5)
