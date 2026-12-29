/**
 * Exercise 36.2 solution: choose a review threshold you can defend.
 *
 * Drafts at or above the threshold are sent without review; the rest go to a
 * person. Pick the lowest threshold whose sent drafts are correct often
 * enough, judged by the lower end of the 95% Wilson interval rather than by
 * the raw share, and only when enough drafts are sent for the estimate to
 * mean anything.
 */

export interface ThresholdChoice {
  threshold: number;
  sent: number;
  correct: number;
  lowerBound: number;
  reviewShare: number;
}

export function wilsonLower(successes: number, n: number, z = 1.96): number {
  if (n === 0) return 0;
  const p = successes / n;
  const centre = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return (centre - margin) / (1 + (z * z) / n);
}

/** Try every distinct score as a threshold, lowest first. */
export function chooseThreshold(
  drafts: [number, boolean][],
  target: number,
  minSent: number,
): ThresholdChoice | null {
  const thresholds = [...new Set(drafts.map(([score]) => score))].sort(
    (a, b) => a - b,
  );
  for (const t of thresholds) {
    const sent = drafts.filter(([score]) => score >= t).map(([, ok]) => ok);
    if (sent.length < minSent) break; // higher thresholds only send fewer drafts
    const correct = sent.filter(Boolean).length;
    const lowerBound = wilsonLower(correct, sent.length);
    if (lowerBound >= target) {
      return {
        threshold: t,
        sent: sent.length,
        correct,
        lowerBound,
        reviewShare: 1 - sent.length / drafts.length,
      };
    }
  }
  return null;
}
