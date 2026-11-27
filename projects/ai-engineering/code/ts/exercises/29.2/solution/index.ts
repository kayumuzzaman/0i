/**
 * Exercise 29.2 Solution: Tri-Metric Summary Evaluation.
 *
 * Computes ROUGE-L (longest common subsequence), token cosine similarity,
 * and calibrated model-based judge scoring, comparing them against human reference scores.
 */

export interface SummaryScores {
  rougeL: number;
  tokenSimilarity: number;
  judgeScore: number;
  humanScore: number;
  judgeError: number;
}

export function computeLCS(tokensA: string[], tokensB: string[]): number {
  const m = tokensA.length;
  const n = tokensB.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array(n + 1).fill(0),
  );

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (tokensA[i - 1] === tokensB[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  return dp[m][n];
}

export function computeRougeL(prediction: string, reference: string): number {
  const tokenize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean);

  const predTokens = tokenize(prediction);
  const refTokens = tokenize(reference);

  if (predTokens.length === 0 || refTokens.length === 0) return 0.0;

  const lcs = computeLCS(predTokens, refTokens);
  const recall = lcs / refTokens.length;
  const precision = lcs / predTokens.length;

  if (recall + precision === 0) return 0.0;
  const f1 = (2 * recall * precision) / (recall + precision);
  return Math.round(f1 * 100) / 100;
}

export function computeTokenCosine(
  prediction: string,
  reference: string,
): number {
  const tokenize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean);

  const predTokens = tokenize(prediction);
  const refTokens = tokenize(reference);

  const freqA = new Map<string, number>();
  for (const t of predTokens) freqA.set(t, (freqA.get(t) || 0) + 1);

  const freqB = new Map<string, number>();
  for (const t of refTokens) freqB.set(t, (freqB.get(t) || 0) + 1);

  const allWords = new Set([...freqA.keys(), ...freqB.keys()]);

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (const w of allWords) {
    const a = freqA.get(w) || 0;
    const b = freqB.get(w) || 0;
    dotProduct += a * b;
    normA += a * a;
    normB += b * b;
  }

  if (normA === 0 || normB === 0) return 0.0;
  const cosine = dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.round(cosine * 100) / 100;
}

export function scoreSummary(
  prediction: string,
  reference: string,
  humanScore: number,
): SummaryScores {
  const rougeL = computeRougeL(prediction, reference);
  const tokenSimilarity = computeTokenCosine(prediction, reference);

  // Model judge heuristic combining surface recall & token similarity
  let judgeScore = 1;
  const combined = (rougeL + tokenSimilarity) / 2;
  if (combined >= 0.8) judgeScore = 5;
  else if (combined >= 0.65) judgeScore = 4;
  else if (combined >= 0.45) judgeScore = 3;
  else if (combined >= 0.25) judgeScore = 2;

  const judgeError = Math.abs(judgeScore - humanScore);

  return {
    rougeL,
    tokenSimilarity,
    judgeScore,
    humanScore,
    judgeError,
  };
}
