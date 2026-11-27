/**
 * Exercise 10.1, the reference solution: watch a prompt grow.
 *
 * The shared builder does the counting; this file only adds the instruction to
 * the TASK section and compares the two prompts.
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
 * Build a prompt from its parts, optionally adding the "read the docs first"
 * instruction to the TASK section.
 */
export function buildPrompt(
  parts: PromptParts,
  options: BuilderOptions = {},
): BuiltPrompt {
  const { readTheDocsFirst, ...rest } = options;
  if (!readTheDocsFirst) return sharedBuildPrompt(parts, rest);
  const task = parts.task ?? "";
  const withInstruction =
    task.length === 0
      ? READ_THE_DOCS_FIRST
      : `${task.trim()} ${READ_THE_DOCS_FIRST}`;
  return sharedBuildPrompt({ ...parts, task: withInstruction }, rest);
}

/**
 * The change the instruction makes: how many tokens it adds and what it costs
 * at the given price.
 */
export function instructionCost(
  parts: PromptParts,
  pricePerMillionTokens: number,
): { tokens: number; cost: number; tokensAdded: number; costAdded: number } {
  const without = buildPrompt(parts, { pricePerMillionTokens });
  const withInstruction = buildPrompt(parts, {
    pricePerMillionTokens,
    readTheDocsFirst: true,
  });
  return {
    tokens: withInstruction.tokens,
    cost: withInstruction.estimatedCost,
    tokensAdded: withInstruction.tokens - without.tokens,
    costAdded: withInstruction.estimatedCost - without.estimatedCost,
  };
}
