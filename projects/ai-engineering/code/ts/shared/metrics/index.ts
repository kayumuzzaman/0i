/**
 * The shared measurement layer, TypeScript side.
 *
 * Import it from a lab, an exercise or a project like this:
 *
 * ```ts
 * import { accuracy, confusionMatrix, f1 } from "../../shared/metrics/index.ts";
 * import { recallAtK, meanReciprocalRank, ndcg } from "../../shared/metrics/index.ts";
 * ```
 *
 * `code/py/shared/metrics/__init__.py` is the Python twin; the two agree name
 * for name and value for value.
 */

export {
  accuracy,
  type ClassScore,
  type ConfusionMatrix,
  type Counts,
  confusionMatrix,
  countsFor,
  f1,
  meanReciprocalRank,
  ndcg,
  type PredictionPair,
  precision,
  type RankedQuery,
  type RetrievalMetrics,
  recall,
  recallAtK,
  recallAtKFromLists,
  retrievalMetrics,
  type ScoredLabel,
  type ThresholdPoint,
  thresholdSweep,
} from "./metrics.ts";
