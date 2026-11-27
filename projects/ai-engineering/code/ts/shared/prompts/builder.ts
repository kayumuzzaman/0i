/**
 * The shared prompt builder: the one place in the book that turns a prompt's
 * parts into text, counts its tokens and prices it.
 *
 * Chapter 10's lab, Chapter 11's context packer and Project B's triage service
 * all build their prompts here, so they all order their sections the same way
 * and all quote the same token count.
 *
 * The Python twin lives in `code/py/shared/prompts/builder.py`. The two agree
 * name for name, argument for argument, and value for value.
 *
 * Everything here is pure: no clock, no I/O, no network, no dependencies.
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
 * The parts of a prompt. Every part is optional; a part that is absent or
 * empty contributes no section.
 */
export type PromptParts = {
  /** Who the model is. Becomes the `ROLE` section. */
  role?: string;
  /** What the model has to do. Becomes the `TASK` section. */
  task?: string;
  /** Background the model needs. Becomes the `CONTEXT` section. */
  context?: string;
  /** Worked examples. Become one `EXAMPLES` section. */
  examples?: readonly PromptExample[];
  /** Rules the answer must obey. Become one `CONSTRAINTS` section. */
  constraints?: readonly string[];
  /** The shape of the answer. Becomes the `OUTPUT FORMAT` section. */
  outputFormat?: string;
};

/** One section of a built prompt. */
export type PromptSection = {
  /** The section's name, such as `TASK`. */
  name: string;
  /** The section's text, without the heading. */
  text: string;
  /** The heading the section carries in the assembled prompt. */
  heading: string;
  /** `estimateTokens` of this section's text. */
  tokens: number;
};

/** How to build the prompt. */
export type BuildOptions = {
  /**
   * The price of one million input tokens, in US dollars. Chapter 6's dated
   * catalogue holds the real prices; the builder never reads a file, so the
   * caller passes the price in. The default is 0, which makes `estimatedCost` 0.
   */
  pricePerMillionTokens?: number;
  /**
   * The blank line between sections. The default is a blank line (`\n\n`).
   */
  separator?: string;
  /**
   * The heading each section carries. The default is `## NAME` for every
   * section, which is what the book's prompts use.
   */
  headingStyle?: "markdown" | "plain";
};

/** A built prompt, with its sections and its price. */
export type BuiltPrompt = {
  /** The assembled prompt, ready to send. */
  text: string;
  /** The sections, in the order they appear in `text`. */
  sections: PromptSection[];
  /**
   * The estimated token count of `text`.
   *
   * This is an **approximation**, not a provider's count: see
   * `estimateTokens`. It is deterministic, it is reproducible offline, and the
   * TypeScript and Python versions return the same number for the same text.
   */
  tokens: number;
  /**
   * What `tokens` would cost at `pricePerMillionTokens`, in US dollars.
   * 0 when no price was given.
   */
  estimatedCost: number;
};

/** The section names, in the order `buildPrompt` puts them in. */
export const SECTION_ORDER = [
  "ROLE",
  "TASK",
  "CONTEXT",
  "EXAMPLES",
  "CONSTRAINTS",
  "OUTPUT FORMAT",
] as const;

/** The name of a section. */
export type SectionName = (typeof SECTION_ORDER)[number];

/**
 * The number of UTF-8 bytes a string takes.
 *
 * A lone surrogate is counted as the three bytes of U+FFFD, which is what
 * `TextEncoder` does in the browser and what the Python twin does, so the two
 * languages agree even on text that is not valid Unicode.
 */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0) as number;
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

/**
 * An estimate of how many tokens a text is worth.
 *
 * **This is an approximation, not a provider's tokenizer.** A byte-level BPE
 * (Chapter 4's teaching tokenizer is one) merges common byte pairs, so a real
 * count depends on the model's vocabulary. This function uses the rule that is
 * easy to state, easy to check on paper and identical in TypeScript and Python:
 *
 * > `tokens = ceil(utf8 bytes / 4)`, and 0 for an empty string.
 *
 * For English prose that lands close to the usual "about four characters per
 * token" rule of thumb. For text in a script that uses three bytes per
 * character it over-counts, because a real tokenizer charges roughly one token
 * per character there.
 *
 * The number is deterministic: the same text always gives the same count, with
 * no network, no model and no API key.
 */
export function estimateTokens(text: string): number {
  if (typeof text !== "string") throw new TypeError("text must be a string");
  if (text.length === 0) return 0;
  const bytes = utf8ByteLength(text);
  return Math.ceil(bytes / 4);
}

/**
 * The content hash of a prompt: a 64-bit FNV-1a digest of its canonical text,
 * as sixteen lowercase hex characters.
 *
 * This is a **non-cryptographic** hash. It is there so that a prompt's history
 * can be inspected and two versions compared cheaply; it is not a security
 * measure. (Chapter 6's `hashlib` and Node's `node:crypto` hold SHA-256 if a
 * security-grade digest is wanted.)
 *
 * The canonical text is the prompt's parts joined by a newline, in the fixed
 * order `ROLE`, `TASK`, `CONTEXT`, `EXAMPLES`, `CONSTRAINTS`, `OUTPUT FORMAT`,
 * with the examples rendered as `input -> output` lines. It does not depend on
 * the separator or the heading style, so the same parts always hash the same.
 */
export function promptHash(parts: PromptParts): string {
  const text = canonicalText(parts);
  // FNV-1a, 64-bit, over the UTF-8 bytes of the canonical text.
  const bytes = new TextEncoder().encode(text);
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (const byte of bytes) {
    hash = (hash ^ BigInt(byte)) & mask;
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0");
}

/**
 * The canonical text of a prompt: its parts, in a fixed order, with the
 * examples rendered one per line.
 */
export function canonicalText(parts: PromptParts): string {
  if (parts === null || typeof parts !== "object") {
    throw new TypeError("expected a PromptParts object");
  }
  const lines: string[] = [];
  const push = (name: SectionName, value: string | undefined): void => {
    if (value === undefined) return;
    if (typeof value !== "string") {
      throw new TypeError(`${name.toLowerCase()} must be a string`);
    }
    const trimmed = value.trim();
    if (trimmed.length === 0) return;
    lines.push(`${name}\n${trimmed}`);
  };
  push("ROLE", parts.role);
  push("TASK", parts.task);
  push("CONTEXT", parts.context);
  if (Array.isArray(parts.examples)) {
    const rendered = parts.examples.map((example) => {
      if (
        example === null ||
        typeof example !== "object" ||
        typeof example.input !== "string" ||
        typeof example.output !== "string"
      ) {
        throw new TypeError("expected { input, output } examples");
      }
      const note =
        typeof example.note === "string" && example.note.trim().length > 0
          ? ` (${example.note.trim()})`
          : "";
      return `${example.input} -> ${example.output}${note}`;
    });
    if (rendered.length > 0) {
      lines.push(`EXAMPLES\n${rendered.join("\n")}`);
    }
  }
  if (Array.isArray(parts.constraints)) {
    const rendered = parts.constraints.map((constraint) => {
      if (typeof constraint !== "string") {
        throw new TypeError("expected string constraints");
      }
      const trimmed = constraint.trim();
      return trimmed.length === 0 ? "" : `- ${trimmed}`;
    });
    const kept = rendered.filter((line) => line.length > 0);
    if (kept.length > 0) lines.push(`CONSTRAINTS\n${kept.join("\n")}`);
  }
  push("OUTPUT FORMAT", parts.outputFormat);
  return lines.join("\n");
}

function headingFor(name: SectionName, style: "markdown" | "plain"): string {
  return style === "plain" ? name : `## ${name}`;
}

/**
 * Build a prompt from its parts.
 *
 * The sections always come out in this order: `ROLE`, `TASK`, `CONTEXT`,
 * `EXAMPLES`, `CONSTRAINTS`, `OUTPUT FORMAT`. A part that is missing, empty or
 * only whitespace contributes no section, so the prompt never carries an empty
 * heading.
 *
 * `tokens` is `estimateTokens(text)` for the whole prompt. Each section also
 * carries its own token count; those do not add up to the total, because the
 * blank lines between the sections are counted once, in the total.
 *
 * `estimatedCost` is `tokens / 1e6 * pricePerMillionTokens`. With no price
 * given it is 0.
 */
export function buildPrompt(
  parts: PromptParts,
  options: BuildOptions = {},
): BuiltPrompt {
  if (parts === null || typeof parts !== "object") {
    throw new TypeError("expected a PromptParts object");
  }
  const separator = options.separator ?? "\n\n";
  if (typeof separator !== "string") {
    throw new TypeError("separator must be a string");
  }
  const style = options.headingStyle ?? "markdown";
  if (style !== "markdown" && style !== "plain") {
    throw new TypeError("headingStyle must be 'markdown' or 'plain'");
  }
  const price = options.pricePerMillionTokens ?? 0;
  if (typeof price !== "number" || !Number.isFinite(price) || price < 0) {
    throw new RangeError("pricePerMillionTokens must be a nonnegative number");
  }

  const sections: PromptSection[] = [];
  const add = (name: SectionName, text: string): void => {
    const heading = headingFor(name, style);
    sections.push({
      name,
      text,
      heading,
      tokens: estimateTokens(text),
    });
  };

  const role = trimmedOrUndefined(parts.role, "role");
  if (role !== undefined) add("ROLE", role);
  const task = trimmedOrUndefined(parts.task, "task");
  if (task !== undefined) add("TASK", task);
  const context = trimmedOrUndefined(parts.context, "context");
  if (context !== undefined) add("CONTEXT", context);

  if (parts.examples !== undefined) {
    if (!Array.isArray(parts.examples)) {
      throw new TypeError("examples must be an array");
    }
    const lines = parts.examples.map((example) => {
      if (
        example === null ||
        typeof example !== "object" ||
        typeof example.input !== "string" ||
        typeof example.output !== "string"
      ) {
        throw new TypeError("expected { input, output } examples");
      }
      const note =
        typeof example.note === "string" && example.note.trim().length > 0
          ? ` (${example.note.trim()})`
          : "";
      return `Input: ${example.input}\nOutput: ${example.output}${note}`;
    });
    if (lines.length > 0) add("EXAMPLES", lines.join("\n\n"));
  }

  if (parts.constraints !== undefined) {
    if (!Array.isArray(parts.constraints)) {
      throw new TypeError("constraints must be an array");
    }
    const lines = parts.constraints
      .map((constraint) => {
        if (typeof constraint !== "string") {
          throw new TypeError("expected string constraints");
        }
        const trimmed = constraint.trim();
        return trimmed.length === 0 ? "" : `- ${trimmed}`;
      })
      .filter((line) => line.length > 0);
    if (lines.length > 0) add("CONSTRAINTS", lines.join("\n"));
  }

  const outputFormat = trimmedOrUndefined(parts.outputFormat, "outputFormat");
  if (outputFormat !== undefined) add("OUTPUT FORMAT", outputFormat);

  const text = sections
    .map((section) => `${section.heading}\n${section.text}`)
    .join(separator);
  const tokens = estimateTokens(text);

  return {
    text,
    sections,
    tokens,
    estimatedCost: (tokens / 1_000_000) * price,
  };
}

function trimmedOrUndefined(
  value: string | undefined,
  name: string,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new TypeError(`${name} must be a string`);
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}
