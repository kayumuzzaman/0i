import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 41.1: Retrieval Recall@k & MRR", () => {
  it("calculates Recall@k and Mean Reciprocal Rank (MRR)", () => {
    const evaluator = new exMod.RetrievalMetricsEvaluator();

    const retrieved = [
      ["doc_auth", "doc_rbac", "doc_oauth"],
      ["doc_sql", "doc_redis", "doc_mongo"],
    ];
    const relevant = [
      ["doc_rbac"], // in retrieved rank 2 (index 1) -> RR = 1/2 = 0.5
      ["doc_redis"], // in retrieved rank 2 (index 1) -> RR = 1/2 = 0.5
    ];

    const recallAt1 = evaluator.computeRecallAtK(retrieved, relevant, 1);
    expect(recallAt1).toBe(0.0);

    const recallAt2 = evaluator.computeRecallAtK(retrieved, relevant, 2);
    expect(recallAt2).toBe(1.0);

    const mrr = evaluator.computeMRR(retrieved, relevant);
    expect(mrr).toBeCloseTo(0.5, 2);
  });
});
