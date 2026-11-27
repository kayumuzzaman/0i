import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { viewReasoning, formatReasoning } = await load<typeof Solution>("index");

// Trimmed responses in each provider's documented shape. EXAMPLE values.
const anthropic = {
  content: [
    {
      type: "thinking",
      thinking: "Checked the dates.\n\nCounted weekdays.",
      signature: "sig-1",
    },
    { type: "thinking", thinking: "  ", signature: "sig-2" },
    { type: "text", text: "23" },
  ],
  usage: {
    output_tokens: 348,
    output_tokens_details: { thinking_tokens: 312 },
  },
};
const openai = {
  output: [
    {
      type: "reasoning",
      id: "rs_1",
      summary: [
        { type: "summary_text", text: " Listed the constraints. " },
        { type: "summary_text", text: "Tried both orders." },
      ],
    },
    {
      type: "message",
      content: [{ type: "output_text", text: "5" }],
    },
  ],
  usage: {
    output_tokens: 1186,
    output_tokens_details: { reasoning_tokens: 1024 },
  },
};
const gemini = {
  steps: [
    {
      type: "thought",
      signature: "sig",
      summary: [{ type: "text", text: "**Evaluating the clues**" }],
    },
    { type: "thought", signature: "sig-2" },
    { type: "model_output", content: [{ type: "text", text: "Canberra" }] },
  ],
  usage: { total_output_tokens: 171, total_thought_tokens: 297 },
};

it("reads each provider's summaries and reasoning token count", () => {
  expect(viewReasoning("anthropic", anthropic)).toEqual({
    summaries: ["Checked the dates.\n\nCounted weekdays."],
    reasoningTokens: 312,
    hidden: false,
  });
  expect(viewReasoning("openai", openai)).toEqual({
    summaries: ["Listed the constraints.", "Tried both orders."],
    reasoningTokens: 1024,
    hidden: false,
  });
  expect(viewReasoning("gemini", gemini)).toEqual({
    summaries: ["**Evaluating the clues**"],
    reasoningTokens: 297,
    hidden: false,
  });
});

it("reports billed reasoning with no summary as hidden", () => {
  const omitted = {
    content: [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "text", text: "408" },
    ],
    usage: {
      output_tokens: 90,
      output_tokens_details: { thinking_tokens: 86 },
    },
  };
  expect(viewReasoning("anthropic", omitted)).toEqual({
    summaries: [],
    reasoningTokens: 86,
    hidden: true,
  });
  const noSummary = {
    output: [{ type: "reasoning", summary: [] }],
    usage: { output_tokens_details: { reasoning_tokens: 64 } },
  };
  expect(viewReasoning("openai", noSummary).hidden).toBe(true);
});

it("treats a missing usage field as zero tokens", () => {
  const plain = { content: [{ type: "text", text: "Hi" }] };
  expect(viewReasoning("anthropic", plain)).toEqual({
    summaries: [],
    reasoningTokens: 0,
    hidden: false,
  });
  expect(viewReasoning("gemini", { steps: [] }).reasoningTokens).toBe(0);
});

it("rejects unknown providers and malformed responses", () => {
  expect(() =>
    viewReasoning("mistral" as Solution.Provider, anthropic),
  ).toThrow(Error);
  for (const bad of [null, "text", [], { content: "x" }]) {
    expect(() => viewReasoning("anthropic", bad)).toThrow(Error);
  }
  expect(() => viewReasoning("openai", anthropic)).toThrow(Error);
  expect(() => viewReasoning("gemini", openai)).toThrow(Error);
});

it("formats the three cases exactly", () => {
  expect(
    formatReasoning({ summaries: [], reasoningTokens: 0, hidden: false }),
  ).toBe("No reasoning on this turn.");
  expect(
    formatReasoning({ summaries: [], reasoningTokens: 1500, hidden: true }),
  ).toBe("Reasoning hidden (1500 tokens billed).");
  expect(formatReasoning(viewReasoning("anthropic", anthropic))).toBe(
    "Reasoning summary (312 tokens billed):\n- Checked the dates. Counted weekdays.",
  );
  expect(formatReasoning(viewReasoning("openai", openai))).toBe(
    "Reasoning summary (1024 tokens billed):\n- Listed the constraints.\n- Tried both orders.",
  );
});
