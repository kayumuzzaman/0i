import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { EffortLearner } = await load<typeof Solution>("index");
type Effort = Solution.Effort;

function learner() {
  return new EffortLearner({
    efforts: ["low", "medium", "high"],
    target: 0.8,
    minTrials: 2,
  });
}
function recordMany(
  l: InstanceType<typeof EffortLearner>,
  category: string,
  effort: Effort,
  results: boolean[],
) {
  for (const r of results) l.record(category, effort, r);
}

it("explores the cheapest level until it has enough trials", () => {
  const l = learner();
  expect(l.choose("math")).toBe("low");
  l.record("math", "low", true);
  expect(l.stats("math", "low")).toEqual({ trials: 1, successes: 1 });
  expect(l.choose("math")).toBe("low");
});
it("moves up when a level misses the target, and stays where it is good enough", () => {
  const l = learner();
  recordMany(l, "math", "low", [true, false]);
  expect(l.choose("math")).toBe("medium");
  recordMany(l, "math", "medium", [true, true]);
  expect(l.choose("math")).toBe("medium");
});
it("steps back down when the cheap level later proves good enough", () => {
  const l = learner();
  recordMany(l, "math", "low", [true, false]);
  recordMany(l, "math", "medium", [true, true]);
  recordMany(l, "math", "low", [true, true, true, true, true, true]);
  expect(l.stats("math", "low")).toEqual({ trials: 8, successes: 7 });
  expect(l.choose("math")).toBe("low");
});
it("keeps categories independent", () => {
  const l = learner();
  recordMany(l, "math", "low", [false, false]);
  expect(l.choose("math")).toBe("medium");
  expect(l.choose("chat")).toBe("low");
  expect(l.stats("chat", "low")).toEqual({ trials: 0, successes: 0 });
});
it("falls back to the best rate, preferring the cheaper level on a tie", () => {
  const l = learner();
  recordMany(l, "plan", "low", [true, false]);
  recordMany(l, "plan", "medium", [true, false]);
  recordMany(l, "plan", "high", [true, false]);
  expect(l.choose("plan")).toBe("low");
  l.record("plan", "high", true);
  expect(l.choose("plan")).toBe("high");
});
it("validates its options and efforts", () => {
  const ok = {
    efforts: ["low", "high"] as Effort[],
    target: 0.8,
    minTrials: 2,
  };
  for (const bad of [
    { ...ok, efforts: [] },
    { ...ok, efforts: ["low", "low"] as Effort[] },
    { ...ok, efforts: ["low", "max"] as unknown as Effort[] },
    { ...ok, target: 0 },
    { ...ok, target: 1.1 },
    { ...ok, target: Number.NaN },
    { ...ok, minTrials: 0 },
    { ...ok, minTrials: 1.5 },
  ]) {
    expect(() => new EffortLearner(bad)).toThrow(Error);
  }
  expect(() => new EffortLearner({ ...ok, target: 1 })).not.toThrow();
  const l = new EffortLearner(ok);
  expect(() => l.record("math", "medium", true)).toThrow(Error);
  expect(() => l.stats("math", "none")).toThrow(Error);
});
