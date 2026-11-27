/**
 * Exercise 10.1: watch a prompt grow.
 *
 * The shared prompt builder already counts the tokens of a prompt and prices
 * it. This exercise adds one option to it: a "read the docs first" instruction
 * that goes into the TASK section, so the reader can watch the token count and
 * the cost move.
 *
 * YOUR CHANGE: add a `readTheDocsFirst` option to `buildPrompt`.
 * - When it is true, the TASK section ends with the sentence
 *   "Read the documentation before you answer."
 * - When it is false or absent, the TASK section is exactly what it was.
 * - The sections, the order and the token count come from the shared builder.
 *   Do not write your own tokenizer.
 */
import {
  type BuildOptions,
  type BuiltPrompt,
  type PromptParts,
  buildPrompt as sharedBuildPrompt,
} from "../../../shared/prompts/index.ts";

/** The instruction the option adds to the TASK section. */
export const READ_THE_DOCS_FIRST = "Read the documentation before you answer.";

/** The options this exercise's builder takes. */
export type BuilderOptions = BuildOptions & {
  /**
   * When true, the TASK section ends with the "read the documentation before
   * you answer" instruction. The default is false.
   */
  readTheDocsFirst?: boolean;
};

/**
 * Build a prompt from its parts.
 *
 * YOUR CHANGE: when `options.readTheDocsFirst` is true, the TASK section must
 * end with `READ_THE_DOCS_FIRST`. Everything else comes from the shared builder.
 */
export function buildPrompt(
  parts: PromptParts,
  options: BuilderOptions = {},
): BuiltPrompt {
  const { readTheDocsFirst: _readTheDocsFirst, ...rest } = options;
  return sharedBuildPrompt(parts, rest);
}

/**
 * The change the instruction makes: how many tokens it adds and what it costs
 * at the given price.
 *
 * YOUR CHANGE: this must build the prompt twice, once with the instruction and
 * once without, and report the difference.
 */
export function instructionCost(
  _parts: PromptParts,
  _pricePerMillionTokens: number,
): { tokens: number; cost: number; tokensAdded: number; costAdded: number } {
  throw new Error("not implemented yet: build the prompt twice and compare");
}
