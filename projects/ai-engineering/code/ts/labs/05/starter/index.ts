import type { Completion } from "../complete.ts";
export type Summary = {
  runs: number;
  completed: number;
  unique: number;
  meanWords: number;
};
export function summarize(rows: Completion[]): Summary {
  // Checkpoint 1: count all trials, then select nonblank stop responses.
  // Checkpoint 2: collapse whitespace (not case); count distinct complete texts.
  // Checkpoint 3: mean whitespace-delimited words across complete responses only.
  // Contract: an empty `rows` list throws an Error (the message wording is yours).
  void rows;
  throw new Error("Implement lab 05 summarize");
}
