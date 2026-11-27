/**
 * Exercise 10.3, the reference solution: self-consistency.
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
export function selfConsistency(samples: readonly string[]): SelfConsistency {
  if (samples.length === 0) {
    return { answer: "", votes: 0, samples: 0 };
  }
  const counts = new Map<string, number>();
  // Map preserves insertion order, so the first answer to reach a count wins a tie.
  for (const sample of samples) {
    counts.set(sample, (counts.get(sample) ?? 0) + 1);
  }
  let answer = samples[0] as string;
  let votes = 0;
  for (const [candidate, count] of counts) {
    if (count > votes) {
      answer = candidate;
      votes = count;
    }
  }
  return { answer, votes, samples: samples.length };
}

/** The share of samples that carry the majority answer, from 0 to 1. */
export function agreementRate(samples: readonly string[]): number {
  const { votes, samples: total } = selfConsistency(samples);
  return total === 0 ? 0 : votes / total;
}

/** Self-consistency next to the accuracy of one sample. */
export function compare(
  samples: readonly string[],
  correct: string,
): {
  answer: string;
  agreement: number;
  singleAccuracy: number;
  majorityAccuracy: number;
} {
  const { answer } = selfConsistency(samples);
  const first = samples[0];
  return {
    answer,
    agreement: agreementRate(samples),
    singleAccuracy: samples.length === 0 ? 0 : first === correct ? 1 : 0,
    majorityAccuracy: answer === "" ? 0 : answer === correct ? 1 : 0,
  };
}
