export type Completion = { text: string; reason: string };
export type Answer = { answer: string; sources: string[] };
export type Complete = (maxOutput: number) => Promise<Completion>;

export async function recover(
  complete: Complete,
  initial: number,
  ceiling: number,
): Promise<Answer> {
  // Contract (the tests check exactly this):
  // - Throw an Error for: invalid limits, any reason other than stop or length,
  //   malformed JSON, and a schema violation.
  // - When the budget is exhausted (a second length stop, or length at the ceiling),
  //   throw an Error whose message contains the word "truncated".
  // - An error thrown by `complete` propagates unchanged and is never retried.
  // TODO: inspect reason before parsing; regenerate at most once on length only.
  // Validate exact keys, a nonblank answer, and a nonempty array of nonblank sources.
  void [complete, initial, ceiling];
  throw new Error("Implement exercise 05.2");
}
