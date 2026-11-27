/**
 * Exercise 41.2 Solution: Claim Groundedness & Faithfulness Evaluator
 */

export interface FaithfulnessResult {
  score: number;
  ungroundedClaims: string[];
  groundedClaims: string[];
}

export class FaithfulnessEvaluator {
  evaluateClaims(claims: string[], context: string): FaithfulnessResult {
    if (claims.length === 0) {
      return { score: 1.0, ungroundedClaims: [], groundedClaims: [] };
    }

    const contextNormalized = ` ${context.toLowerCase().replace(/[^a-z0-9]/g, " ")} `;
    const numbersInContext: string[] = context.match(/\b\d+\b/g) || [];

    const grounded: string[] = [];
    const ungrounded: string[] = [];

    for (const claim of claims) {
      const words = claim
        .toLowerCase()
        .replace(/[^a-z0-9]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3);

      const numbersInClaim: string[] = claim.match(/\b\d+\b/g) || [];
      const numbersMatch = numbersInClaim.every((num) =>
        numbersInContext.includes(num),
      );

      const matches = words.filter((w) => contextNormalized.includes(` ${w} `));
      const ratio = words.length > 0 ? matches.length / words.length : 1;

      if (ratio >= 0.7 && numbersMatch) {
        grounded.push(claim);
      } else {
        ungrounded.push(claim);
      }
    }

    return {
      score: grounded.length / claims.length,
      ungroundedClaims: ungrounded,
      groundedClaims: grounded,
    };
  }
}
