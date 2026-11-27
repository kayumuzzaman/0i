export type Provider = "anthropic" | "openai" | "gemini";
export type ReasoningView = {
  summaries: string[]; // readable summary texts, trimmed, in response order
  reasoningTokens: number; // billed reasoning tokens the response reports, or 0
  hidden: boolean; // reasoning was billed but no summary text came back
};

/**
 * A reasoning summary viewer for three response shapes (trimmed to the
 * fields used here):
 *
 * anthropic (Messages): `content` is a list of blocks. A block with
 *   type "thinking" carries its summary in `thinking` (an empty string when
 *   display is "omitted"). Tokens: usage.output_tokens_details.thinking_tokens.
 * openai (Responses): `output` is a list of items. An item with type
 *   "reasoning" has a `summary` list; each element with type "summary_text"
 *   carries `text`. Tokens: usage.output_tokens_details.reasoning_tokens.
 * gemini (Interactions): `steps` is a list. A step with type "thought" has an
 *   optional `summary` list; each element with type "text" carries `text`.
 *   Tokens: usage.total_thought_tokens.
 *
 * Collect every nonblank summary text, trimmed, in order; skip blank ones and
 * any other block, item or step type. A missing usage or token field counts as
 * 0. `hidden` is true exactly when there are no summaries but reasoningTokens
 * is above 0.
 *
 * Throw an Error (the wording is yours) for an unknown provider, or when the
 * response is not an object whose list field (`content`, `output` or `steps`)
 * is an array.
 */
type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Where each provider keeps its list, which entries hold reasoning, how to
// read their texts, and where the billed reasoning-token count lives.
const SHAPES: Record<
  Provider,
  {
    list: string;
    texts: (entry: Json) => unknown[];
    tokens: (usage: Json) => unknown;
  }
> = {
  anthropic: {
    list: "content",
    texts: (b) => (b.type === "thinking" ? [b.thinking] : []),
    tokens: (u) =>
      (u.output_tokens_details as Json | undefined)?.thinking_tokens,
  },
  openai: {
    list: "output",
    texts: (item) =>
      item.type === "reasoning" && Array.isArray(item.summary)
        ? item.summary
            .filter((s) => isObject(s) && s.type === "summary_text")
            .map((s) => s.text)
        : [],
    tokens: (u) =>
      (u.output_tokens_details as Json | undefined)?.reasoning_tokens,
  },
  gemini: {
    list: "steps",
    texts: (step) =>
      step.type === "thought" && Array.isArray(step.summary)
        ? step.summary
            .filter((s) => isObject(s) && s.type === "text")
            .map((s) => s.text)
        : [],
    tokens: (u) => u.total_thought_tokens,
  },
};

export function viewReasoning(
  provider: Provider,
  response: unknown,
): ReasoningView {
  if (!Object.hasOwn(SHAPES, provider)) {
    throw new Error(`unknown provider ${String(provider)}`);
  }
  const shape = SHAPES[provider];
  const list = isObject(response) ? response[shape.list] : undefined;
  if (!Array.isArray(list)) {
    throw new Error(`a ${provider} response needs a ${shape.list} list`);
  }
  const summaries = list
    .filter(isObject)
    .flatMap(shape.texts)
    .filter((t): t is string => typeof t === "string" && t.trim() !== "")
    .map((t) => t.trim());
  const usage =
    isObject(response) && isObject(response.usage) ? response.usage : {};
  const counted = shape.tokens(usage);
  const reasoningTokens = typeof counted === "number" ? counted : 0;
  return {
    summaries,
    reasoningTokens,
    hidden: summaries.length === 0 && reasoningTokens > 0,
  };
}

/**
 * Format a view for a user, exactly as follows (N is reasoningTokens):
 * - no summaries and N is 0:  "No reasoning on this turn."
 * - hidden:                   "Reasoning hidden (N tokens billed)."
 * - otherwise: the line "Reasoning summary (N tokens billed):" followed by one
 *   line per summary, "- " plus the summary with each run of whitespace
 *   (including newlines) collapsed to one space. Lines join with "\n".
 * N is written with no thousands separator.
 */
export function formatReasoning(view: ReasoningView): string {
  const n = view.reasoningTokens;
  if (view.summaries.length === 0) {
    return n === 0
      ? "No reasoning on this turn."
      : `Reasoning hidden (${n} tokens billed).`;
  }
  const lines = view.summaries.map((s) => `- ${s.replace(/\s+/g, " ")}`);
  return [`Reasoning summary (${n} tokens billed):`, ...lines].join("\n");
}
