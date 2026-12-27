import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 27.1: ChatML Formatter", () => {
  it("formats single turn into valid ChatML token", () => {
    const formatted = exMod.formatChatMessage({
      role: "user",
      content: "Hello world",
    });
    expect(formatted).toBe("<|im_start|>user\nHello world<|im_end|>");
  });

  it("formats multi-turn conversation joined by newlines", () => {
    const conversation: ExModule.ChatMessage[] = [
      { role: "system", content: "You are a concise assistant." },
      { role: "user", content: "What is distillation?" },
      {
        role: "assistant",
        content: "Transferring dark knowledge to a smaller model.",
      },
    ];
    const expected =
      "<|im_start|>system\nYou are a concise assistant.<|im_end|>\n" +
      "<|im_start|>user\nWhat is distillation?<|im_end|>\n" +
      "<|im_start|>assistant\nTransferring dark knowledge to a smaller model.<|im_end|>";

    expect(exMod.formatChatML(conversation)).toBe(expected);
  });

  it("rejects invalid role with descriptive error", () => {
    expect(() => {
      exMod.formatChatMessage({ role: "operator", content: "Test" });
    }).toThrow(/Invalid role/);
  });

  it("rejects empty or whitespace-only content", () => {
    expect(() => {
      exMod.formatChatMessage({ role: "user", content: "   " });
    }).toThrow(/cannot be empty/);
  });

  it("keeps the content exactly as written", () => {
    // Whitespace in a training sample is part of what the model learns.
    const code = "def f():\n    return 1\n";
    const formatted = exMod.formatChatMessage({
      role: "assistant",
      content: code,
    });
    expect(formatted).toBe(`<|im_start|>assistant\n${code}<|im_end|>`);
  });
});
