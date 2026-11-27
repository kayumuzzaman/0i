export type Provider = "anthropic" | "openai" | "gemini";
export type ReasoningView = {
  summaries: string[]; // readable summary texts, trimmed, in response order
  reasoningTokens: number; // billed reasoning tokens the response reports, or 0
  hidden: boolean; // reasoning was billed but no summary text came back
};

/**
 * Build a reasoning summary viewer for three response shapes (trimmed to the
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
export function viewReasoning(
  provider: Provider,
  response: unknown,
): ReasoningView {
  void provider;
  void response;
  throw new Error("Implement viewReasoning");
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
  void view;
  throw new Error("Implement formatReasoning");
}
