/**
 * Exercise 10.3: self-consistency.
 *
 * Self-consistency asks the same question several times at a temperature above
 * zero and takes the majority answer. If the samples mostly agree, the single
 * sample was probably right; if they disagree, the model was guessing.
 *
 * YOUR CHANGE: implement `selfConsistency` and `agreementRate`.
 * - `selfConsistency(samples)` takes the answers from `n` runs of the same
 *   question and returns the majority answer, the number of votes it got and
 *   how many samples there were in all.
 *   The samples are strings; the answer is one of them.
 *   With no samples, the answer is the empty string and the votes are 0.
 *   When two answers tie, the one that appeared first in the samples wins.
 * - `agreementRate(samples)` returns the share of samples that carry the
 *   majority answer, from 0 to 1. With no samples it returns 0.
 * - `compare(samples, correct)` returns the majority answer, the agreement
 *   rate, the accuracy of the *single first sample* against `correct` (1 or 0)
 *   and the accuracy of the majority answer against `correct` (1 or 0).
 */
export type SelfConsistency = {
  /** The majority answer, or the empty string when there are no samples. */
  answer: string;
  /** How many samples carry the majority answer. */
  votes: number;
  /** How many samples there were in all. */
  samples: number;
};

/** The majority answer of a set of samples, and how many votes it got. */
export function selfConsistency(_samples: readonly string[]): SelfConsistency {
  throw new Error("not implemented yet");
}

/** The share of samples that carry the majority answer, from 0 to 1. */
export function agreementRate(_samples: readonly string[]): number {
  throw new Error("not implemented yet");
}

/** Self-consistency next to the accuracy of one sample. */
export function compare(
  _samples: readonly string[],
  _correct: string,
): {
  answer: string;
  agreement: number;
  singleAccuracy: number;
  majorityAccuracy: number;
} {
  throw new Error("not implemented yet");
}
