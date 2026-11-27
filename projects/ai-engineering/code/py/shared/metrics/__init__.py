"""The shared measurement layer, Python side.

Import it from a lab, an exercise or a project like this:

    from shared.metrics import accuracy, confusionMatrix, f1
    from shared.metrics import recallAtK, meanReciprocalRank, ndcg

``code/ts/shared/metrics/index.ts`` is the TypeScript twin; the two agree name
for name and value for value.
"""

from shared.metrics.metrics import (
    ClassScore,
    ConfusionMatrix,
    Counts,
    PredictionPair,
    RankedQuery,
    RetrievalMetrics,
    ScoredLabel,
    ThresholdPoint,
    accuracy,
    confusion_matrix,
    confusionMatrix,
    counts_for,
    countsFor,
    f1,
    mean_reciprocal_rank,
    meanReciprocalRank,
    ndcg,
    precision,
    recall,
    recall_at_k,
    recallAtK,
    recallAtKFromLists,
    retrieval_metrics,
    retrievalMetrics,
    threshold_sweep,
    thresholdSweep,
)

__all__ = [
    "ClassScore",
    "ConfusionMatrix",
    "Counts",
    "PredictionPair",
    "RankedQuery",
    "RetrievalMetrics",
    "ScoredLabel",
    "ThresholdPoint",
    "accuracy",
    "confusionMatrix",
    "confusion_matrix",
    "countsFor",
    "counts_for",
    "f1",
    "meanReciprocalRank",
    "mean_reciprocal_rank",
    "ndcg",
    "precision",
    "recall",
    "recallAtK",
    "recallAtKFromLists",
    "recall_at_k",
    "retrievalMetrics",
    "retrieval_metrics",
    "thresholdSweep",
    "threshold_sweep",
]
