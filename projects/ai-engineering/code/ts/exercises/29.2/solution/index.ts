/**
 * Exercise 29.2 Solution: calibrate a judge against your own labels.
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
export function confusionMatrix(rows: [Verdict, Verdict | null][]): Confusion {
  const m: Confusion = { tp: 0, fn: 0, tn: 0, fp: 0, unparsed: 0 };
  for (const [human, judge] of rows) {
    if (judge === null) m.unparsed++;
    else if (human === "pass" && judge === "pass") m.tp++;
    else if (human === "pass") m.fn++;
    else if (judge === "fail") m.tn++;
    else m.fp++;
  }
  return m;
}

/** Agreement, TPR, TNR and Cohen's kappa over the parsed verdicts. */
export function rates(m: Confusion): Rates {
  const n = m.tp + m.fn + m.tn + m.fp;
  if (n === 0) throw new RangeError("no parsed verdicts to score");
  const agreement = (m.tp + m.tn) / n;
  const humanPass = (m.tp + m.fn) / n;
  const judgePass = (m.tp + m.fp) / n;
  const chance = humanPass * judgePass + (1 - humanPass) * (1 - judgePass);
  return {
    agreement,
    tpr: m.tp + m.fn ? m.tp / (m.tp + m.fn) : Number.NaN,
    tnr: m.tn + m.fp ? m.tn / (m.tn + m.fp) : Number.NaN,
    kappa: chance === 1 ? 1 : (agreement - chance) / (1 - chance),
  };
}

/** The true pass rate implied by an observed judge pass rate (Rogan-Gladen), clamped to [0, 1]. */
export function correctedPassRate(
  observed: number,
  tpr: number,
  tnr: number,
): number {
  const youden = tpr + tnr - 1;
  if (!(youden > 0)) {
    throw new RangeError(
      "the judge is no better than chance; its pass rate says nothing",
    );
  }
  return Math.min(1, Math.max(0, (observed + tnr - 1) / youden));
}
