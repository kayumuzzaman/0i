import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 29.3: Pairwise Evaluation with Position Debiasing", () => {
  const prompt = "How do I clear the staging Redis cache?";
  const respA =
    "Run `kubectl exec -it redis-0 -- redis-cli flushall` on staging.";
  const respB = "Restart the server.";

  it("identifies consistent winner regardless of presentation order", () => {
    // Fair judge: prefers detailed command (respA) regardless of position
    const fairJudge: ExModule.RawJudgeFn = (_p, first, _second) => {
      return first.includes("redis-cli") ? "first" : "second";
    };

    const result = exMod.evaluatePairwise(prompt, respA, respB, fairJudge);
    expect(result.debiasedWinner).toBe("A");
    expect(result.hasPositionBias).toBe(false);
  });

  it("detects position bias when judge always prefers the first option", () => {
    // Biased judge: always picks option 1
    const biasedJudge: ExModule.RawJudgeFn = () => "first";

    const result = exMod.evaluatePairwise(prompt, respA, respB, biasedJudge);
    expect(result.hasPositionBias).toBe(true);
    expect(result.debiasedWinner).toBe("position_bias");
  });

  it("calculates 95% confidence intervals for win rate proportions", () => {
    // 70 wins out of 100 trials
    const ci = exMod.computeWinRateCI(70, 100);
    expect(ci.winRate).toBe(0.7);
    expect(ci.ciLower).toBeLessThan(0.7);
    expect(ci.ciLower).toBeGreaterThan(0.6);
    expect(ci.ciUpper).toBeGreaterThan(0.7);
    expect(ci.ciUpper).toBeLessThan(0.8);
    // The Wilson interval, to 4 places.
    expect(ci.ciLower).toBe(0.6041);
    expect(ci.ciUpper).toBe(0.7811);
  });

  it("keeps a real width at all wins and no wins", () => {
    // The Wald interval collapses to [1, 1] and [0, 0] here; Wilson does not.
    const allWins = exMod.computeWinRateCI(10, 10);
    expect(allWins.winRate).toBe(1);
    expect(allWins.ciUpper).toBe(1);
    expect(allWins.ciLower).toBe(0.7225);
    const noWins = exMod.computeWinRateCI(0, 8);
    expect(noWins.winRate).toBe(0);
    expect(noWins.ciLower).toBe(0);
    expect(noWins.ciUpper).toBe(0.3244);
  });

  it("narrows as the sample grows", () => {
    const small = exMod.computeWinRateCI(9, 10);
    const large = exMod.computeWinRateCI(90, 100);
    expect(small.ciUpper - small.ciLower).toBeGreaterThan(
      large.ciUpper - large.ciLower,
    );
    expect(small.ciLower).toBeGreaterThanOrEqual(0);
    expect(small.ciLower).toBeLessThanOrEqual(small.winRate);
    expect(small.winRate).toBeLessThanOrEqual(small.ciUpper);
    expect(small.ciUpper).toBeLessThanOrEqual(1);
  });
});
