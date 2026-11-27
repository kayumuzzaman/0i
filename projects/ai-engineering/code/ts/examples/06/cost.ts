import { readFileSync } from "node:fs";

// Prices are USD per million tokens, read from the dated catalogue. Token counts are EXAMPLE values:
// a real app reads them from the API's usage fields.
type Rates = {
  priceIn: number;
  priceOut: number;
  priceCachedIn: number | null;
};
type Model = Rates & {
  id: string;
  longContext: (Rates & { aboveTokens: number }) | null;
};
type Usage = {
  inputTokens: number; // the whole prompt, cached tokens included
  cachedInputTokens: number;
  outputTokens: number;
  thinkingTokens: number; // billed here as output tokens
};

const catalogue = JSON.parse(
  readFileSync(
    new URL(
      "../../../../assets/data/chapter06-catalogue.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as { models: Model[] };

// #region cost
function calculateCost(model: Model, usage: Usage) {
  const long = model.longContext;
  const isLong = long !== null && usage.inputTokens > long.aboveTokens;
  const rates = isLong ? long : model; // a long prompt reprices the whole request
  if (usage.cachedInputTokens > 0 && rates.priceCachedIn === null) {
    throw new Error("no cached-input price confirmed for this model");
  }
  const uncached = usage.inputTokens - usage.cachedInputTokens;
  const uncachedUsd = (uncached / 1e6) * rates.priceIn;
  const cachedUsd =
    (usage.cachedInputTokens / 1e6) * (rates.priceCachedIn ?? 0);
  const outputUsd =
    ((usage.outputTokens + usage.thinkingTokens) / 1e6) * rates.priceOut;
  return {
    tier: isLong ? "long" : "standard",
    totalUsd: uncachedUsd + cachedUsd + outputUsd,
  };
}
// #endregion cost

const byId = (id: string) => {
  const found = catalogue.models.find((m) => m.id === id);
  if (!found) throw new Error(`unknown model ${id}`);
  return found;
};
const scenarios: [string, Usage, string[]][] = [
  [
    "20,000-token prompt, 15,000 cached, 600 output",
    {
      inputTokens: 20_000,
      cachedInputTokens: 15_000,
      outputTokens: 600,
      thinkingTokens: 0,
    },
    [
      "claude-sonnet-5-5",
      "claude-haiku-5-5",
      "gpt-6.2-sol",
      "gemini-4-hydrogen",
    ],
  ],
  [
    "150,000-token prompt, 120,000 cached, 800 output",
    {
      inputTokens: 150_000,
      cachedInputTokens: 120_000,
      outputTokens: 800,
      thinkingTokens: 0,
    },
    ["claude-haiku-5-5", "claude-sonnet-5-5"],
  ],
];
for (const [label, usage, ids] of scenarios) {
  console.log(label);
  for (const id of ids) {
    const r = calculateCost(byId(id), usage);
    console.log(
      `  ${id.padEnd(20)} ${r.tier.padEnd(9)} $${r.totalUsd.toFixed(6)}`,
    );
  }
}
