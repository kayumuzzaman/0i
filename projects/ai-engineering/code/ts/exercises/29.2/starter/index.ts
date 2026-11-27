/**
 * Exercise 29.2 Starter: Tri-Metric Summary Evaluation.
 */

export interface SummaryScores {
  rougeL: number;
  tokenSimilarity: number;
  judgeScore: number;
  humanScore: number;
  judgeError: number;
}

export function computeRougeL(_prediction: string, _reference: string): number {
  // TODO: Compute longest common subsequence F1
  return 0.0;
}

export function computeTokenCosine(
  _prediction: string,
  _reference: string,
): number {
  // TODO: Compute bag-of-words token cosine similarity
  return 0.0;
}

export function scoreSummary(
  _prediction: string,
  _reference: string,
  humanScore: number,
): SummaryScores {
  // TODO: Combine metrics and compute judge score
  return {
    rougeL: 0.0,
    tokenSimilarity: 0.0,
    judgeScore: 1,
    humanScore,
    judgeError: Math.abs(1 - humanScore),
  };
}
