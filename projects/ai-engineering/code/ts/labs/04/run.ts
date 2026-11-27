// Lab 04 report: tokens per sample and the cost of an EXAMPLE workload. Offline; no API calls.
// Run from code/ts: pnpm exec tsx labs/04/run.ts [--solution]
import { PRICES } from "./prices.ts";
import { loadVocab } from "./vocab.ts";

const args = process.argv.slice(2);
if (!(args.length === 0 || (args.length === 1 && args[0] === "--solution"))) {
  console.error("usage: run.ts [--solution]");
  process.exit(2);
}
const { countTokens, estimateCost } = (await import(
  args[0] ? "./solution/index.ts" : "./starter/index.ts"
)) as typeof import("./solution/index.ts");

const SAMPLES: Record<string, string> = {
  English:
    "Count the tokens before you send a request, and the cost is easy to estimate.",
  Japanese:
    "リクエストを送る前にトークンを数えれば、コストは簡単に見積もれます。",
  Emoji: "Shipped it 🚀🎉 thanks team 🙌",
  Code: "for (const part of parts) total += count(part.text);",
};
const REQUESTS = 1_000;
const OUTPUT_TOKENS = 100;

const vocab = loadVocab();
console.log("Teaching tokenizer counts, not a provider's. EXAMPLE workload:");
console.log(
  `${REQUESTS.toLocaleString("en-US")} requests, each with the sample as input and ${OUTPUT_TOKENS} output tokens.`,
);
const counts = new Map(
  Object.entries(SAMPLES).map(([name, text]) => [
    name,
    countTokens(text, vocab),
  ]),
);
for (const [name, text] of Object.entries(SAMPLES)) {
  const chars = [...text].length; // code points, as Python counts them
  console.log(
    `${name.padEnd(9)} ${String(chars).padStart(3)} chars ${String(counts.get(name)).padStart(3)} tokens`,
  );
}
for (const price of PRICES) {
  console.log(`${price.label} (checked ${price.checked}):`);
  for (const name of Object.keys(SAMPLES)) {
    const cost =
      REQUESTS * estimateCost(counts.get(name) ?? 0, OUTPUT_TOKENS, price);
    console.log(`  ${name.padEnd(9)} $${cost.toFixed(4)}`);
  }
}
