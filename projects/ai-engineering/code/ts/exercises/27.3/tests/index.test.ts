import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 27.3: Distillation KL Divergence Loss", () => {
  it("computes softened probabilities and combined loss", () => {
    const studentLogits = [2.0, 1.0, 0.1];
    const teacherLogits = [3.0, 1.5, 0.2];
    const target = 0;
    const temp = 2.0;
    const alpha = 0.5;

    const res = exMod.computeDistillationLoss(
      studentLogits,
      teacherLogits,
      target,
      temp,
      alpha,
    );

    expect(res.ceLoss).toBeCloseTo(0.417, 3);
    expect(res.kdLoss).toBeGreaterThan(0);
    expect(res.totalLoss).toBeCloseTo(
      (1 - alpha) * res.ceLoss + alpha * res.kdLoss,
      4,
    );
    expect(res.studentProbs.length).toBe(3);
    expect(res.teacherProbs.length).toBe(3);

    // Sum of softened probs must equal 1
    const sumStudent = res.studentProbs.reduce((a, b) => a + b, 0);
    expect(sumStudent).toBeCloseTo(1.0, 5);
  });

  it("handles identical student and teacher distributions with 0 KL loss", () => {
    const logits = [1.5, 0.5, -0.5];
    const res = exMod.computeDistillationLoss(logits, logits, 0, 2.0, 0.5);

    expect(res.kdLoss).toBeCloseTo(0.0, 5);
    expect(res.totalLoss).toBeCloseTo(0.5 * res.ceLoss, 4);
  });

  it("rejects mismatched logit lengths or invalid target index", () => {
    expect(() => {
      exMod.computeDistillationLoss([1.0], [1.0, 2.0], 0);
    }).toThrow();

    expect(() => {
      exMod.computeDistillationLoss([1.0, 2.0], [1.0, 2.0], 5);
    }).toThrow();
  });
});
