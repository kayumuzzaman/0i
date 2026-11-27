/**
 * The shared measurement layer's own tests.
 *
 * Every expected value here can be checked on paper: the fixture is ten
 * labelled tickets and the counts are written out in the test names and
 * comments. `code/py/shared/metrics/` holds the Python twin of this suite, and
 * the two assert the same numbers, so a reader who moves between the
 * TypeScript and the Python side of the book sees one F1 score, not two.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  accuracy,
  confusionMatrix,
  countsFor,
  f1,
  type PredictionPair,
  precision,
  recall,
  thresholdSweep,
} from "./index.ts";

/**
 * Ten labelled tickets.
 *
 * actual bug      -> predicted bug: 4   (TP for bug)
 * actual bug      -> predicted question: 2   (FN for bug)
 * actual question -> predicted bug: 1   (FP for bug)
 * actual question -> predicted question: 3   (TN for bug)
 */
const TEN: PredictionPair[] = [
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

describe("the shared measurement layer", () => {
  it("counts a two-class problem the way the table says", () => {
    expect(countsFor(TEN, "bug")).toEqual({ tp: 4, fp: 1, fn: 2, tn: 3 });
    expect(countsFor(TEN, "question")).toEqual({ tp: 3, fp: 2, fn: 1, tn: 4 });
  });

  it("scores the ten-ticket fixture the way a reader can work out on paper", () => {
    // accuracy = (4 + 3) / 10 = 0.7
    expect(accuracy(TEN)).toBeCloseTo(0.7, 12);
    // precision(bug) = TP / (TP + FP) = 4 / 5 = 0.8
    expect(precision(TEN, "bug")).toBeCloseTo(0.8, 12);
    // recall(bug) = TP / (TP + FN) = 4 / 6 = 0.666666...
    expect(recall(TEN, "bug")).toBeCloseTo(4 / 6, 12);
    // f1(bug) = 2 * TP / (2 * TP + FP + FN) = 8 / 11 = 0.727272...
    expect(f1(TEN, "bug")).toBeCloseTo(8 / 11, 12);
    // precision(question) = 3 / (3 + 2) = 0.6
    expect(precision(TEN, "question")).toBeCloseTo(0.6, 12);
    // recall(question) = 3 / (3 + 1) = 0.75
    expect(recall(TEN, "question")).toBeCloseTo(0.75, 12);
    // f1(question) = 6 / (6 + 2 + 1) = 6 / 9 = 0.666666...
    expect(f1(TEN, "question")).toBeCloseTo(6 / 9, 12);
  });

  it("returns zeros, not NaN, for an empty input set", () => {
    expect(accuracy([])).toBe(0);
    expect(precision([], "bug")).toBe(0);
    expect(recall([], "bug")).toBe(0);
    expect(f1([], "bug")).toBe(0);
    expect(countsFor([], "bug")).toEqual({ tp: 0, fp: 0, fn: 0, tn: 0 });
  });

  it("defines a zero denominator as zero, and says which one it was", () => {
    // The model called one thing positive and it was wrong: precision is 0,
    // and the counts show why (tp + fp = 1, tp + fn = 0).
    const oneWrong = [{ predicted: "bug", actual: "question" }];
    expect(precision(oneWrong, "bug")).toBe(0);
    expect(recall(oneWrong, "bug")).toBe(0);
    expect(f1(oneWrong, "bug")).toBe(0);
    expect(countsFor(oneWrong, "bug")).toEqual({ tp: 0, fp: 1, fn: 0, tn: 0 });

    // The model never called anything positive, so precision has no
    // denominator at all and returns 0 rather than NaN. There was one real
    // bug and the model missed it, so recall is 0 too.
    const nonePredicted = [{ predicted: "question", actual: "bug" }];
    expect(precision(nonePredicted, "bug")).toBe(0);
    expect(recall(nonePredicted, "bug")).toBe(0);
    expect(f1(nonePredicted, "bug")).toBe(0);
    expect(countsFor(nonePredicted, "bug")).toEqual({
      tp: 0,
      fp: 0,
      fn: 1,
      tn: 0,
    });

    // The mirror image: the model called something positive that was not, and
    // there was no real positive at all, so recall has no denominator.
    const noneActual = [{ predicted: "bug", actual: "question" }];
    expect(precision(noneActual, "bug")).toBe(0);
    expect(recall(noneActual, "bug")).toBe(0);
    expect(countsFor(noneActual, "bug")).toEqual({
      tp: 0,
      fp: 1,
      fn: 0,
      tn: 0,
    });
  });

  it("accepts a class that never appears and scores it as zero", () => {
    expect(precision(TEN, "feature-request")).toBe(0);
    expect(recall(TEN, "feature-request")).toBe(0);
    expect(f1(TEN, "feature-request")).toBe(0);
    expect(countsFor(TEN, "feature-request")).toEqual({
      tp: 0,
      fp: 0,
      fn: 0,
      tn: 10,
    });
  });

  it("builds the confusion matrix with the true labels down the rows", () => {
    const matrix = confusionMatrix(TEN);
    expect(matrix.classes).toEqual(["bug", "question"]);
    // rows are what was true, columns are what the model said
    expect(matrix.counts).toEqual([
      [4, 2],
      [1, 3],
    ]);
    expect(matrix.total).toBe(10);
    expect(matrix.accuracy).toBeCloseTo(0.7, 12);
    expect(matrix.perClass.map((row) => row.class)).toEqual([
      "bug",
      "question",
    ]);
    expect(matrix.perClass[0]?.support).toBe(6);
    expect(matrix.perClass[0]?.predicted).toBe(5);
    expect(matrix.perClass[0]?.precision).toBeCloseTo(0.8, 12);
    expect(matrix.perClass[0]?.recall).toBeCloseTo(4 / 6, 12);
    expect(matrix.perClass[0]?.f1).toBeCloseTo(8 / 11, 12);
    expect(matrix.perClass[1]?.precision).toBeCloseTo(0.6, 12);
    expect(matrix.perClass[1]?.recall).toBeCloseTo(0.75, 12);
    expect(matrix.perClass[1]?.f1).toBeCloseTo(6 / 9, 12);
    // macro F1 = (8/11 + 6/9) / 2 = 0.696969...
    expect(matrix.macroF1).toBeCloseTo((8 / 11 + 6 / 9) / 2, 12);
    expect(matrix.macroPrecision).toBeCloseTo((0.8 + 0.6) / 2, 12);
    expect(matrix.macroRecall).toBeCloseTo((4 / 6 + 0.75) / 2, 12);
  });

  it("gives an empty matrix for an empty input set", () => {
    const matrix = confusionMatrix([]);
    expect(matrix.classes).toEqual([]);
    expect(matrix.counts).toEqual([]);
    expect(matrix.total).toBe(0);
    expect(matrix.accuracy).toBe(0);
    expect(matrix.perClass).toEqual([]);
    expect(matrix.macroF1).toBe(0);
  });

  it("keeps a pinned class list, including a class that never appears", () => {
    const matrix = confusionMatrix(TEN, ["question", "bug", "spam"]);
    expect(matrix.classes).toEqual(["question", "bug", "spam"]);
    expect(matrix.counts).toEqual([
      [3, 1, 0],
      [2, 4, 0],
      [0, 0, 0],
    ]);
    expect(matrix.perClass[2]).toEqual({
      class: "spam",
      support: 0,
      predicted: 0,
      precision: 0,
      recall: 0,
      f1: 0,
    });
  });

  it("sweeps a threshold and calls a score on the threshold positive", () => {
    const items = [
      { score: 0.9, actual: "bug" },
      { score: 0.8, actual: "bug" },
      { score: 0.6, actual: "question" },
      { score: 0.4, actual: "question" },
    ];
    const sweep = thresholdSweep(items, [0.5, 0.7, 0.8, 0.95], "bug");
    expect(sweep.map((point) => point.threshold)).toEqual([
      0.5, 0.7, 0.8, 0.95,
    ]);
    // At 0.5 three of the four scores clear the threshold: the two bugs are
    // right, and the question that scored 0.6 is a false positive.
    expect(sweep[0]).toEqual({
      threshold: 0.5,
      tp: 2,
      fp: 1,
      fn: 0,
      tn: 1,
      predictedPositive: 3,
      actualPositive: 2,
      accuracy: 0.75,
      precision: 2 / 3,
      recall: 1,
      f1: 0.8,
    });
    // At 0.7 only the two bugs are positive, and both are right.
    expect(sweep[1]).toEqual({
      threshold: 0.7,
      tp: 2,
      fp: 0,
      fn: 0,
      tn: 2,
      predictedPositive: 2,
      actualPositive: 2,
      accuracy: 1,
      precision: 1,
      recall: 1,
      f1: 1,
    });
    // At 0.8 the score that sits exactly on the threshold still counts as
    // positive, so the row is the same as at 0.7.
    expect(sweep[2]).toEqual({
      ...(sweep[1] as (typeof sweep)[number]),
      threshold: 0.8,
    });
    // At 0.95 nothing is positive: precision has no denominator, recall has
    // none either, and neither is NaN.
    expect(sweep[3]).toEqual({
      threshold: 0.95,
      tp: 0,
      fp: 0,
      fn: 2,
      tn: 2,
      predictedPositive: 0,
      actualPositive: 2,
      accuracy: 0.5,
      precision: 0,
      recall: 0,
      f1: 0,
    });
  });

  it("sweeps an empty input set to zeros and keeps the thresholds in order", () => {
    const sweep = thresholdSweep([], [0.9, 0.1], "bug");
    expect(sweep).toHaveLength(2);
    for (const point of sweep) {
      expect(point.accuracy).toBe(0);
      expect(point.precision).toBe(0);
      expect(point.recall).toBe(0);
      expect(point.f1).toBe(0);
    }
    expect(thresholdSweep([], [], "bug")).toEqual([]);
  });

  it("refuses pairs that are not pairs", () => {
    expect(() => accuracy([] as unknown as PredictionPair[])).not.toThrow();
    expect(() =>
      accuracy([{ predicted: 1, actual: 2 } as unknown as PredictionPair]),
    ).toThrow();
    expect(() => accuracy(null as unknown as PredictionPair[])).toThrow();
    expect(() =>
      f1([{ predicted: "a" } as unknown as PredictionPair], "a"),
    ).toThrow();
  });

  it("agrees with the shared parity fixture the Python side also reads", () => {
    // The fixture holds one copy of the expected numbers, so the two language
    // tracks are pinned to the same answers and cannot drift apart.
    const fixture = JSON.parse(
      readFileSync(new URL("../parity.json", import.meta.url), "utf8"),
    ) as {
      fixture: PredictionPair[];
      accuracy: number;
      precisionBug: number;
      recallBug: number;
      f1Bug: number;
      macroF1: number;
      counts: number[][];
      scored: { score: number; actual: string }[];
      sweep: {
        threshold: number;
        tp: number;
        fp: number;
        fn: number;
        tn: number;
      }[];
    };
    expect(fixture.fixture).toEqual(TEN);
    const matrix = confusionMatrix(TEN);
    expect(accuracy(TEN)).toBe(fixture.accuracy);
    expect(precision(TEN, "bug")).toBe(fixture.precisionBug);
    expect(recall(TEN, "bug")).toBe(fixture.recallBug);
    expect(f1(TEN, "bug")).toBe(fixture.f1Bug);
    expect(matrix.macroF1).toBe(fixture.macroF1);
    expect(matrix.counts).toEqual(fixture.counts);
    const sweep = thresholdSweep(
      fixture.scored,
      fixture.sweep.map((point) => point.threshold),
      "bug",
    );
    expect(
      sweep.map((point) => ({
        threshold: point.threshold,
        tp: point.tp,
        fp: point.fp,
        fn: point.fn,
        tn: point.tn,
      })),
    ).toEqual(fixture.sweep);
  });
});
