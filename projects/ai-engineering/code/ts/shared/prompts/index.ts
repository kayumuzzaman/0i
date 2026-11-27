/**
 * The shared prompt layer, TypeScript side.
 *
 * Import it from a lab, an exercise or a project like this:
 *
 * ```ts
 * import { buildPrompt, PromptRegistry } from "../../shared/prompts/index.ts";
 * ```
 *
 * `code/py/shared/prompts/__init__.py` is the Python twin; the two agree name
 * for name and value for value.
 */

export {
  type BuildOptions,
  type BuiltPrompt,
  buildPrompt,
  canonicalText,
  estimateTokens,
  type PromptExample,
  type PromptParts,
  promptHash,
  SECTION_ORDER,
  type SectionName,
  utf8ByteLength,
} from "./builder.ts";
export { PromptRegistry, type PromptVersion } from "./registry.ts";
