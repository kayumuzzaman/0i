import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Index from "../solution/index.ts";

const target = await load<typeof Index>("index");

/**
 * Exercise 14.1's tests. The Python twin is in `code/py/exercises/14.1/tests/`.
 *
 * The numbers below were produced by the shared retrieval layer and the
 * shared measurement layer over the twelve held-out test questions: they are
 * the same numbers Lab 14 reports for the document-level metric, and the
 * evidence coverage is the hand-checked count of questions whose first chunk
 * carries the evidence quote.
 */

it("measures the twelve held-out test questions", async () => {
  const report = target.chunkSizeReport(400, 80, 3);
  expect(report.questionCount).toBe(12);
  expect(report.rows).toHaveLength(12);
  expect(report.chunkSize).toBe(400);
  expect(report.overlap).toBe(80);
  expect(report.k).toBe(3);
});

it("the document-level metric does not move with the chunk size", async () => {
  const reports = target.compareChunkSizes([400, 200, 120, 100], 80, 3);
  const first = reports[0]?.documentRecall;
  expect(first?.recallAtK).toBeCloseTo(0.4166666666666667, 9);
  expect(first?.meanReciprocalRank).toBeCloseTo(0.40277777777777785, 9);
  expect(first?.ndcg).toBeCloseTo(0.37922087855997044, 9);
  for (const report of reports) {
    expect(report.documentRecall.recallAtK).toBeCloseTo(
      first?.recallAtK ?? 0,
      9,
    );
    expect(report.documentRecall.meanReciprocalRank).toBeCloseTo(
      first?.meanReciprocalRank ?? 0,
      9,
    );
    expect(report.documentRecall.ndcg).toBeCloseTo(first?.ndcg ?? 0, 9);
  }
});

it("the evidence coverage does move with the chunk size", async () => {
  const reports = target.compareChunkSizes([400, 200, 120, 100], 80, 3);
  // A 400-character chunk holds the whole document, so the evidence is
  // there whenever the right document is at the top: 3 of 12.
  expect(reports[0]?.evidenceCoverage).toBeCloseTo(0.25, 9);
  expect(reports[1]?.evidenceCoverage).toBeCloseTo(0.25, 9);
  // A 120-character chunk holds only the first lines of the document, and
  // one of the three answers falls outside them: 2 of 12.
  expect(reports[2]?.evidenceCoverage).toBeCloseTo(0.16666666666666666, 9);
  expect(reports[3]?.evidenceCoverage).toBeCloseTo(0.16666666666666666, 9);
  // Smaller chunks never help: the coverage never rises above the widest
  // chunk's.
  const widest = reports[0]?.evidenceCoverage ?? 0;
  for (const report of reports) {
    expect(report.evidenceCoverage).toBeLessThanOrEqual(widest + 1e-12);
  }
});

it("the citation is the first chunk of the best retrieved document", async () => {
  const report = target.chunkSizeReport(400, 80, 3);
  const row = report.rows[0];
  expect(row?.id).toBe("KES-QUESTION-039");
  expect(row?.ranked).toEqual(["KES-DOC-028", "KES-DOC-001", "KES-DOC-036"]);
  expect(row?.relevantDocIds).toEqual(["KES-DOC-020"]);
  expect(row?.documentHit).toBe(false);
  expect(row?.citationChunkId).toBe("KES-DOC-028-0");
  expect(row?.citationText.startsWith("Commerce credit approval matrix")).toBe(
    true,
  );
  expect(row?.evidenceInCitation).toBe(false);
});

it("a narrower chunk changes the citation but not the ranking", async () => {
  const wide = target.chunkSizeReport(400, 80, 3);
  const narrow = target.chunkSizeReport(120, 24, 3);
  expect(narrow.rows.map((row) => row.ranked)).toEqual(
    wide.rows.map((row) => row.ranked),
  );
  const wideText = wide.rows[0]?.citationText ?? "";
  const narrowText = narrow.rows[0]?.citationText ?? "";
  expect(narrowText.length).toBeLessThan(wideText.length);
  expect(narrow.rows[0]?.citationText.startsWith("Commerce credit")).toBe(true);
});

it("the reports keep the order they were asked for", async () => {
  const reports = target.compareChunkSizes([400, 100, 200], 80, 3);
  expect(reports.map((report) => report.chunkSize)).toEqual([400, 100, 200]);
});

it("an overlap at or above the chunk size is refused", async () => {
  expect(() => target.chunkSizeReport(100, 100, 3)).toThrow(RangeError);
  expect(() => target.chunkSizeReport(100, 200, 3)).toThrow(RangeError);
  expect(() => target.chunkSizeReport(0, 0, 3)).toThrow(RangeError);
});
