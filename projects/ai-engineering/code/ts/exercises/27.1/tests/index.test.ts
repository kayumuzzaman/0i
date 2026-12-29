import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const ex = await load<typeof ExModule>("index");

const PROMPT = [
  { role: "system", content: "Reply with JSON." },
  {
    role: "user",
    content: "Subject: Export is broken\n\nThe CSV export times out.",
  },
];
const REPLY = [{ role: "assistant", content: '{"category":"bug"}' }];

const trainedIds = (e: ExModule.Example) =>
  e.inputIds.filter((_, i) => e.labels[i] !== ex.IGNORE);

describe("Exercise 27.1: mask the prompt out of the loss", () => {
  it("ignores every prompt token and trains every reply token", () => {
    const tok = new ex.StubTokenizer();
    const example = ex.buildExample(tok, PROMPT, REPLY);
    expect(example.labels).toHaveLength(example.inputIds.length);
    expect(tok.decode(trainedIds(example))).toBe(
      '{"category":"bug"}<|im_end|>\n',
    );
  });

  it("uses the input ids as labels where they are not ignored", () => {
    const example = ex.buildExample(new ex.StubTokenizer(), PROMPT, REPLY);
    example.labels.forEach((label, i) => {
      expect([ex.IGNORE, example.inputIds[i]]).toContain(label);
    });
    expect(example.labels[0]).toBe(ex.IGNORE);
  });

  it("still gets the template's default system turn, and does not train it", () => {
    const tok = new ex.StubTokenizer();
    const example = ex.buildExample(tok, PROMPT.slice(1), REPLY);
    expect(
      tok
        .decode(example.inputIds)
        .startsWith("<|im_start|>system\nYou are Qwen"),
    ).toBe(true);
    expect(tok.decode(trainedIds(example))).not.toContain("You are Qwen");
  });

  it("refuses a template that rewrites the prompt", () => {
    class Rewriting extends ex.StubTokenizer {
      override applyChatTemplate(
        messages: ExModule.Message[],
        addGenerationPrompt = false,
      ): string {
        const text = super.applyChatTemplate(messages, addGenerationPrompt);
        // Like a template that drops earlier reasoning once a reply follows.
        return addGenerationPrompt ? text : text.replace("CSV ", "");
      }
    }
    expect(() => ex.buildExample(new Rewriting(), PROMPT, REPLY)).toThrow();
  });

  it("counts only labelled tokens in the trained fraction", () => {
    const example = ex.buildExample(new ex.StubTokenizer(), PROMPT, REPLY);
    const trained = example.labels.filter((l) => l !== ex.IGNORE).length;
    expect(ex.trainedFraction(example)).toBeCloseTo(
      trained / example.labels.length,
      10,
    );
    expect(ex.trainedFraction(example)).toBeGreaterThan(0);
    expect(ex.trainedFraction(example)).toBeLessThan(0.5);
  });
});
