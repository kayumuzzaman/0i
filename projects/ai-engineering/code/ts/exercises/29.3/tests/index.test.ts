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
  });
});
