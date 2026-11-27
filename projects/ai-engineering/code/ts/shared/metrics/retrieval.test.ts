/**
 * The retrieval metrics' own tests: `recallAtK`, `meanReciprocalRank` and
 * `ndcg`, which Chapters 12 to 15 and Project C use to measure retrieval.
 *
 * Every expected value here can be checked on paper. The fixture is three
 * queries over three documents, and the arithmetic is written out in the
 * comments. `code/py/shared/metrics/` holds the Python twin of this suite, and
 * the two assert the same numbers, so a reader who moves between the
 * TypeScript and the Python side of the book sees one recall@k, not two.
 *
 * The shared parity fixture at `code/ts/shared/parity.json` holds the same
 * three queries and the same three answers, so the two languages are pinned
 * to one copy of the numbers and cannot drift apart.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  accuracy,
  confusionMatrix,
  f1,
  meanReciprocalRank,
  ndcg,
  precision,
  type RankedQuery,
  recall,
  recallAtK,
  recallAtKFromLists,
  retrievalMetrics,
} from "./index.ts";

/**
 * The three-document example, worked out on paper.
 *
 * The corpus is three documents: `A`, `B` and `C`. Every query is answered by
 * `A` alone, so every `relevant` set is `["A"]`. What changes from query to
 * query is **where `A` sits in the ranking**, and that is the whole point:
 * the three metrics measure three different things about a ranking.
 *
 * | query | ranking    | where `A` is |
 * |-------|------------|--------------|
 * | 1     | A, B, C    | first        |
 * | 2     | B, C, A    | third        |
 * | 3     | B, C       | not there    |
 *
 * **recall@k**, over the three queries:
 * - at k = 1: query 1 finds `A` (1/1), query 2 does not (0/1), query 3 does
 *   not (0/1). Mean = (1 + 0 + 0) / 3 = 1/3 = 0.333333...
 * - at k = 2: query 1 finds `A` (1/1), query 2 still does not — `A` is third
 *   (0/1), query 3 does not (0/1). Mean = 1/3 = 0.333333...
 * - at k = 3: query 1 finds `A` (1/1), query 2 finds `A` (1/1), query 3's
 *   ranking only has two entries so there is nothing more to find (0/1).
 *   Mean = (1 + 1 + 0) / 3 = 2/3 = 0.666666...
 *
 * **MRR** — the reciprocal rank of the first relevant id, averaged:
 * - query 1: `A` is first, so 1/1 = 1
 * - query 2: `A` is third, so 1/3 = 0.333333...
 * - query 3: `A` is not there, so 0
 * - mean = (1 + 1/3 + 0) / 3 = (4/3) / 3 = 4/9 = 0.444444...
 *
 * **nDCG** — the gain is 1 for a relevant id, discounted by log2(i + 1):
 * - query 1: DCG = 1 / log2(2) = 1/1 = 1. The ideal ranking is also `A`
 *   first, so IDCG = 1 and nDCG = 1/1 = 1.
 * - query 2: DCG = 1 / log2(4) = 1/2 = 0.5, because `A` sits at position 3
 *   and log2(3 + 1) = log2(4) = 2. The ideal ranking is still just `A`
 *   first, so IDCG = 1/log2(2) = 1 and nDCG = 0.5/1 = 0.5.
 * - query 3: no relevant id at all, so DCG = 0 and nDCG = 0.
 * - mean = (1 + 0.5 + 0) / 3 = 1.5/3 = 0.5
 */
const THREE_DOCUMENTS: RankedQuery[] = [
  { ranked: ["A", "B", "C"], relevant: ["A"] },
  { ranked: ["B", "C", "A"], relevant: ["A"] },
  { ranked: ["B", "C"], relevant: ["A"] },
];

describe("the retrieval metrics", () => {
  it("scores the three-document example the way a reader can work out on paper", () => {
    // recall@1 = (1 + 0 + 0) / 3 = 1/3
    expect(recallAtK(THREE_DOCUMENTS, 1)).toBeCloseTo(1 / 3, 12);
    // recall@2 = (1 + 0 + 0) / 3 = 1/3 — `A` is third in query 2
    expect(recallAtK(THREE_DOCUMENTS, 2)).toBeCloseTo(1 / 3, 12);
    // recall@3 = (1 + 1 + 0) / 3 = 2/3
    expect(recallAtK(THREE_DOCUMENTS, 3)).toBeCloseTo(2 / 3, 12);
    // MRR = (1 + 1/3 + 0) / 3 = 4/9
    expect(meanReciprocalRank(THREE_DOCUMENTS)).toBeCloseTo(4 / 9, 12);
    // nDCG = (1 + 1/2 + 0) / 3 = 1/2
    expect(ndcg(THREE_DOCUMENTS)).toBeCloseTo(1 / 2, 12);
  });

  it("separates the three metrics on the same ranking", () => {
    // A ranking that finds everything but buries it has a high recall and a
    // poor MRR. Query 2 alone: `A` is third of three.
    const buried = [{ ranked: ["B", "C", "A"], relevant: ["A"] }];
    expect(recallAtK(buried, 3)).toBe(1);
    expect(meanReciprocalRank(buried)).toBeCloseTo(1 / 3, 12);
    // nDCG = (1 / log2(4)) / (1 / log2(2)) = 0.5
    expect(ndcg(buried)).toBeCloseTo(0.5, 12);
  });

  it("counts every relevant document, not just the first", () => {
    // Two relevant documents, one found at the top and one at the bottom:
    // recall@2 = 1/2, recall@3 = 2/2 = 1.
    const twoRelevant = [{ ranked: ["A", "B", "C"], relevant: ["A", "C"] }];
    expect(recallAtK(twoRelevant, 2)).toBeCloseTo(0.5, 12);
    expect(recallAtK(twoRelevant, 3)).toBe(1);
    // MRR only looks at the *first* relevant hit: `A` is first, so 1.
    expect(meanReciprocalRank(twoRelevant)).toBe(1);
    // nDCG: DCG = 1/log2(2) + 1/log2(4) = 1 + 0.5 = 1.5, because `A` is at
    // position 1 and `C` is at position 3, and log2(3 + 1) = log2(4) = 2.
    // IDCG = the ideal ranking, `A` and `C` in the first two places:
    // 1/log2(2) + 1/log2(3) = 1 + 0.630929... = 1.630929...
    // nDCG = 1.5 / 1.630929... = 0.919720...
    expect(ndcg(twoRelevant)).toBeCloseTo(
      1.5 / (1 / Math.log2(2) + 1 / Math.log2(3)),
      12,
    );
  });

  it("returns zeros, not NaN, for an empty input set", () => {
    expect(recallAtK([], 3)).toBe(0);
    expect(meanReciprocalRank([])).toBe(0);
    expect(ndcg([])).toBe(0);
  });

  it("defines a zero denominator as zero, and says which one it was", () => {
    // A query with no relevant documents at all: there is nothing to find, so
    // the denominator is zero and the metric is 0 rather than NaN. The query
    // still counts towards the mean, so it drags the average down.
    const unanswerable: RankedQuery[] = [
      { ranked: ["A", "B", "C"], relevant: ["A"] },
      { ranked: ["A", "B", "C"], relevant: [] },
    ];
    // recall@3 = (1 + 0) / 2 = 0.5
    expect(recallAtK(unanswerable, 3)).toBeCloseTo(0.5, 12);
    // MRR = (1 + 0) / 2 = 0.5
    expect(meanReciprocalRank(unanswerable)).toBeCloseTo(0.5, 12);
    // nDCG = (1 + 0) / 2 = 0.5
    expect(ndcg(unanswerable)).toBeCloseTo(0.5, 12);

    // The same queries with the unanswerable one dropped: the mean over the
    // answerable queries only is 1 on every measure.
    const answerable = [unanswerable[0] as RankedQuery];
    expect(recallAtK(answerable, 3)).toBe(1);
    expect(meanReciprocalRank(answerable)).toBe(1);
    expect(ndcg(answerable)).toBe(1);
  });

  it("does not count a repeated id twice", () => {
    // The same relevant id twice in the ranking is still one document, so the
    // recall cannot rise above 1.
    const repeated = [{ ranked: ["A", "A", "A"], relevant: ["A"] }];
    expect(recallAtK(repeated, 3)).toBe(1);
    // The list adapter the chapters use must agree: its private predecessors
    // counted a repeat three times and scored above 1.
    expect(recallAtKFromLists([["A", "A", "A"]], [["A"]], 3)).toBe(1);
    // MRR: the first hit is still the first one, so 1.
    expect(meanReciprocalRank(repeated)).toBe(1);
  });

  it("adapts parallel lists to the one shared recall metric", () => {
    expect(
      recallAtKFromLists(
        [
          ["A", "B", "C"],
          ["B", "C", "A"],
          ["B", "C"],
        ],
        [["A"], ["A"], ["A"]],
        2,
      ),
    ).toBe(recallAtK(THREE_DOCUMENTS, 2));
    expect(() => recallAtKFromLists([["A"]], [], 1)).toThrow(RangeError);
  });

  it("refuses a k below one and a query that is not a query", () => {
    expect(() => recallAtK(THREE_DOCUMENTS, 0)).toThrow();
    expect(() => recallAtK(THREE_DOCUMENTS, -1)).toThrow();
    expect(() => recallAtK(THREE_DOCUMENTS, Number.NaN)).toThrow();
    expect(() =>
      recallAtK([{ ranked: [1], relevant: [] }] as unknown as RankedQuery[], 1),
    ).toThrow();
    expect(() => recallAtK(null as unknown as RankedQuery[], 1)).toThrow();
  });

  it("reports all three metrics at once", () => {
    const metrics = retrievalMetrics(THREE_DOCUMENTS, 3);
    expect(metrics.recallAtK).toBeCloseTo(2 / 3, 12);
    expect(metrics.meanReciprocalRank).toBeCloseTo(4 / 9, 12);
    expect(metrics.ndcg).toBeCloseTo(1 / 2, 12);
  });

  it("still scores the classification metrics, so the two sets cannot drift", () => {
    // The regression guard: the retrieval metrics were added to the *existing*
    // metrics module, so the classification metrics have to keep working. The
    // numbers are the ten-ticket fixture's, unchanged from M4.
    const ten = [
      { predicted: "bug", actual: "bug" },
      { predicted: "bug", actual: "bug" },
      { predicted: "bug", actual: "bug" },
      { predicted: "bug", actual: "bug" },
      { predicted: "question", actual: "bug" },
      { predicted: "question", actual: "bug" },
      { predicted: "bug", actual: "question" },
      { predicted: "question", actual: "question" },
      { predicted: "question", actual: "question" },
      { predicted: "question", actual: "question" },
    ];
    expect(accuracy(ten)).toBeCloseTo(0.7, 12);
    expect(precision(ten, "bug")).toBeCloseTo(0.8, 12);
    expect(recall(ten, "bug")).toBeCloseTo(4 / 6, 12);
    expect(f1(ten, "bug")).toBeCloseTo(8 / 11, 12);
    const matrix = confusionMatrix(ten);
    expect(matrix.counts).toEqual([
      [4, 2],
      [1, 3],
    ]);
    expect(matrix.macroF1).toBeCloseTo((8 / 11 + 6 / 9) / 2, 12);
  });

  it("agrees with the shared parity fixture the Python side also reads", () => {
    const fixture = JSON.parse(
      readFileSync(new URL("../parity.json", import.meta.url), "utf8"),
    ) as {
      retrieval: {
        queries: RankedQuery[];
        recallAtK: number;
        meanReciprocalRank: number;
        ndcg: number;
      };
    };
    const expected = fixture.retrieval;
    expect(expected.queries).toEqual(THREE_DOCUMENTS);
    expect(recallAtK(expected.queries, 3)).toBe(expected.recallAtK);
    expect(meanReciprocalRank(expected.queries)).toBe(
      expected.meanReciprocalRank,
    );
    expect(ndcg(expected.queries)).toBe(expected.ndcg);
  });
});
