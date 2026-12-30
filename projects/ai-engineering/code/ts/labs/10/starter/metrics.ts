/**
 * YOUR CHANGE: measure the classifier.
 *
 * The book's shared measurement layer already does this, in both languages:
 *
 *   TypeScript: import { accuracy, f1 } from "../../../shared/metrics/index.ts";
 *   Python:     from shared.metrics.metrics import accuracy, f1
 *
 * Use it. Do not write a private copy: Chapter 11, Project B and the eval
 * chapters all use the same module, and a second implementation would put two
 * different F1 scores in the book.
 *
 * While you work, the functions below are the ones the lab calls. Replace their
 * bodies with calls into the shared layer.
 */

/** One scored prediction: what the model said, and what was actually true. */
export type PredictionPair = {
  /** The label the model produced. */
  predicted: string;
  /** The label that was actually correct. */
  actual: string;
};

/** The four counts of a two-class problem, with one class treated as positive. */
export type Counts = {
  /** Actual positive, predicted positive. */
  tp: number;
  /** Actual negative, predicted positive. */
  fp: number;
  /** Actual positive, predicted negative. */
  fn: number;
  /** Actual negative, predicted negative. */
  tn: number;
};

/** The fraction of pairs the model got right. An empty set scores 0, not NaN. */
export function accuracy(_pairs: readonly PredictionPair[]): number {
  throw new Error(
    "not implemented yet: use the shared measurement layer (shared/metrics)",
  );
}

/**
 * Precision: of the pairs the model called positive, how many really were.
 * A zero denominator scores 0, not NaN.
 */
export function precision(
  _pairs: readonly PredictionPair[],
  _positiveClass: string,
): number {
  throw new Error(
    "not implemented yet: use the shared measurement layer (shared/metrics)",
  );
}

/**
 * Recall: of the pairs that really were positive, how many the model found.
 * A zero denominator scores 0, not NaN.
 */
export function recall(
  _pairs: readonly PredictionPair[],
  _positiveClass: string,
): number {
  throw new Error(
    "not implemented yet: use the shared measurement layer (shared/metrics)",
  );
}

/**
 * The F1 score: the harmonic mean of precision and recall.
 * A zero denominator scores 0, not NaN.
 */
export function f1(
  _pairs: readonly PredictionPair[],
  _positiveClass: string,
): number {
  throw new Error(
    "not implemented yet: use the shared measurement layer (shared/metrics)",
  );
}

/** The four counts, with `positiveClass` treated as positive. */
export function countsFor(
  _pairs: readonly PredictionPair[],
  _positiveClass: string,
): Counts {
  throw new Error(
    "not implemented yet: use the shared measurement layer (shared/metrics)",
  );
}

/** One class's own row of the confusion matrix, with its scores. */
export type ClassScore = {
  /** The class this row is about. */
  class: string;
  /** How many actual examples carried this class. */
  support: number;
  /** How many predictions carried this class. */
  predicted: number;
  /** TP / (TP + FP). */
  precision: number;
  /** TP / (TP + FN). */
  recall: number;
  /** The harmonic mean of precision and recall. */
  f1: number;
};

/** The confusion matrix and everything the book reads off it. */
export type ConfusionMatrix = {
  /** The class labels, in a stable order. */
  classes: string[];
  /** `counts[actualIndex][predictedIndex]`: row = what was true, column = what the model said. */
  counts: number[][];
  /** How many pairs the matrix covers. */
  total: number;
  /** Correct answers divided by the total. */
  accuracy: number;
  /** One entry per class, in the same order as `classes`. */
  perClass: ClassScore[];
  /** The unweighted mean of the per-class F1 scores. */
  macroF1: number;
  /** The unweighted mean of the per-class precision scores. */
  macroPrecision: number;
  /** The unweighted mean of the per-class recall scores. */
  macroRecall: number;
};

/** The confusion matrix, with the scores read off it. */
export function confusionMatrix(
  _pairs: readonly PredictionPair[],
  _classes?: readonly string[],
): ConfusionMatrix {
  throw new Error(
    "not implemented yet: use the shared measurement layer (shared/metrics)",
  );
}
