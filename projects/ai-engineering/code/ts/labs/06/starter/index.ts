import type { Call, Prices } from "../recorded.ts";

export type Row = {
  model: string;
  ok: boolean;
  text: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  stopReason: string;
  costUsd: number | null; // null when no price is known; never 0 for "unknown"
  error: string | null;
};

export async function compare(
  prompt: string,
  modelIds: string[],
  call: Call,
  prices: Prices,
): Promise<Row[]> {
  // Checkpoint 1: call every model with the prompt and return ONE row per model, in the order of
  //   `modelIds` (calls may finish in any order). Trim the answer and collapse runs of whitespace to
  //   one space. costUsd = inputTokens / 1e6 * priceIn + outputTokens / 1e6 * priceOut.
  // Checkpoint 2: a call that throws must not stop the others. Its row is
  //   { model, ok: false, text: "", inputTokens: 0, outputTokens: 0, latencyMs: 0,
  //     stopReason: "error", costUsd: null, error: <the message, or String(thrown)> }.
  //   A model missing from `prices` still succeeds, with costUsd null.
  //   Contract: `modelIds` empty, or containing a duplicate, rejects with an Error.
  void [prompt, modelIds, call, prices];
  throw new Error("Implement lab 06 compare");
}

export function table(rows: Row[]): string[][] {
  // Checkpoint 3: the first row is the header
  //   ["model", "status", "latency ms", "tokens in/out", "cost USD", "answer"].
  //   Then one row of strings per result: model; "ok" or `error: ${error}`; latencyMs;
  //   `${inputTokens}/${outputTokens}`; costUsd with 6 decimals, or "n/a" when null; the answer cut to
  //   its first 30 characters plus "…" when longer.
  //   A failed row shows "-" for latency, tokens and answer, and "n/a" for cost.
  //   Order: successful rows by ascending cost (unknown cost after known), then failed rows;
  //   rows that tie keep the order they were given in.
  void rows;
  throw new Error("Implement lab 06 table");
}
