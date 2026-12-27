/**
 * Exercise 43.3 Solution: Model Migration Evaluator
 */

export interface MigrationResult {
  promote: boolean;
  delta: number;
}

export function evaluateMigration(
  baselineScores: number[],
  candidateScores: number[],
  minDelta: number,
): MigrationResult {
  const bAvg =
    baselineScores.reduce((a, b) => a + b, 0) / (baselineScores.length || 1);
  const cAvg =
    candidateScores.reduce((a, b) => a + b, 0) / (candidateScores.length || 1);
  const delta = Number((cAvg - bAvg).toFixed(4));
  // No scores on either side is no evidence: never promote on it.
  const hasScores = baselineScores.length > 0 && candidateScores.length > 0;
  return {
    promote: hasScores && delta >= minDelta,
    delta,
  };
}
