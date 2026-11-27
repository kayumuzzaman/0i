import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { WEIGHTS, weightedScore } = await load<typeof Solution>("index");

it("raises only the CI gate's weight, to 30", () => {
  expect(WEIGHTS["ci-static-analysis"]).toBe(30);
  expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBe(120);
  expect(WEIGHTS["agents-md"]).toBe(20);
  expect(WEIGHTS["test-command"]).toBe(15);
});

it("keeps the score a rounded 0-100 share", () => {
  expect(weightedScore(["ci-static-analysis"])).toBe(25);
  expect(weightedScore(["agents-md"])).toBe(17);
  expect(weightedScore([])).toBe(0);
  expect(weightedScore(Object.keys(WEIGHTS))).toBe(100);
  expect(weightedScore(["agents-md", "agents-md"])).toBe(17);
});

it("rejects an unknown check", () => {
  expect(() => weightedScore(["readme"])).toThrow(Error);
  expect(() => weightedScore(["readme"])).toThrow(/unknown check/);
});
