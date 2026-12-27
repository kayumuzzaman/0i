/**
 * Exercise 36.2 starter: choose a review threshold you can defend.
 *
 * Drafts at or above the threshold are sent without review; the rest go to a
 * person. Implement:
 * - `wilsonLower(successes, n)`: the lower end of the 95% Wilson score
 *   interval (z = 1.96); 0 when `n` is 0.
 * - `chooseThreshold(drafts, target, minSent)`: try every distinct score in
 *   `drafts` as a threshold, lowest first. Return the first one where at least
 *   `minSent` drafts are sent and the Wilson lower bound of their share
 *   correct is at least `target`; `null` if there is none. `reviewShare` is
 *   the share of all drafts that go to a person.
 */

export interface ThresholdChoice {
  threshold: number;
  sent: number;
  correct: number;
  lowerBound: number;
  reviewShare: number;
}

export function wilsonLower(successes: number, n: number, _z = 1.96): number {
  // TODO: the Wilson score interval's lower end.
  return n ? successes / n : 0;
}

export function chooseThreshold(
  _drafts: [number, boolean][],
  _target: number,
  _minSent: number,
): ThresholdChoice | null {
  // TODO: lowest threshold whose sent drafts pass on the lower bound.
  return null;
}
