import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { route } = await load<typeof Solution>("index");

const usage = { inputTokens: 1000, outputTokens: 1000 };
// Scores are EXAMPLE values from an imagined eval of your own task, not real model results.
const m = (
  id: string,
  priceIn: number,
  priceOut: number,
  scores: Record<string, number>,
) => ({
  id,
  priceIn,
  priceOut,
  scores,
});
const models = [
  m("small", 0.1, 0.5, { extract: 70, code: 40 }),
  m("mid", 1, 4, { extract: 88, code: 75 }),
  m("big", 5, 20, { extract: 95, code: 92 }),
];

it("picks the cheapest model whose score for the category meets the threshold", () => {
  expect(route(models, "extract", 80, usage)?.id).toBe("mid");
  expect(route(models, "code", 90, usage)?.id).toBe("big");
  expect(route(models, "extract", 60, usage)?.id).toBe("small");
});
it("treats a score exactly at the threshold as good enough", () => {
  expect(route(models, "extract", 88, usage)?.id).toBe("mid");
});
it("returns null when nothing qualifies", () => {
  expect(route(models, "code", 99, usage)).toBeNull();
  expect(route([], "code", 10, usage)).toBeNull();
});
it("a model with no score for the category is not eligible", () => {
  const list = [
    m("cheap", 0.01, 0.01, { extract: 99 }),
    m("other", 1, 1, { code: 99 }),
  ];
  expect(route(list, "code", 50, usage)?.id).toBe("other");
  expect(route(list, "translate", 0, usage)).toBeNull();
});
it("ranks by the cost of this usage, not by output price alone", () => {
  const list = [
    m("cheap-out", 10, 1, { t: 90 }), // dear input, cheap output
    m("cheap-in", 1, 5, { t: 90 }),
  ];
  expect(
    route(list, "t", 50, { inputTokens: 100_000, outputTokens: 100 })?.id,
  ).toBe("cheap-in");
  expect(
    route(list, "t", 50, { inputTokens: 100, outputTokens: 100_000 })?.id,
  ).toBe("cheap-out");
});
it("breaks a cost tie by the higher score, then by id", () => {
  const list = [
    m("b", 1, 1, { t: 80 }),
    m("a", 1, 1, { t: 80 }),
    m("c", 1, 1, { t: 90 }),
  ];
  expect(route(list, "t", 50, usage)?.id).toBe("c");
  expect(route(list.slice(0, 2), "t", 50, usage)?.id).toBe("a");
});
it("does not modify its input and rejects a threshold that is not a number", () => {
  const copy = structuredClone(models);
  route(models, "extract", 80, usage);
  expect(models).toEqual(copy);
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(() => route(models, "extract", bad, usage)).toThrow(Error);
  }
});
