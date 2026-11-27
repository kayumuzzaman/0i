export type Part = { name: string; text: string };
export type Row = { name: string; tokens: number };
export type Report = {
  rows: Row[];
  input: number;
  reserve: number;
  remaining: number;
  fits: boolean;
  largest: string | null;
};

/**
 * A token-budget report: how much of a context window each part of a request uses.
 *
 * `count` returns the token count of one text (in the chapter, the teaching tokenizer).
 * Call it once per part. `rows` keep the input order. `input` is the sum of the rows,
 * `remaining` is window - input - reserve (negative when over), and `fits` is true exactly
 * when `remaining` is zero or more. `largest` names the part with the most tokens (the
 * first one on a tie), or is null when there are no parts.
 *
 * Contract (the tests check exactly this): throw an Error when the window is not a
 * positive safe integer, the reserve is not a nonnegative safe integer, a name is blank
 * or repeated, or `count` returns anything but a nonnegative safe integer.
 */
export function budgetReport(
  parts: Part[],
  count: (text: string) => number,
  window: number,
  reserve: number,
): Report {
  // TODO: validate the limits, count each part once, then total and compare.
  void [parts, count, window, reserve];
  throw new Error("Implement budgetReport");
}
