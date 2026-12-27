import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { loadCorpus } from "../../../shared/retrieval/index.ts";
import type * as Solution from "../solution/index.ts";

const { compareContextualRetrieval } = await load<typeof Solution>("index");

it("measures recall@k on the held-out split only", () => {
  const corpus = loadCorpus();
  const report = compareContextualRetrieval(corpus);
  expect(report.questions).toBe(12);
  expect(report.k).toBe(5);
});

it("reports the measured recall of chunks embedded by hashVector, not by a borrowed neighbour", () => {
  const corpus = loadCorpus();
  const report = compareContextualRetrieval(corpus);
  // Pin the numbers the hashVector-based chunks actually produce. An earlier
  // `embed`, which returned the nearest stored vector for unknown text,
  // silently borrowed a question's or the whole document's vector for a chunk
  // and printed 0.4167 / 0.5 instead. Today's `embed` hashes the chunk itself
  // and gives these same numbers.
  expect(report.plainRecallAtK).toBeCloseTo(0.375, 12);
  expect(report.contextualRecallAtK).toBeCloseTo(0.5, 12);
});

it("improves recall at a smaller k too", () => {
  const corpus = loadCorpus();
  const report = compareContextualRetrieval(corpus, { k: 3 });
  expect(report.k).toBe(3);
  expect(report.plainRecallAtK).toBeCloseTo(0.375, 12);
  expect(report.contextualRecallAtK).toBeCloseTo(11 / 24, 12);
});

it("returns recall in [0, 1] for both variants", () => {
  const corpus = loadCorpus();
  const report = compareContextualRetrieval(corpus);
  expect(report.plainRecallAtK).toBeGreaterThanOrEqual(0);
  expect(report.plainRecallAtK).toBeLessThanOrEqual(1);
  expect(report.contextualRecallAtK).toBeGreaterThanOrEqual(0);
  expect(report.contextualRecallAtK).toBeLessThanOrEqual(1);
});
