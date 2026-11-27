import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import * as reference from "../../../examples/04/tokenizer.ts";
import { load } from "../../../scripts/target.ts";
import { PRICES } from "../prices.ts";
import type * as Solution from "../solution/index.ts";
import { loadVocab } from "../vocab.ts";

const { encodeChunk, countTokens, estimateCost } =
  await load<typeof Solution>("index");
const vocab = loadVocab();

it("checkpoint 1: applies merges by rank, lowest rank first", () => {
  const merges: [number, number][] = [
    [97, 98],
    [256, 99],
  ];
  expect(encodeChunk([97, 98, 99], merges)).toEqual([257]);
  expect(encodeChunk([97, 98, 97, 98], merges)).toEqual([256, 256]);
  expect(encodeChunk([], merges)).toEqual([]);
  // Rank, not position, decides: (98, 99) has rank 0 here, so it merges before (97, 98).
  expect(
    encodeChunk(
      [97, 98, 99],
      [
        [98, 99],
        [97, 98],
      ],
    ),
  ).toEqual([97, 256]);
  const ids = [97, 97, 97];
  expect(encodeChunk(ids, [[97, 97]])).toEqual([256, 97]);
  expect(ids).toEqual([97, 97, 97]);
});

it("checkpoint 2: counts tokens like the chapter's teaching tokenizer", () => {
  expect(countTokens("", vocab)).toBe(0);
  for (const text of [
    "The tokens",
    " the",
    "🦊",
    "日本語のテキスト",
    "a\n\n  b",
    "x = 42; // code",
    "Tokens are pieces of text. 日本語 🎉 ".repeat(200),
  ]) {
    expect(countTokens(text, vocab), text).toBe(
      reference.countTokens(text, vocab),
    );
  }
  expect(() => countTokens(42 as unknown as string, vocab)).toThrow(TypeError);
});

it("checkpoint 3: estimates cost from prices per million tokens", () => {
  const price = { inputPerMTok: 2, outputPerMTok: 10 };
  expect(estimateCost(1_000_000, 1_000_000, price)).toBeCloseTo(12, 12);
  expect(estimateCost(1200, 300, price)).toBeCloseTo(0.0054, 12);
  for (const n of [-1, 0.5, Number.NaN]) {
    expect(() => estimateCost(n, 0, price)).toThrow(Error);
    expect(() => estimateCost(0, n, price)).toThrow(Error);
  }
  expect(() =>
    estimateCost(1, 1, { inputPerMTok: -1, outputPerMTok: 1 }),
  ).toThrow(Error);
});

it("the lab's prices mirror their dated facts", () => {
  const facts = JSON.parse(
    readFileSync(
      new URL("../../../../../data/facts.json", import.meta.url),
      "utf8",
    ),
  ) as Record<string, { value: string; checked: string }>;
  for (const price of PRICES) {
    const fact = facts[price.fact];
    expect(fact, price.fact).toBeDefined();
    expect(fact?.checked).toBe(price.checked);
    expect(fact?.value).toContain(
      `$${price.inputPerMTok.toFixed(2)} per million input tokens`,
    );
    expect(fact?.value).toContain(
      `$${price.outputPerMTok.toFixed(2)} per million output tokens`,
    );
  }
});
