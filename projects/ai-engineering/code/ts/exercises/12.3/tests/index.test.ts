import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Index from "../solution/index.ts";

const index = await load<typeof Index>("index");

/**
 * Exercise 12.3's tests.
 *
 * The Python twin of this suite lives at
 * `code/py/exercises/12.3/tests/test_index.py`; the two assert the same
 * numbers, so a reader who moves between the language tracks sees one answer,
 * not two.
 */

it("loads the shipped corpus and the test split", () => {
  // The exercise reads the shipped vectors, not a model.
  const corpus = index.loadCorpus();
  expect(corpus.documents.length).toBe(40);
  expect(corpus.questions.length).toBe(100);
  // Only the held-out split is measured (R28).
  expect(corpus.testQuestions.length).toBe(12);
  for (const question of corpus.testQuestions) {
    expect(question.relevant.length).toBeGreaterThan(0);
  }
});

it("truncate cuts to the first dimensions", () => {
  expect(index.truncate([1, 2, 3, 4], 2)).toEqual([1, 2]);
  expect(index.truncate([1, 2, 3, 4], 4)).toEqual([1, 2, 3, 4]);
});

it("truncate rejects a bad dimension count", () => {
  expect(() => index.truncate([1, 2], 0)).toThrow(RangeError);
  expect(() => index.truncate([1, 2], 3)).toThrow(RangeError);
});

it("searchAt finds the answer at the full width", () => {
  // The full 384-dimensional vectors find every answer in the top five.
  const corpus = index.loadCorpus();
  const ranked = index.searchAt(corpus, 384, 5);
  expect(ranked.length).toBe(12);
  for (const entry of ranked) {
    expect(entry.found).toBe(entry.relevant.length);
  }
});

it("recall holds at the full width and falls as d falls", () => {
  // The hand-checkable curve.
  //
  // At the full 384 dimensions the held-out split is answered perfectly:
  // recall@5 is 1. At 64 dimensions three of the twelve questions lose their
  // answer from the top five, and at 8 dimensions most of them do.
  const corpus = index.loadCorpus();
  expect(index.recallAt(corpus, 384, 5)).toBe(1);
  expect(index.recallAt(corpus, 64, 5)).toBeCloseTo(17 / 24, 9);
  expect(index.recallAt(corpus, 32, 5)).toBeCloseTo(15 / 24, 9);
  expect(index.recallAt(corpus, 8, 5)).toBeCloseTo(9 / 24, 9);
});

it("the curve tells the story", () => {
  // The drop is not strictly monotone at every step -- a narrower vector can
  // score one question better by luck -- but the wide end is perfect and the
  // narrow end is not, and that is the story the chapter tells.
  const corpus = index.loadCorpus();
  const curve = index.recallCurve(corpus, [384, 256, 128, 64, 32, 16, 8], 5);
  expect(curve.map((point) => point.dimensions)).toEqual([
    384, 256, 128, 64, 32, 16, 8,
  ]);
  expect(curve[0]?.recallAtK).toBe(1);
  expect(curve[curve.length - 1]?.recallAtK ?? 1).toBeLessThan(1);
  expect(curve[curve.length - 1]?.recallAtK ?? 1).toBeLessThan(
    curve[3]?.recallAtK ?? 0,
  );
});

it("the curve reports the storage it saves", () => {
  // A truncated vector is a quarter of the bytes at a quarter of the width.
  const corpus = index.loadCorpus();
  const curve = index.recallCurve(corpus, [384, 96], 5);
  const full = curve[0];
  const quarter = curve[1];
  expect(full?.bytes).toBe(40 * 384 * 4);
  expect(quarter?.bytes).toBe(40 * 96 * 4);
  expect(quarter?.bytes).toBe((full?.bytes ?? 0) / 4);
});
