/**
 * The solution: the book's shared measurement layer, used as it is.
 *
 * There is no private copy here. `code/ts/shared/metrics/` holds the one
 * implementation Chapter 10, Chapter 11 and Project B all use, and its Python
 * twin lives at `code/py/shared/metrics/`. This file only re-exports it, so the
 * lab's call sites read the same in both languages and the page can quote one F1
 * score.
 */
export {
  accuracy,
  type ClassScore,
  type ConfusionMatrix,
  type Counts,
  confusionMatrix,
  countsFor,
  f1,
  type PredictionPair,
  precision,
  recall,
  type ScoredLabel,
  type ThresholdPoint,
  thresholdSweep,
} from "../../../shared/metrics/index.ts";
