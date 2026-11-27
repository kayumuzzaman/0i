import { expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { budgetReport } = await load<typeof Solution>("index");
// A stand-in counter for the tests: one token per whitespace-separated word.
const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
const parts = [
  { name: "instructions", text: "You answer questions about the docs." },
  { name: "history", text: "one two three" },
  { name: "documents", text: "a b c d e f g h" },
];

it("counts each part in order and totals the input", () => {
  expect(budgetReport(parts, words, 30, 5)).toEqual({
    rows: [
      { name: "instructions", tokens: 6 },
      { name: "history", tokens: 3 },
      { name: "documents", tokens: 8 },
    ],
    input: 17,
    reserve: 5,
    remaining: 8,
    fits: true,
    largest: "documents",
  });
});

it("reports a deficit as a negative remainder, and allows an exact fit", () => {
  const exact = budgetReport(parts, words, 22, 5);
  expect([exact.remaining, exact.fits]).toEqual([0, true]);
  const over = budgetReport(parts, words, 20, 5);
  expect([over.remaining, over.fits]).toEqual([-2, false]);
});

it("breaks ties by the first part and handles no parts", () => {
  const tied = [
    { name: "a", text: "x y" },
    { name: "b", text: "p q" },
  ];
  expect(budgetReport(tied, words, 10, 0).largest).toBe("a");
  expect(budgetReport([], words, 10, 0)).toEqual({
    rows: [],
    input: 0,
    reserve: 0,
    remaining: 10,
    fits: true,
    largest: null,
  });
});

it("calls the counter once per part", () => {
  const counter = vi.fn(words);
  budgetReport(parts, counter, 30, 5);
  expect(counter).toHaveBeenCalledTimes(3);
});

it("accepts the largest safe integer", () => {
  const max = Number.MAX_SAFE_INTEGER;
  const huge = [{ name: "big", text: "x" }];
  expect(budgetReport(huge, () => max, max, 0)).toMatchObject({
    input: max,
    remaining: 0,
    fits: true,
  });
  expect(budgetReport([], words, max, max).remaining).toBe(0);
});

it("rejects invalid limits, names and counts", () => {
  for (const bad of [0, -1, 1.5, Number.NaN, 2 ** 53]) {
    expect(() => budgetReport(parts, words, bad, 0)).toThrow(Error);
  }
  for (const bad of [-1, 1.5, Number.NaN, 2 ** 53]) {
    expect(() => budgetReport(parts, words, 10, bad)).toThrow(Error);
  }
  expect(() => budgetReport([{ name: " ", text: "x" }], words, 10, 0)).toThrow(
    Error,
  );
  expect(() =>
    budgetReport(
      [
        { name: "a", text: "x" },
        { name: "a", text: "y" },
      ],
      words,
      10,
      0,
    ),
  ).toThrow(Error);
  for (const bad of [-1, 0.5, Number.NaN, 2 ** 53]) {
    expect(() => budgetReport(parts, () => bad, 10, 0)).toThrow(Error);
  }
});
