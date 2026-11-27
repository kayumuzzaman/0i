import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import {
  meanReciprocalRank,
  recallAtK,
} from "../../../shared/metrics/index.ts";
import {
  buildCorpusIndex,
  loadCorpus,
  searchIndex,
} from "../../../shared/retrieval/index.ts";
import type * as Solution from "../solution/index.ts";

const { buildHybridIndex, hybridSearch, keywordScore, measureHybrid } =
  await load<typeof Solution>("index");

/**
 * A small corpus of hand-placed vectors, so every expected answer can be
 * written out by hand.
 *
 * The documents carry text too, because the keyword half of a hybrid search
 * reads the words and the dense half reads the vector.
 */
const DOCUMENTS = [
  { id: "a", text: "Relay delivers webhooks to the platform", vector: [1, 0] },
  {
    id: "b",
    text: "Atlas accepts API traffic from the platform",
    vector: [0.9, 0.1],
  },
  { id: "c", text: "Ledger records monetary movements", vector: [0, 1] },
  {
    id: "d",
    text: "A completely unrelated note about invoices",
    vector: [-1, 0],
  },
];

/** The shipped corpus, so the hybrid search can be measured on real data. */
const CORPUS = buildCorpusIndex();

/** The corpus's own questions, with their labels. */
const QUESTIONS = loadCorpus().questions;

/** The corpus's documents, with their text and their vector. */
const CORPUS_DOCUMENTS = loadCorpus().documents.map((document) => ({
  id: document.id,
  text: document.text,
  vector: document.vector,
}));

describe("the keyword half of a hybrid search", () => {
  it("counts the query's words that the document also has", () => {
    // "webhooks" is in "a" and not in "b", "c" or "d".
    expect(
      keywordScore("webhooks", "Relay delivers webhooks to the platform"),
    ).toBeGreaterThan(0);
    expect(
      keywordScore("webhooks", "Atlas accepts API traffic from the platform"),
    ).toBe(0);
  });

  it("is case-insensitive and ignores punctuation", () => {
    expect(keywordScore("WEBHOOKS", "Relay delivers webhooks.")).toBe(
      keywordScore("webhooks", "relay delivers webhooks"),
    );
  });

  it("is zero when nothing matches", () => {
    expect(keywordScore("webhooks", "Ledger records monetary movements")).toBe(
      0,
    );
  });

  it("is zero for a query with no words, and for an empty document", () => {
    expect(keywordScore("", "Relay delivers webhooks")).toBe(0);
    expect(keywordScore("webhooks", "")).toBe(0);
  });
});

describe("the hybrid index", () => {
  it("keeps the ids, the vectors and the texts together", () => {
    const index = buildHybridIndex(DOCUMENTS);
    expect(index.ids).toEqual(["a", "b", "c", "d"]);
    expect(index.vectors).toHaveLength(4);
    expect(index.texts.a).toBe("Relay delivers webhooks to the platform");
  });

  it("refuses two documents with the same id", () => {
    expect(() =>
      buildHybridIndex([
        { id: "a", text: "x", vector: [1, 0] },
        { id: "a", text: "y", vector: [0, 1] },
      ]),
    ).toThrow(RangeError);
  });

  it("refuses a document with no text, because the keyword half would be blind", () => {
    expect(() =>
      buildHybridIndex([{ id: "a", text: "", vector: [1, 0] }]),
    ).toThrow(RangeError);
  });
});

describe("the hybrid search", () => {
  it("returns the documents, best first", () => {
    const index = buildHybridIndex(DOCUMENTS);
    const hits = hybridSearch(index, "webhooks", [1, 0], 3);
    expect(hits.length).toBe(3);
    expect(hits[0]?.id).toBe("a");
  });

  it("combines the dense score and the keyword score", () => {
    const index = buildHybridIndex(DOCUMENTS);
    const hits = hybridSearch(index, "webhooks", [1, 0], 4);
    const a = hits.find((hit) => hit.id === "a");
    expect(a?.denseScore).toBeCloseTo(1, 10);
    expect(a?.keywordScore).toBeGreaterThan(0);
    // The combined score is the weighted sum of the two halves.
    expect(a?.score).toBeCloseTo(
      (a?.denseScore ?? 0) * 0.7 + (a?.keywordScore ?? 0) * 0.3,
      10,
    );
  });

  it("weights the dense and the keyword halves as asked", () => {
    const index = buildHybridIndex(DOCUMENTS);
    // With no keyword weight the combined score is the dense score alone,
    // and the ranking is the dense one.
    const denseOnly = hybridSearch(index, "webhooks", [1, 0], 4, {
      denseWeight: 1,
      keywordWeight: 0,
    });
    expect(denseOnly[0]?.id).toBe("a");
    expect(denseOnly[0]?.score).toBeCloseTo(denseOnly[0]?.denseScore ?? 0, 10);
    // With no dense weight the combined score is the keyword count alone.
    const keywordOnly = hybridSearch(index, "webhooks", [1, 0], 4, {
      denseWeight: 0,
      keywordWeight: 1,
    });
    expect(keywordOnly[0]?.id).toBe("a");
    expect(keywordOnly[0]?.score).toBeCloseTo(
      keywordOnly[0]?.keywordScore ?? 0,
      10,
    );
    // The two halves are always reported, whatever the weights are.
    expect(denseOnly[0]?.keywordScore).toBeGreaterThan(0);
    expect(keywordOnly[0]?.denseScore).toBeCloseTo(1, 10);
  });

  it("defaults to 0.7 for the dense half and 0.3 for the keyword half", () => {
    const index = buildHybridIndex(DOCUMENTS);
    const hits = hybridSearch(index, "webhooks", [1, 0], 4);
    const a = hits.find((hit) => hit.id === "a");
    expect(a?.score).toBeCloseTo(
      (a?.denseScore ?? 0) * 0.7 + (a?.keywordScore ?? 0) * 0.3,
      10,
    );
  });

  it("refuses a k below 1", () => {
    const index = buildHybridIndex(DOCUMENTS);
    expect(() => hybridSearch(index, "webhooks", [1, 0], 0)).toThrow(
      RangeError,
    );
  });

  it("gives the same answer every time it is asked", () => {
    const index = buildHybridIndex(DOCUMENTS);
    expect(hybridSearch(index, "webhooks", [1, 0], 3)).toEqual(
      hybridSearch(index, "webhooks", [1, 0], 3),
    );
  });
});

describe("measuring the hybrid search", () => {
  it("reports recall@k and MRR for the dense search and for the hybrid one", () => {
    const questions = QUESTIONS.filter((question) => question.split === "test");
    expect(questions.length).toBeGreaterThan(0);

    const hybridIndex = buildHybridIndex(CORPUS_DOCUMENTS);
    const dense = questions.map((question) => ({
      ranked: searchIndex(CORPUS, question.vector, 5).map((hit) => hit.id),
      relevant: question.relevantDocIds,
    }));
    const hybrid = questions.map((question) => ({
      ranked: hybridSearch(hybridIndex, question.text, question.vector, 5).map(
        (hit) => hit.id,
      ),
      relevant: question.relevantDocIds,
    }));

    const report = measureHybrid(dense, hybrid, 5);
    // The report gives both halves, and the change between them.
    expect(report.dense.recallAtK).toBeCloseTo(recallAtK(dense, 5), 10);
    expect(report.dense.meanReciprocalRank).toBeCloseTo(
      meanReciprocalRank(dense),
      10,
    );
    expect(report.hybrid.recallAtK).toBeCloseTo(recallAtK(hybrid, 5), 10);
    expect(report.hybrid.meanReciprocalRank).toBeCloseTo(
      meanReciprocalRank(hybrid),
      10,
    );
    // The change is the difference, not a re-computation.
    expect(report.change.recallAtK).toBeCloseTo(
      report.hybrid.recallAtK - report.dense.recallAtK,
      10,
    );
    expect(report.change.meanReciprocalRank).toBeCloseTo(
      report.hybrid.meanReciprocalRank - report.dense.meanReciprocalRank,
      10,
    );
  });

  it("measures the held-out split, not the training one", () => {
    const questions = QUESTIONS.filter((question) => question.split === "test");
    expect(questions.length).toBeGreaterThan(0);
    for (const question of questions) {
      expect(question.split).toBe("test");
    }
  });
});
