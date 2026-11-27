import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 33.2: Counterfactual Fairness Evaluator", () => {
  it("computes disparate impact ratio and compliance threshold", () => {
    const evaluator = new exMod.CounterfactualFairnessEvaluator();

    // 85% vs 80% -> ratio = 80/85 = 0.941 >= 0.80
    const compliant = evaluator.computeDisparateImpact(0.85, 0.8);
    expect(compliant.compliant).toBe(true);
    expect(compliant.ratio).toBeCloseTo(0.941, 2);

    // 90% vs 60% -> ratio = 60/90 = 0.667 < 0.80
    const biased = evaluator.computeDisparateImpact(0.9, 0.6);
    expect(biased.compliant).toBe(false);
    expect(biased.ratio).toBeCloseTo(0.667, 2);
  });
});
