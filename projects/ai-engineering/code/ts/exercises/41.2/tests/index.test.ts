import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 41.2: Claim Groundedness & Faithfulness Evaluator", () => {
  it("evaluates faithfulness and detects ungrounded claims", () => {
    const evaluator = new exMod.FaithfulnessEvaluator();
    const context =
      "PostgreSQL primary database operates on port 5432 with replication streaming to replicas in us-west-2.";

    const claims = [
      "PostgreSQL operates on port 5432.",
      "PostgreSQL streams replication to replicas in us-west-2.",
      "PostgreSQL automatically purges WAL logs after 12 hours.",
    ];

    const result = evaluator.evaluateClaims(claims, context);
    expect(result.score).toBeCloseTo(2 / 3, 2);
    expect(result.groundedClaims).toHaveLength(2);
    expect(result.ungroundedClaims).toHaveLength(1);
    expect(result.ungroundedClaims[0]).toContain("WAL logs");
  });

  it("calls a claim with the right words and a wrong number ungrounded", () => {
    const evaluator = new exMod.FaithfulnessEvaluator();
    const wrong = "Ingestion batches are capped at 500 records.";
    const result = evaluator.evaluateClaims(
      [wrong],
      "Ingestion batches are capped at 200 records.",
    );
    expect(result.score).toBe(0);
    expect(result.ungroundedClaims).toEqual([wrong]);
  });
});
