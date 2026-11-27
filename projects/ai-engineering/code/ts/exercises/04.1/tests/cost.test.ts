import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { estimateCost } = await load<typeof Solution>("index");
const price = { inputPerMTok: 2, outputPerMTok: 10 };

it("reads prices quoted per million tokens", () => {
  expect(estimateCost(1_000_000, 0, price)).toBeCloseTo(2, 12);
  expect(estimateCost(0, 1_000_000, price)).toBeCloseTo(10, 12);
  expect(estimateCost(1200, 300, price)).toBeCloseTo(0.0054, 12);
  expect(estimateCost(0, 0, price)).toBe(0);
});

it("prices input and output separately", () => {
  expect(
    estimateCost(500_000, 500_000, { inputPerMTok: 1, outputPerMTok: 0 }),
  ).toBeCloseTo(0.5, 12);
});

it("rejects invalid token counts and prices", () => {
  for (const n of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(() => estimateCost(n, 0, price)).toThrow(Error);
    expect(() => estimateCost(0, n, price)).toThrow(Error);
  }
  for (const p of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(() =>
      estimateCost(1, 1, { inputPerMTok: p, outputPerMTok: 1 }),
    ).toThrow(Error);
    expect(() =>
      estimateCost(1, 1, { inputPerMTok: 1, outputPerMTok: p }),
    ).toThrow(Error);
  }
});
