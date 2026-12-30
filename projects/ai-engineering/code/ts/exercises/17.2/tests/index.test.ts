/** Exercise 17.2: scores and rewrites come from recorded items, not keyword rules. */

import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Index from "../solution/index.ts";

const target = await load<typeof Index>("index");

describe("Exercise 17.2: recorded evaluator-optimizer", () => {
  it("grades from the recorded rubric item and keeps its feedback", async () => {
    const recorded = target.RECORDED_EVALUATIONS[target.FLAWED_DRAFT];
    const provider = target.createRecordedRubricProvider();
    const evaluation = await target.evaluatePostmortem(
      target.FLAWED_DRAFT,
      16,
      provider,
    );
    const expectedTotal = Object.values(recorded.scores).reduce(
      (a, b) => a + b,
      0,
    );
    expect(provider.calls).toContain(`evaluate:${target.FLAWED_DRAFT}`);
    expect(evaluation.scores).toEqual(recorded.scores);
    expect(evaluation.totalScore).toBe(expectedTotal);
    expect(evaluation.passed).toBe(false);
    expect(evaluation.feedback).toEqual(recorded.feedback);
    expect(evaluation.feedback.length).toBeGreaterThanOrEqual(2);
  });

  it("converges through recorded rewrites", async () => {
    const provider = target.createRecordedRubricProvider();
    const run = await target.runOptimizationLoop(
      target.FLAWED_DRAFT,
      16,
      4,
      provider,
    );
    expect(run.converged).toBe(true);
    expect(run.iterations).toBe(3);
    expect(provider.calls).toContain(`refine:${target.FLAWED_DRAFT}`);
    expect(provider.calls).toContain(`refine:${target.REFINED_DRAFT_1}`);
    expect(run.finalDraft).toBe(target.REFINED_DRAFT_2);

    const first = run.history[0]?.totalScore ?? 0;
    const last = run.history[run.history.length - 1]?.totalScore ?? 0;
    expect(last).toBeGreaterThan(first);
    expect(last).toBeGreaterThanOrEqual(16);
    expect(run.finalDraft).toContain("Timeline");
    expect(run.finalDraft).toContain("Root Cause");
    expect(run.finalDraft).toContain("Action Items");
    expect(run.finalDraft).not.toContain("human error");
  });

  it("halts cleanly when max iterations are exhausted without convergence", async () => {
    const run = await target.runOptimizationLoop(target.NEUTRAL_DRAFT, 21, 2);
    expect(run.converged).toBe(false);
    expect(run.iterations).toBe(2);
    expect(run.history).toHaveLength(2);
    expect(run.finalDraft).toBe(target.NEUTRAL_REF_1);
  });

  it("keeps the best draft at the cap, not the last one", async () => {
    const at = (score: number) => ({
      scores: {
        accuracy: score,
        completeness: score,
        clarity: score,
        actionability: score,
      },
      feedback: ["Clarity: try again."],
    });
    const provider = target.createRecordedRubricProvider(
      { first: at(2), better: at(3), worse: at(1) },
      { first: "better", better: "worse" },
    );
    const run = await target.runOptimizationLoop("first", 16, 3, provider);
    expect(run.converged).toBe(false);
    expect(run.history.map((h) => h.draft)).toEqual([
      "first",
      "better",
      "worse",
    ]);
    expect(run.finalDraft).toBe("better");
  });

  it("passes immediately for a recorded quality draft", async () => {
    const recorded = target.RECORDED_EVALUATIONS[target.QUALITY_DRAFT];
    const run = await target.runOptimizationLoop(target.QUALITY_DRAFT, 16, 3);
    expect(run.converged).toBe(true);
    expect(run.iterations).toBe(1);
    expect(run.history[0]?.totalScore).toBe(
      Object.values(recorded.scores).reduce((a, b) => a + b, 0),
    );
  });

  it("MUTATION: a changed recorded score changes the pass decision", async () => {
    const original = target.RECORDED_EVALUATIONS[target.FLAWED_DRAFT];
    const perfect = {
      ...original,
      scores: { accuracy: 5, completeness: 5, clarity: 5, actionability: 5 },
    };
    const provider = target.createRecordedRubricProvider({
      [target.FLAWED_DRAFT]: perfect,
    });
    const evaluation = await target.evaluatePostmortem(
      target.FLAWED_DRAFT,
      16,
      provider,
    );
    expect(evaluation.passed).toBe(true);
    expect(evaluation.totalScore).toBe(20);
    expect(evaluation.passed).not.toBe(false);
  });

  it("fails closed for an unrecorded draft", async () => {
    await expect(
      target.evaluatePostmortem("never recorded", 16),
    ).rejects.toThrow(/No recorded evaluation/);
  });
});
