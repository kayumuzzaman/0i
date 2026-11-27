/**
 * Tests for the shared trained reranker.
 *
 * These are behaviour tests, not string matches: they check the scores the
 * model actually produces, the held-out measurement pinned in the artifact,
 * and cross-language parity. A mutation that replaces the learned weights
 * with the old lexical formula changes the scores and fails the parity test.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildCorpusIndex,
  embed,
  loadCorpus,
  retrieve,
  tokenize,
} from "../retrieval/index.ts";
import {
  extractFeatures,
  heldOutMetrics,
  loadModel,
  rerank,
  rerankScored,
  score,
} from "./index.ts";

const PARITY = JSON.parse(
  readFileSync(new URL("./parity.json", import.meta.url), "utf8"),
) as {
  cases: {
    question: string;
    candidates: { id: string; score: number }[];
    scores: number[];
  }[];
};

describe("the pinned model artifact", () => {
  it("holds genuinely trained weights, not the old hand-written formula", () => {
    const model = loadModel();
    expect(model.features).toEqual([
      "retrieval_score",
      "coverage",
      "idf_coverage",
      "title_coverage",
      "overlap_log",
      "doc_len_log",
    ]);
    expect(model.weights).toHaveLength(6);
    expect(model.weights.some((weight) => Math.abs(weight) > 1e-6)).toBe(true);
    // The six learned numbers, pinned. Replacing them with any other model
    // (including the old IDF rule) breaks the score assertions below.
    expect(model.weights).toEqual([
      0.17929844, 0.22473644, 0.22636692, 0.16564475, 0.77572535, -1.1666087,
    ]);
    expect(model.bias).toBe(-0.41609827);
    expect(model.training.pairs).toBe(2496);
    expect(model.training.positives).toBe(78);
    expect(model.training.split).toBe("train");
  });

  it("improves MRR and nDCG on splits the training never saw", () => {
    const metrics = heldOutMetrics();
    for (const split of ["validation", "test"]) {
      const entry = metrics[split];
      expect(entry).toBeDefined();
      if (entry === undefined) continue;
      expect(entry.after.meanReciprocalRank).toBeGreaterThan(
        entry.before.meanReciprocalRank,
      );
      expect(entry.after.ndcg).toBeGreaterThan(entry.before.ndcg);
      expect(entry.after.recallAtK).toBe(entry.before.recallAtK);
    }
    // The test split's measured numbers, frozen by an actual held-out run.
    expect(metrics.test?.before.meanReciprocalRank).toBe(0.423611);
    expect(metrics.test?.after.meanReciprocalRank).toBe(0.583333);
    expect(metrics.test?.before.ndcg).toBe(0.415111);
    expect(metrics.test?.after.ndcg).toBe(0.518858);
  });
});

describe("rerank", () => {
  it("reproduces the exact pinned scores (TS/Py parity)", () => {
    for (const testCase of PARITY.cases) {
      expect(rerank(testCase.question, testCase.candidates)).toEqual(
        testCase.scores,
      );
    }
  });

  it("returns one score per candidate, in input order", () => {
    const candidates = PARITY.cases[0]?.candidates ?? [];
    expect(rerank("anything", [])).toEqual([]);
    expect(rerank("anything", candidates)).toHaveLength(candidates.length);
  });

  it("scores candidates not in the corpus without crashing", () => {
    const scores = rerank("a question", [
      { id: "KES-DOC-UNKNOWN", score: 0.2 },
    ]);
    expect(scores).toHaveLength(1);
    expect(scores[0]).toBeGreaterThanOrEqual(0);
    expect(scores[0]).toBeLessThanOrEqual(1);
  });

  it("does NOT reproduce the old lexical IDF stand-in's scores", () => {
    // The old formula was `1 - exp(-matched * coverage / 6)`. If the learned
    // weights are swapped for that rule, this test fails: the model's scores
    // are materially different for the same (question, document) pair.
    const model = loadModel();
    const question = "Which platform service delivers webhooks?";
    const candidate = {
      id: "KES-DOC-001",
      score: 0.52704627669473,
    };
    const idf = new Map(model.idf);
    const q = [...new Set(tokenize(question))].sort();
    const document = loadCorpus().documents.find((d) => d.id === candidate.id);
    const doc = new Set(tokenize(document?.text ?? ""));
    const found = q.filter((token) => doc.has(token));
    const matched = found.reduce(
      (sum, token) => sum + (idf.get(token) ?? model.defaultIdf),
      0,
    );
    const coverage = found.length / q.length;
    const old = 1 - Math.exp((-matched * coverage) / 6);
    const trained = score(question, candidate);
    expect(old).toBeGreaterThan(0.5);
    expect(Math.abs(trained - old)).toBeGreaterThan(0.1);
  });

  it("extracts six deterministic, bounded features", () => {
    const features = extractFeatures(
      "Which platform service delivers webhooks?",
      {
        id: "KES-DOC-001",
        score: 0.5,
      },
    );
    expect(features).toHaveLength(6);
    expect(features[0]).toBe(0.5);
    for (const value of features) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });

  it("orders candidates by the learned score, stably", () => {
    const index = buildCorpusIndex();
    const query = "Which platform service delivers webhooks?";
    const candidates = retrieve(embed(query), index, { k: 10 });
    const ranked = rerankScored(query, candidates);
    expect(ranked).toHaveLength(candidates.length);
    for (let i = 1; i < ranked.length; i += 1) {
      expect(ranked[i]?.rerankScore).toBeLessThanOrEqual(
        ranked[i - 1]?.rerankScore ?? 1,
      );
    }
    expect(new Set(ranked.map((c) => c.id))).toEqual(
      new Set(candidates.map((c) => c.id)),
    );
  });
});
