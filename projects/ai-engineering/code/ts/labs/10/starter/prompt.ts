/**
 * YOUR CHANGE: build the prompt and keep its versions.
 *
 * The book's shared prompt layer already does this, in both languages:
 *
 *   TypeScript: import { buildPrompt, PromptRegistry } from "../../../shared/prompts/index.ts";
 *   Python:     from shared.prompts import buildPrompt, PromptRegistry
 *
 * Use it. Do not write a private copy: Chapter 11's context packer and Project B's
 * triage service use the same module, and a second implementation would put two
 * different token counts in the book.
 *
 * While you work, the two functions below are the ones the lab calls. Replace
 * their bodies with calls into the shared layer.
 */

/** One worked example inside a prompt. */
export type PromptExample = {
  /** What the model was given. */
  input: string;
  /** What the model was expected to answer. */
  output: string;
  /** An optional line saying what the example is there to show. */
  note?: string;
};

/**
 * The parts of a prompt. Every part is optional; a part that is absent or empty
 * contributes no section.
 */
export type PromptParts = {
  /** Who the model is. */
  role?: string;
  /** What the model has to do. */
  task?: string;
  /** Background the model needs. */
  context?: string;
  /** Worked examples. */
  examples?: readonly PromptExample[];
  /** Rules the answer must obey. */
  constraints?: readonly string[];
  /** The shape of the answer. */
  outputFormat?: string;
};

/** One section of a built prompt. */
export type PromptSection = {
  /** The section's name, such as "TASK". */
  name: string;
  /** The section's text, without the heading. */
  text: string;
  /** The heading the section carries. */
  heading: string;
  /** The section's estimated token count. */
  tokens: number;
};

/** A built prompt, with its sections and its price. */
export type BuiltPrompt = {
  /** The assembled prompt. */
  text: string;
  /** The sections, in the order they appear in `text`. */
  sections: PromptSection[];
  /** The estimated token count of `text`. */
  tokens: number;
  /** What `tokens` would cost, in US dollars. */
  estimatedCost: number;
};

/** How to build the prompt. */
export type BuildOptions = {
  /** The price of one million input tokens, in US dollars. */
  pricePerMillionTokens?: number;
  /** The blank line between sections. */
  separator?: string;
  /** The heading each section carries. */
  headingStyle?: "markdown" | "plain";
};

/**
 * Build a prompt from its parts.
 *
 * The sections always come out in this order: ROLE, TASK, CONTEXT, EXAMPLES,
 * CONSTRAINTS, OUTPUT FORMAT. A part that is missing or empty contributes no
 * section.
 */
export function buildPrompt(
  _parts: PromptParts,
  _options: BuildOptions = {},
): BuiltPrompt {
  throw new Error(
    "not implemented yet: use the shared prompt builder (shared/prompts)",
  );
}

/** One registered version of a prompt. */
export type PromptVersion = {
  /** The id the prompt was registered under. */
  id: string;
  /** The version number, counting from 1 for each id. */
  version: number;
  /** The content hash of the prompt's parts. */
  hash: string;
  /** The prompt's parts, exactly as they were registered. */
  parts: PromptParts;
};

/**
 * A registry of prompt versions.
 *
 * Registering the same content again under the same id does not create a
 * duplicate; registering different content adds the next version and keeps the
 * earlier ones, so the history stays inspectable.
 */
export class PromptRegistry {
  register(_id: string, _parts: PromptParts): PromptVersion {
    throw new Error(
      "not implemented yet: use the shared prompt registry (shared/prompts)",
    );
  }
  get(_id: string, _version?: number): PromptVersion | undefined {
    throw new Error(
      "not implemented yet: use the shared prompt registry (shared/prompts)",
    );
  }
  list(_id?: string): PromptVersion[] {
    throw new Error(
      "not implemented yet: use the shared prompt registry (shared/prompts)",
    );
  }
  count(_id?: string): number {
    throw new Error(
      "not implemented yet: use the shared prompt registry (shared/prompts)",
    );
  }
  ids(): string[] {
    throw new Error(
      "not implemented yet: use the shared prompt registry (shared/prompts)",
    );
  }
}
