/**
 * The solution: the book's shared prompt layer, used as it is.
 *
 * There is no private copy here. `code/ts/shared/prompts/` holds the one
 * implementation Chapter 10, Chapter 11 and Project B all use, and its Python
 * twin lives at `code/py/shared/prompts/`. This file only re-exports it, so the
 * lab's call sites read the same in both languages.
 */
export {
  type BuildOptions,
  type BuiltPrompt,
  buildPrompt,
  canonicalText,
  estimateTokens,
  type PromptExample,
  type PromptParts,
  PromptRegistry,
  type PromptVersion,
  promptHash,
  SECTION_ORDER,
  type SectionName,
} from "../../../shared/prompts/index.ts";
