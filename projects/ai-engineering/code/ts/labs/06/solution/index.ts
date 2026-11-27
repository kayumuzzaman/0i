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
  if (modelIds.length === 0) throw new Error("modelIds must not be empty");
  if (new Set(modelIds).size !== modelIds.length)
    throw new Error("modelIds must not repeat a model");
  // Promise.all keeps the order of its input, whatever order the calls finish in.
  return Promise.all(
    modelIds.map(async (model): Promise<Row> => {
      try {
        const r = await call(model, prompt);
        const price = Object.hasOwn(prices, model) ? prices[model] : undefined;
        return {
          model,
          ok: true,
          text: r.text.trim().replace(/\s+/g, " "),
          inputTokens: r.inputTokens,
          outputTokens: r.outputTokens,
          latencyMs: r.latencyMs,
          stopReason: r.stopReason,
          costUsd: price
            ? (r.inputTokens / 1e6) * price.priceIn +
              (r.outputTokens / 1e6) * price.priceOut
            : null,
          error: null,
        };
      } catch (thrown) {
        return {
          model,
          ok: false,
          text: "",
          inputTokens: 0,
          outputTokens: 0,
          latencyMs: 0,
          stopReason: "error",
          costUsd: null,
          error: thrown instanceof Error ? thrown.message : String(thrown),
        };
      }
    }),
  );
}

export function table(rows: Row[]): string[][] {
  const rank = (r: Row) => (!r.ok ? 2 : r.costUsd === null ? 1 : 0);
  const ordered = rows
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) =>
        rank(a.row) - rank(b.row) ||
        (rank(a.row) === 0
          ? (a.row.costUsd as number) - (b.row.costUsd as number)
          : 0) ||
        a.index - b.index,
    )
    .map((x) => x.row);
  return [
    ["model", "status", "latency ms", "tokens in/out", "cost USD", "answer"],
    ...ordered.map((r) =>
      r.ok
        ? [
            r.model,
            "ok",
            String(r.latencyMs),
            `${r.inputTokens}/${r.outputTokens}`,
            r.costUsd === null ? "n/a" : r.costUsd.toFixed(6),
            r.text.length > 30 ? `${r.text.slice(0, 30)}…` : r.text,
          ]
        : [r.model, `error: ${r.error}`, "-", "-", "n/a", "-"],
    ),
  ];
}
