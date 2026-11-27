import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 29.1: Behavioral Perturbation Testing", () => {
  const robustClassifier: ExModule.ClassifierFn = (text: string) => {
    const t = text.toLowerCase();
    if (
      t.includes("database") ||
      t.includes("crash") ||
      t.includes("timeout")
    ) {
      return "incident";
    }
    if (
      t.includes("add") ||
      t.includes("feature") ||
      t.includes("please support")
    ) {
      return "feature_request";
    }
    return "general_inquiry";
  };

  const fragileClassifier: ExModule.ClassifierFn = (text: string) => {
    // Fragile: strictly checks exact exact lowercase substring with single space
    if (text === "Database connection timeout in production") {
      return "incident";
    }
    return "general_inquiry";
  };

  it("generates multiple invariant perturbations", () => {
    const base = "Database connection timeout in the production cluster";
    const variants = exMod.generatePerturbations(base);
    expect(variants.length).toBeGreaterThanOrEqual(3);
    expect(variants.some((v) => v === base.toUpperCase())).toBe(true);
  });

  it("reports robust classification when flip rate is low", () => {
    const base = "Database connection timeout in the production cluster";
    const result = exMod.measureRobustness(base, robustClassifier);
    expect(result.originalLabel).toBe("incident");
    expect(result.flipRate).toBe(0.0);
    expect(result.isRobust).toBe(true);
  });

  it("detects fragility when perturbations flip predictions", () => {
    const base = "Database connection timeout in production";
    const result = exMod.measureRobustness(base, fragileClassifier);
    expect(result.originalLabel).toBe("incident");
    expect(result.flipRate).toBeGreaterThan(0.5);
    expect(result.isRobust).toBe(false);
  });
});
