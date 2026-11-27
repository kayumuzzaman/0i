// Regenerates chapter04-reference.json: the values the browser playgrounds must reproduce.
// Run from code/ts:  pnpm exec tsx ../../tools/site-tests/fixtures/generate-chapter04-reference.ts
// Tokens come from code/ts/examples/04/tokenizer.ts, cost from the exercise 04.1 solution, and the
// attention weights from the attend() of code/ts/examples/04/attention.ts (copied, because that file
// runs its demo on import).
import { readFileSync, writeFileSync } from "node:fs";
import { estimateCost } from "../../../code/ts/exercises/04.1/solution/index.ts";
import { encode, loadVocab, piece } from "../../../code/ts/examples/04/tokenizer.ts";

const vocab = loadVocab();
const dataFile = new URL("../../../assets/data/chapter04-playgrounds.js", import.meta.url);
const data = new Function("window", `${readFileSync(dataFile, "utf8")}; return window.CHAPTER04_PLAYGROUNDS;`)({}) as {
  attention: { tokens: string[]; queries: number[][]; keys: number[][] };
  prices: { label: string; inputPerMTok: number; outputPerMTok: number }[];
};

function attend(query: number[], keys: number[][]): number[] {
  const scale = Math.sqrt(query.length);
  const scores = keys.map((key) => key.reduce((sum, k, i) => sum + k * (query[i] ?? 0), 0) / scale);
  const top = Math.max(...scores);
  const weights = scores.map((s) => Math.exp(s - top));
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
}

const texts = [
  "The model reads tokens, not words.",
  "Tokenization",
  " the the the",
  "x = 4096",
  "日本語",
  "🦊",
  "Count the tokens before you send a request, and the cost is easy to estimate.",
  "Shipped it 🚀🎉 thanks team 🙌",
];
const tokens = texts.map((text) => {
  const ids = encode(text, vocab);
  return { text, ids, count: ids.length, pieces: ids.map((id) => piece(id, vocab)) };
});

const { queries, keys } = data.attention;
const attention = {
  tokens: data.attention.tokens,
  masked: queries.map((q, i) => {
    const row = attend(q, keys.slice(0, i + 1));
    return [...row, ...Array(keys.length - row.length).fill(null)];
  }),
  unmasked: queries.map((q) => attend(q, keys)),
};

const cost = [
  { text: texts[0] as string, outputTokens: 100 },
  { text: texts[6] as string, outputTokens: 7 },
].map(({ text, outputTokens }) => {
  const inputTokens = encode(text, vocab).length;
  return {
    text,
    inputTokens,
    outputTokens,
    lines: data.prices.map((p) => ({
      label: p.label,
      usd: estimateCost(inputTokens, outputTokens, p).toFixed(6),
    })),
  };
});

const out = new URL("./chapter04-reference.json", import.meta.url);
writeFileSync(out, `${JSON.stringify({ tokens, attention, cost }, null, 2)}\n`);
console.log("wrote", out.pathname);
