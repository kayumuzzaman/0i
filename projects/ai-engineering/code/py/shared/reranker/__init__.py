"""The shared learned reranker, Python side.

Import it like this:

    from shared.reranker import rerank, rerank_scored

``rerank`` returns one score per candidate, in the input order. The scores
come from a trained, feature-based learning-to-rank model pinned in
``model.json``; see ``reranker.py`` for what the model is and is not.
``code/ts/shared/reranker/index.ts`` is the TypeScript twin.
"""

from shared.reranker.reranker import (
    MODEL_FILE,
    ScoredCandidate,
    ScoredResult,
    extract_features,
    extractFeatures,
    held_out_metrics,
    heldOutMetrics,
    load_model,
    loadModel,
    rerank,
    rerank_scored,
    rerankScored,
    score,
)

__all__ = [
    "MODEL_FILE",
    "ScoredCandidate",
    "ScoredResult",
    "extractFeatures",
    "extract_features",
    "heldOutMetrics",
    "held_out_metrics",
    "loadModel",
    "load_model",
    "rerank",
    "rerankScored",
    "rerank_scored",
    "score",
]
