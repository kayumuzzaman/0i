import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 29.2: Tri-Metric Summary Evaluation", () => {
  const ref =
    "The incident was resolved by flushing the Redis cache and restarting worker pods.";
  const goodPred =
    "The incident was resolved after clearing Redis cache and restarting worker pods.";
  const badPred =
    "User authentication failed due to invalid JWT session token expiry.";

  it("calculates ROUGE-L via longest common subsequence", () => {
    const goodRouge = exMod.computeRougeL(goodPred, ref);
    const badRouge = exMod.computeRougeL(badPred, ref);

    expect(goodRouge).toBeGreaterThanOrEqual(0.65);
    expect(badRouge).toBeLessThan(0.2);
  });

  it("calculates token cosine similarity", () => {
    const goodSim = exMod.computeTokenCosine(goodPred, ref);
    const badSim = exMod.computeTokenCosine(badPred, ref);

    expect(goodSim).toBeGreaterThan(0.7);
    expect(badSim).toBeLessThan(0.1);
  });

  it("evaluates summary and calculates calibration error against human score", () => {
    const scores = exMod.scoreSummary(goodPred, ref, 5);
    expect(scores.judgeScore).toBeGreaterThanOrEqual(4);
    expect(scores.judgeError).toBeLessThanOrEqual(1);

    const badScores = exMod.scoreSummary(badPred, ref, 1);
    expect(badScores.judgeScore).toBeLessThanOrEqual(2);
    expect(badScores.judgeError).toBeLessThanOrEqual(1);
  });
});
