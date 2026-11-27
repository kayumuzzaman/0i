import type { Completion } from "../complete.ts";
export type Summary = {
  runs: number;
  completed: number;
  unique: number;
  meanWords: number;
};
export function summarize(rows: Completion[]): Summary {
  if (rows.length === 0) throw new Error("no observations");
  const accepted = rows
    .filter((r) => r.reason === "stop" && r.text.trim())
    .map((r) => r.text.trim().replace(/\s+/g, " "));
  return {
    runs: rows.length,
    completed: accepted.length,
    unique: new Set(accepted).size,
    meanWords: accepted.length
      ? accepted.reduce((sum, text) => sum + text.split(" ").length, 0) /
        accepted.length
      : 0,
  };
}
