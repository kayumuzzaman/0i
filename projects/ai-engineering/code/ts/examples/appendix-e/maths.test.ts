import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  classificationMetrics,
  cosine,
  crossEntropy,
  demo,
  descent,
  dot,
  fitStandardizer,
  groupSplit,
  logisticFit,
  pairedSignP,
  passEstimates,
  predictProba,
  softmax,
  transform,
  wilson95,
} from "./maths.ts";

describe("offline Appendix E calculations", () => {
  it("compares directions without overflowing the norm", () => {
    expect(dot([1, 2], [3, 4])).toBe(11);
    expect(cosine([1, 0], [0, 1])).toBe(0);
    expect(cosine([1e300, 0], [1e300, 1e300])).toBeCloseTo(Math.SQRT1_2);
    expect(() => cosine([0, 0], [1, 0])).toThrow();
    expect(() => dot([1], [1, 2])).toThrow();
  });

  it("normalizes large logits and is invariant to a common shift", () => {
    const probabilities = softmax([1000, 1001, 1002]);
    expect(probabilities).toEqual(softmax([0, 1, 2]));
    expect(probabilities.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(probabilities[2]).toBeCloseTo(0.6652409558);
    expect(() => softmax([])).toThrow();
  });

  it("computes cross entropy even when the target probability underflows", () => {
    expect(crossEntropy([1000, -1000], 1)).toBe(2000);
    expect(crossEntropy([1000, 1001, 1002], 2)).toBeCloseTo(0.4076059644);
    expect(() => crossEntropy([1], 1)).toThrow();
  });

  it("uses a bounded Wilson interval, not a guarantee about future accuracy", () => {
    const [low, high] = wilson95(8, 10);
    expect(low).toBeCloseTo(0.49016247);
    expect(high).toBeCloseTo(0.94331785);
    expect(wilson95(0, 10)[0]).toBe(0);
    expect(wilson95(10, 10)[1]).toBeCloseTo(1);
    expect(() => wilson95(0, 0)).toThrow();
    expect(() => wilson95(11, 10)).toThrow();
  });

  it("computes the exact two-sided sign test on discordant pairs", () => {
    expect(pairedSignP(9, 1)).toBe(0.021484375);
    expect(pairedSignP(1, 9)).toBe(pairedSignP(9, 1));
    expect(pairedSignP(0, 0)).toBe(1);
    expect(pairedSignP(5, 5)).toBe(1);
    expect(() => pairedSignP(1001, 0)).toThrow();
  });

  it("keeps at-least-one success distinct from all-success reliability", () => {
    const estimates = passEstimates(10, 8, 2);
    expect(estimates.atLeastOne).toBeCloseTo(44 / 45);
    expect(estimates.all).toBeCloseTo(28 / 45);
    expect(passEstimates(10, 0, 2).atLeastOne).toBeCloseTo(0);
    expect(passEstimates(10, 0, 2).all).toBe(0);
    expect(passEstimates(10, 10, 2)).toEqual({ atLeastOne: 1, all: 1 });
    expect(() => passEstimates(2, 1, 3)).toThrow();
  });

  it("makes undefined precision and recall explicit", () => {
    expect(classificationMetrics([0, 0], [0, 0])).toEqual({
      tp: 0,
      fp: 0,
      fn: 0,
      tn: 2,
      precision: null,
      recall: null,
      f1: null,
      accuracy: 1,
    });
    expect(() => classificationMetrics([0], [])).toThrow();
  });

  it("keeps every member of a group in the same partition", () => {
    expect(groupSplit(["a", "a", "b", "c", "d"], ["c"], ["d"])).toEqual({
      train: [0, 1, 2],
      validation: [3],
      test: [4],
    });
    expect(() => groupSplit(["a", "b", "c"], ["b"], ["b"])).toThrow();
    expect(() => groupSplit(["a", "b", "c"], ["unknown"], ["c"])).toThrow();
  });

  it("fits preprocessing only on the training partition", () => {
    expect(transform([100], fitStandardizer([1, 3]))).toEqual([98]);
    expect(fitStandardizer([2, 2])).toEqual({ mean: 2, scale: 1 });
    expect(() => fitStandardizer([])).toThrow();
  });

  it("uses the loss gradient to decrease a convex teaching loss", () => {
    expect(descent(0.25, 3)).toEqual([0, 1.5, 2.25, 2.625]);
    expect(descent(0.25, 0)).toEqual([0]);
    expect(() => descent(0, 3)).toThrow();
  });

  it("test_pass_at_k_matches_unbiased_estimator", () => {
    const choose = (n: number, k: number): number => {
      let result = 1;
      for (let i = 1; i <= k; i += 1) result = (result * (n - k + i)) / i;
      return Math.round(result);
    };
    expect(passEstimates(10, 3, 1).atLeastOne).toBeCloseTo(0.3, 12);
    expect(passEstimates(10, 3, 5).atLeastOne).toBeCloseTo(
      1 - choose(7, 5) / choose(10, 5),
      12,
    );
    expect(passEstimates(10, 3, 5).atLeastOne).toBeCloseTo(0.9166666667, 9);
    for (let n = 1; n <= 12; n += 1)
      for (let c = 0; c <= n; c += 1)
        for (let k = 1; k <= n; k += 1) {
          const estimate = passEstimates(n, c, k);
          const none = c > n - k ? 0 : choose(n - c, k) / choose(n, k);
          expect(estimate.atLeastOne).toBeCloseTo(1 - none, 12);
          expect(estimate.all).toBeCloseTo(
            k > c ? 0 : choose(c, k) / choose(n, k),
            12,
          );
        }
  });

  it("agrees with the Chapter 5 recorded softmax fixture", () => {
    const recorded = readFileSync(
      new URL("../05/temperature.txt", import.meta.url),
      "utf8",
    );
    const row = recorded.split("\n").find((line) => line.startsWith("T=1 "));
    const shown = (row ?? "")
      .trim()
      .split(/\s+/)
      .filter((_, i) => i % 2 === 0 && i > 0)
      .map(Number);
    expect(shown).toHaveLength(5);
    expect(softmax([3, 2, 1, 0, -1]).map((p) => Number(p.toFixed(3)))).toEqual(
      shown,
    );
  });

  it("fits a hand-written logistic regression by gradient descent", () => {
    const xs = [[0], [1], [2], [3], [4], [5]];
    const ys = [0, 0, 1, 0, 1, 1];
    const fit = logisticFit(xs, ys, 0.5, 300);
    expect(fit.losses[0]).toBeCloseTo(Math.LN2, 9);
    expect(fit.losses.at(-1)).toBeLessThan(fit.losses[0]);
    for (let i = 1; i < fit.losses.length; i += 1)
      expect(fit.losses[i]).toBeLessThanOrEqual(fit.losses[i - 1] + 1e-12);
    expect(fit.weights[0]).toBeGreaterThan(0);
    expect(logisticFit(xs, ys, 0.5, 0).weights).toEqual([0]);
    const [low] = predictProba([[0]], fit);
    const [high] = predictProba([[5]], fit);
    expect(low).toBeLessThan(0.5);
    expect(high).toBeGreaterThan(0.5);
    expect(predictProba([[1e6], [-1e6]], fit)).toEqual([1, 0]);
    expect(() => logisticFit([], [], 0.5, 1)).toThrow();
    expect(() => logisticFit([[1], [2]], [0], 0.5, 1)).toThrow();
    expect(() => logisticFit([[1], [2, 3]], [0, 1], 0.5, 1)).toThrow();
    expect(() => logisticFit([[1], [2]], [0, 2], 0.5, 1)).toThrow();
    expect(() => logisticFit([[1], [2]], [0, 1], 0, 1)).toThrow();
  });

  it("prints exactly the recorded output shown on the page", () => {
    const lines: string[] = [];
    const log = console.log;
    console.log = (...args: unknown[]) => {
      lines.push(args.join(" "));
    };
    try {
      demo();
    } finally {
      console.log = log;
    }
    const recorded = readFileSync(
      new URL("./maths.txt", import.meta.url),
      "utf8",
    );
    expect(`${lines.join("\n")}\n`).toBe(recorded);
  });
});
