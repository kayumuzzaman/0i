// EXAMPLE usage numbers, in each provider's documented usage shape. The price
// is an EXAMPLE too: 15 US dollars per million output tokens.
const OUTPUT_USD_PER_MTOK = 15;

const usages = {
  anthropic: {
    input_tokens: 25,
    output_tokens: 348,
    output_tokens_details: { thinking_tokens: 312 },
  },
  openai: {
    input_tokens: 75,
    output_tokens: 1186,
    output_tokens_details: { reasoning_tokens: 1024 },
  },
  gemini: {
    total_input_tokens: 62,
    total_output_tokens: 171,
    total_thought_tokens: 297,
  },
};

type Usage = Record<string, number | Record<string, number>>;
const num = (value: unknown): number => (typeof value === "number" ? value : 0);
const details = (u: Usage): Record<string, number> =>
  (u.output_tokens_details as Record<string, number> | undefined) ?? {};

// #region billed
function billedOutput(provider: string, u: Usage) {
  if (provider === "gemini") {
    // Thought tokens are reported apart from output tokens; both are paid for.
    const reasoning = num(u.total_thought_tokens);
    const visible = num(u.total_output_tokens);
    return { reasoning, visible, billed: reasoning + visible };
  }
  // Claude and OpenAI: output_tokens already includes the reasoning tokens.
  const key = provider === "anthropic" ? "thinking_tokens" : "reasoning_tokens";
  const billed = num(u.output_tokens);
  const reasoning = num(details(u)[key]);
  return { reasoning, visible: billed - reasoning, billed };
}
// #endregion billed

for (const [provider, usage] of Object.entries(usages)) {
  const { reasoning, visible, billed } = billedOutput(provider, usage);
  const cost = (billed * OUTPUT_USD_PER_MTOK) / 1_000_000;
  console.log(
    `${provider.padEnd(10)} reasoning ${String(reasoning).padStart(4)}  visible ${String(visible).padStart(4)}  billed ${String(billed).padStart(4)}  $${cost.toFixed(5)}`,
  );
}
