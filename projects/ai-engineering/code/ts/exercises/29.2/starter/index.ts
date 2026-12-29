/**
 * Exercise 29.2 Starter: calibrate a judge against your own labels.
 *
 * A person labelled some answers pass or fail, and the judge graded the same
 * answers. These functions say how far the judge can be trusted, and correct
 * the judge's raw pass rate on unlabelled answers for its measured errors.
 */

export type Verdict = "pass" | "fail";

export interface Confusion {
  tp: number;
  fn: number;
  tn: number;
  fp: number;
  unparsed: number;
}

export interface Rates {
  agreement: number;
  tpr: number;
  tnr: number;
  kappa: number;
}

/** rows are [human, judge]; "pass" is the positive class; a null judge verdict is unparsed. */
export function confusionMatrix(_rows: [Verdict, Verdict | null][]): Confusion {
  // TODO: count true positives, false negatives, true negatives, false positives and unparsed replies.
  return { tp: 0, fn: 0, tn: 0, fp: 0, unparsed: 0 };
}

/** Agreement, TPR, TNR and Cohen's kappa over the parsed verdicts. */
export function rates(_m: Confusion): Rates {
  // TODO: agreement is (tp + tn) / parsed; kappa removes the agreement chance alone would give.
  return { agreement: 0, tpr: 0, tnr: 0, kappa: 0 };
}

/** The true pass rate implied by an observed judge pass rate (Rogan-Gladen), clamped to [0, 1]. */
export function correctedPassRate(
  observed: number,
  _tpr: number,
  _tnr: number,
): number {
  // TODO: (observed + tnr - 1) / (tpr + tnr - 1), and refuse a judge no better than chance.
  return observed;
}
