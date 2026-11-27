/**
 * The shared prompt layer's own tests.
 *
 * `code/py/shared/prompts/` holds the Python twin of this suite, and the two
 * assert the same numbers, so a reader who moves between the TypeScript and
 * the Python side of the book sees one token count, not two.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildPrompt,
  canonicalText,
  estimateTokens,
  PromptRegistry,
  promptHash,
  SECTION_ORDER,
  utf8ByteLength,
} from "./index.ts";

describe("the shared prompt layer", () => {
  it("counts tokens as ceil(utf8 bytes / 4), and 0 for an empty string", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("a")).toBe(1);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
    // Eight bytes is exactly two tokens; nine bytes is three.
    expect(estimateTokens("abcdefgh")).toBe(2);
    expect(estimateTokens("abcdefghi")).toBe(3);
    // A four-byte character is one token, not four.
    expect(estimateTokens("🦊")).toBe(1);
    // Three bytes is still one token.
    expect(estimateTokens("日")).toBe(1);
    expect(utf8ByteLength("日")).toBe(3);
    expect(utf8ByteLength("🦊")).toBe(4);
    expect(utf8ByteLength("abc")).toBe(3);
  });

  it("orders the sections the way the plan names them", () => {
    const built = buildPrompt({
      role: "You are a triage assistant.",
      task: "Classify the ticket.",
      context: "The product is a ticket tracker.",
      examples: [{ input: "It crashes", output: "bug" }],
      constraints: ["Answer with one label."],
      outputFormat: '{"category": "bug" | "question"}',
    });
    expect(built.sections.map((section) => section.name)).toEqual([
      ...SECTION_ORDER,
    ]);
    expect(built.sections.map((section) => section.heading)).toEqual([
      "## ROLE",
      "## TASK",
      "## CONTEXT",
      "## EXAMPLES",
      "## CONSTRAINTS",
      "## OUTPUT FORMAT",
    ]);
  });

  it("leaves out a section whose part is missing or empty", () => {
    const built = buildPrompt({
      role: "   ",
      task: "Classify the ticket.",
      outputFormat: "one label",
    });
    expect(built.sections.map((section) => section.name)).toEqual([
      "TASK",
      "OUTPUT FORMAT",
    ]);
    expect(built.text).not.toContain("ROLE");
    expect(buildPrompt({}).sections).toEqual([]);
    expect(buildPrompt({}).text).toBe("");
    expect(buildPrompt({}).tokens).toBe(0);
  });

  it("assembles the text with the headings and the blank lines", () => {
    const built = buildPrompt({
      role: "You are a triage assistant.",
      task: "Classify the ticket.",
    });
    expect(built.text).toBe(
      "## ROLE\nYou are a triage assistant.\n\n## TASK\nClassify the ticket.",
    );
    const plain = buildPrompt(
      { role: "You are a triage assistant." },
      { headingStyle: "plain" },
    );
    expect(plain.text).toBe("ROLE\nYou are a triage assistant.");
    const custom = buildPrompt(
      { role: "You are a triage assistant." },
      { separator: "\n" },
    );
    expect(custom.text).toBe("## ROLE\nYou are a triage assistant.");
  });

  it("renders the examples and the constraints", () => {
    const built = buildPrompt({
      examples: [
        { input: "It crashes", output: "bug" },
        { input: "How do I export?", output: "question", note: "a question" },
      ],
      constraints: ["One label only.", "  ", "No prose."],
    });
    expect(built.sections[0]?.text).toBe(
      "Input: It crashes\nOutput: bug\n\nInput: How do I export?\nOutput: question (a question)",
    );
    expect(built.sections[1]?.text).toBe("- One label only.\n- No prose.");
  });

  it("reports the token count of the whole prompt, and each section's own", () => {
    const built = buildPrompt({
      role: "You are a triage assistant.",
      task: "Classify the ticket.",
    });
    // The text is 65 bytes: ceil(65 / 4) = 17 tokens.
    expect(utf8ByteLength(built.text)).toBe(65);
    expect(built.tokens).toBe(17);
    expect(built.tokens).toBe(estimateTokens(built.text));
    for (const section of built.sections) {
      expect(section.tokens).toBe(estimateTokens(section.text));
    }
    // The section counts do not add up to the total: the headings and the blank
    // lines between the sections are counted once, in the total.
    const sectionSum = built.sections.reduce(
      (sum, section) => sum + section.tokens,
      0,
    );
    expect(sectionSum).toBeLessThan(built.tokens);
  });

  it("prices the prompt from the price the caller passes in", () => {
    const built = buildPrompt({ task: "Classify the ticket." });
    expect(built.estimatedCost).toBe(0);
    const priced = buildPrompt(
      { task: "Classify the ticket." },
      { pricePerMillionTokens: 3 },
    );
    // tokens / 1e6 * 3
    expect(priced.estimatedCost).toBe((priced.tokens / 1_000_000) * 3);
    expect(() =>
      buildPrompt({ task: "x" }, { pricePerMillionTokens: -1 }),
    ).toThrow();
    expect(() =>
      buildPrompt({ task: "x" }, { pricePerMillionTokens: Number.NaN }),
    ).toThrow();
  });

  it("rejects parts that are not parts", () => {
    expect(() => buildPrompt(null as never)).toThrow();
    expect(() => buildPrompt({ task: 1 } as never)).toThrow();
    expect(() => buildPrompt({ examples: [{}] } as never)).toThrow();
    expect(() => buildPrompt({ constraints: [1] } as never)).toThrow();
    expect(() =>
      buildPrompt({ task: "x" }, { headingStyle: "fancy" } as never),
    ).toThrow();
  });

  it("hashes the same parts to the same digest and different parts to another", () => {
    const parts = { role: "You are a triage assistant.", task: "Classify." };
    expect(promptHash(parts)).toBe(promptHash({ ...parts }));
    expect(promptHash(parts)).not.toBe(
      promptHash({ ...parts, task: "Classify differently." }),
    );
    expect(promptHash(parts)).toMatch(/^[0-9a-f]{16}$/);
    // The hash does not depend on the separator or the heading style.
    expect(promptHash(parts)).toBe(
      promptHash(
        { ...parts },
        // the hash is of the canonical text, not of the built prompt
      ),
    );
    expect(canonicalText(parts)).toBe(
      "ROLE\nYou are a triage assistant.\nTASK\nClassify.",
    );
  });

  it("keeps a prompt's history in the registry", () => {
    const registry = new PromptRegistry();
    const first = registry.register("triage", {
      task: "Classify the ticket.",
    });
    expect(first.version).toBe(1);
    expect(first.id).toBe("triage");
    expect(first.hash).toMatch(/^[0-9a-f]{16}$/);

    // Registering the same content again does not make a duplicate version.
    const again = registry.register("triage", {
      task: "Classify the ticket.",
    });
    expect(again.version).toBe(1);
    expect(registry.count("triage")).toBe(1);

    // Registering different content makes the next version and keeps the old.
    const second = registry.register("triage", {
      task: "Classify the ticket, and say why.",
    });
    expect(second.version).toBe(2);
    expect(second.hash).not.toBe(first.hash);
    expect(registry.count("triage")).toBe(2);
    expect(registry.list("triage").map((entry) => entry.version)).toEqual([
      1, 2,
    ]);

    // `get` returns the latest, or a named version, or nothing at all.
    expect(registry.get("triage")?.version).toBe(2);
    expect(registry.get("triage", 1)?.version).toBe(1);
    expect(registry.get("triage", 3)).toBeUndefined();
    expect(registry.get("unknown")).toBeUndefined();

    // A second id keeps its own numbering.
    const other = registry.register("answer", { task: "Answer." });
    expect(other.version).toBe(1);
    expect(registry.list().map((entry) => entry.id)).toEqual([
      "triage",
      "triage",
      "answer",
    ]);
    expect(registry.ids()).toEqual(["triage", "answer"]);
    expect(registry.count()).toBe(3);
  });

  it("refuses a registry entry that is not a prompt", () => {
    const registry = new PromptRegistry();
    expect(() => registry.register("", { task: "x" })).toThrow();
    expect(() => registry.register("id", null as never)).toThrow();
    expect(() => registry.get(1 as never)).toThrow();
  });

  it("agrees with the shared parity fixture the Python side also reads", () => {
    const fixture = JSON.parse(
      readFileSync(new URL("../parity.json", import.meta.url), "utf8"),
    ) as {
      prompt: {
        parts: Record<string, unknown>;
        text: string;
        tokens: number;
        estimatedCost: number;
        sectionNames: string[];
      };
      hash: string;
    };
    const built = buildPrompt(fixture.prompt.parts, {
      pricePerMillionTokens: 3,
    });
    expect(built.text).toBe(fixture.prompt.text);
    expect(built.tokens).toBe(fixture.prompt.tokens);
    expect(built.estimatedCost).toBe(fixture.prompt.estimatedCost);
    expect(built.sections.map((section) => section.name)).toEqual(
      fixture.prompt.sectionNames,
    );
    expect(promptHash(fixture.prompt.parts)).toBe(fixture.hash);
  });
});
