/**
 * Exercise 30.1 Solution: measure pass@k and pass^k from repeated trials.
 *
 * Each task was run n times. For a task with c successes out of n trials:
 * - pass@k is the chance that at least one of k trials drawn from the n passes:
 *   1 - C(n - c, k) / C(n, k) (Chen et al., 2021);
 * - pass^k is the chance that all k drawn trials pass: C(c, k) / C(n, k)
 *   (Yao et al., 2024, tau-bench).
 * Both are averaged over tasks. The prediction from a pooled pass rate, p^k,
 * is kept for comparison: it ignores that failures cluster on some tasks.
 */

export interface Reliability {
  k: number;
  pooledP: number;
  passAtK: number;
  passHatK: number;
  predictedPassHatK: number;
}

export function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

/** trials[t] holds the outcomes of every recorded trial of task t. */
export function measureReliability(
  trials: boolean[][],
  k: number,
): Reliability {
  if (trials.length === 0) throw new RangeError("no tasks");
  if (!Number.isInteger(k) || k < 1)
    throw new RangeError("k must be a positive integer");
  let atK = 0;
  let hatK = 0;
  let passed = 0;
  let runs = 0;
  for (const task of trials) {
    const n = task.length;
    if (n < k)
      throw new RangeError(
        `a task has ${n} trials; pass^${k} needs at least ${k}`,
      );
    const c = task.filter(Boolean).length;
    atK += 1 - comb(n - c, k) / comb(n, k);
    hatK += comb(c, k) / comb(n, k);
    passed += c;
    runs += n;
  }
  const pooledP = passed / runs;
  return {
    k,
    pooledP,
    passAtK: atK / trials.length,
    passHatK: hatK / trials.length,
    predictedPassHatK: pooledP ** k,
  };
}
