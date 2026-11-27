// Contract (the tests check exactly this): every function throws an Error for invalid
// input (empty or non-finite scores, negative or non-finite temperature, k not a
// nonnegative integer, p outside (0, 1], a bad probability vector, u outside [0, 1)).
// The message wording is yours.
export function softmax(scores: number[], temperature = 1): number[] {
  // TODO: stable exponentiation; zero temperature is greedy (first tied index).
  void [scores, temperature];
  throw new Error("Implement softmax");
}

export function distribution(
  scores: number[],
  temperature = 1,
  k = 0,
  p = 1,
): number[] {
  // TODO: temperature -> top-k -> normalize -> top-p -> normalize.
  void [scores, temperature, k, p];
  throw new Error("Implement distribution");
}

export function draw(probabilities: number[], u: number): number {
  // TODO: validate a probability vector and u in [0,1), then invert its CDF.
  void [probabilities, u];
  throw new Error("Implement draw");
}
