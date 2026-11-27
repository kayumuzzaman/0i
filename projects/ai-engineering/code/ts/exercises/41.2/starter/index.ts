/**
 * Exercise 41.2 Starter: Claim Groundedness & Faithfulness Evaluator
 */

export interface FaithfulnessResult {
  score: number;
  ungroundedClaims: string[];
  groundedClaims: string[];
}

export class FaithfulnessEvaluator {
  evaluateClaims(_claims: string[], _context: string): FaithfulnessResult {
    // TODO: Compare claims against context and return groundedness score
    return { score: 0, ungroundedClaims: [], groundedClaims: [] };
  }
}
