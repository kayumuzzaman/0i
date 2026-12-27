/**
 * Exercise 29.3 Solution: Position-Debiased Pairwise LLM Judge & Confidence Interval.
 */

export type JudgePreference = "first" | "second" | "tie";
export type PairwiseWinner = "A" | "B" | "tie" | "position_bias";

export type RawJudgeFn = (
  prompt: string,
  candidateFirst: string,
  candidateSecond: string,
) => JudgePreference;

export interface PairwiseResult {
  order1Preference: JudgePreference;
  order2Preference: JudgePreference;
  debiasedWinner: PairwiseWinner;
  hasPositionBias: boolean;
}

export interface ConfidenceInterval {
  winRate: number;
  ciLower: number;
  ciUpper: number;
  sampleSize: number;
}

export function evaluatePairwise(
  prompt: string,
  responseA: string,
  responseB: string,
  judgeFn: RawJudgeFn,
): PairwiseResult {
  // Pass 1: A in position 1, B in position 2
  const order1 = judgeFn(prompt, responseA, responseB);

  // Pass 2: B in position 1, A in position 2 (swapped)
  const order2 = judgeFn(prompt, responseB, responseA);

  let debiasedWinner: PairwiseWinner = "tie";
  let hasPositionBias = false;

  if (order1 === "first" && order2 === "second") {
    // Favored A in both orderings
    debiasedWinner = "A";
  } else if (order1 === "second" && order2 === "first") {
    // Favored B in both orderings
    debiasedWinner = "B";
  } else if (order1 === "first" && order2 === "first") {
    // Judge favored whichever model was presented first
    debiasedWinner = "position_bias";
    hasPositionBias = true;
  } else if (order1 === "second" && order2 === "second") {
    // Judge favored whichever model was presented second
    debiasedWinner = "position_bias";
    hasPositionBias = true;
  } else {
    debiasedWinner = "tie";
  }

  return {
    order1Preference: order1,
    order2Preference: order2,
    debiasedWinner,
    hasPositionBias,
  };
}

/**
 * The win rate and its Wilson score interval, rounded to 4 places.
 *
 * The Wilson interval stays inside [0, 1] and keeps a real width at 0/n and
 * n/n, where the Wald interval p ± z·sqrt(p(1−p)/n) collapses to a point: ten
 * wins out of ten give [0.7225, 1] here, and [1, 1] under Wald.
 */
export function computeWinRateCI(
  winsA: number,
  totalTrials: number,
  z = 1.96,
): ConfidenceInterval {
  if (totalTrials <= 0) {
    return { winRate: 0.0, ciLower: 0.0, ciUpper: 0.0, sampleSize: 0 };
  }

  const n = totalTrials;
  const p = winsA / n;
  const z2 = z * z;
  const denominator = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denominator;
  const halfWidth =
    (z / denominator) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  const round4 = (value: number): number => Math.round(value * 10000) / 10000;

  // Round last: rounding first and clamping after can move a bound.
  const ciLower = Math.max(0.0, round4(centre - halfWidth));
  const ciUpper = Math.min(1.0, round4(centre + halfWidth));

  return {
    winRate: round4(p),
    ciLower,
    ciUpper,
    sampleSize: n,
  };
}
