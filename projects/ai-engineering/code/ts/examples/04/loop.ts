// The next-token loop, with a lookup table standing in for the model.
// EXAMPLE scores, written for this chapter. A real model scores every token in its vocabulary
// from the whole context; this toy looks only at the last token.
const END = "<end>";
const VOCABULARY = [" sat", " on", " the", " mat", ".", END];
const TABLE: Record<string, number[]> = {
  " cat": [2.0, 0.1, 0.3, 0.2, 0.5, -1.0],
  " sat": [-1.0, 2.5, 0.4, 0.1, 0.8, 0.0],
  " on": [-1.0, -1.0, 3.0, 0.5, -0.5, -2.0],
  " the": [0.2, -1.0, -2.0, 2.2, -1.0, -2.0],
  " mat": [-0.5, 0.3, -1.0, -2.0, 2.4, 0.5],
  ".": [-2.0, -2.0, -1.0, -2.0, -2.0, 3.0],
};
const MAX_STEPS = 10;

/** One score per vocabulary token. Here: a lookup on the last token. */
function model(context: string[]): number[] {
  return TABLE[context.at(-1) ?? ""] ?? [];
}

// Python's repr of a string, so both tracks print the same text.
const show = (text: string) => `'${text}'`;

// #region loop
const tokens = ["The", " cat"];
for (let step = 1; step <= MAX_STEPS; step++) {
  const scores = model(tokens); // one score for every token in the vocabulary
  const best = scores.indexOf(Math.max(...scores)); // greedy; Ch 5 samples
  const next = VOCABULARY[best] ?? END;
  const score = scores[best]?.toFixed(1);
  console.log(
    `step ${step}: ${show(tokens.join(""))} -> ${show(next)} (${score})`,
  );
  if (next === END) break; // the model chose to stop
  tokens.push(next); // the output becomes part of the next input
}
// #endregion loop
console.log(`final: ${show(tokens.join(""))}`);
