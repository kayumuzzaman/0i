/**
 * Exercise 29.3 Starter: Position-Debiased Pairwise LLM Judge & Confidence Interval.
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
  _prompt: string,
  _responseA: string,
  _responseB: string,
  _judgeFn: RawJudgeFn,
): PairwiseResult {
  // TODO: Run judge with both candidate orderings and debias against position
  return {
    order1Preference: "tie",
    order2Preference: "tie",
    debiasedWinner: "tie",
    hasPositionBias: false,
  };
}

export function computeWinRateCI(
  _winsA: number,
  totalTrials: number,
  _z = 1.96,
): ConfidenceInterval {
  // TODO: Compute the proportion and its 95% Wilson score interval, to 4 places
  return {
    winRate: 0.0,
    ciLower: 0.0,
    ciUpper: 0.0,
    sampleSize: totalTrials,
  };
}
