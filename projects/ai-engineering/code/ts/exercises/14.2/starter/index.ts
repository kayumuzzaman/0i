/**
 * Exercise 14.2: compare three embedding models, offline.
 *
 * A reader choosing an embedding model for a real RAG system weighs four
 * things: how much of what matters it finds (recall@k), how high it ranks
 * the right answer (nDCG), what it costs, and how long it takes. This
 * exercise measures all four for three models on Kestrel's twelve held-out
 * test questions, from vectors the book ships -- no model download and no
 * network.
 *
 * **What the three "models" really are.** They are **not** three real
 * embedding models. Each one is the book's shared lookup embedding
 * (`embed`, from `code/ts/shared/retrieval`) truncated to a different
 * number of leading dimensions: Kestrel-mini keeps the first 16 of the
 * vector's 64 dimensions, Kestrel-base the first 32, and Kestrel-large all
 * 64. That stands in for three real models of different size, the way a
 * real embedding API's dimension setting trades vector size for signal.
 * The price per million tokens and the latency are **EXAMPLE** numbers the
 * book assigned, not a real provider's pricing: they exist so the
 * comparison has a cost axis and a latency axis, the same ones Chapter 12
 * discusses for a real choice.
 *
 * The fixture at `exercises/14.2/fixture/models.json` carries, for each
 * model, the (truncated) vector for every one of the 40 Kestrel documents
 * and every one of the twelve test-split questions. Nothing is computed
 * from a live API; everything here was precomputed once and shipped.
 *
 * YOUR CHANGE: implement `compareModels`.
 *
 * - For each model, rank the 40 documents against each question's vector
 *   with the shared `cosineSimilarity`, keep the top `k`, and score the
 *   ranking for every question with the shared `retrievalMetrics`
 *   (recall@k, MRR, nDCG) -- the same arithmetic Chapter 14's lab uses, not
 *   a private copy.
 * - A tie in the per-document ranking keeps the document that comes first
 *   in the fixture's document order (the same rule the shared
 *   `searchIndex` uses).
 * - Return one row per model, in the fixture's model order, each with the
 *   model's `id`, `label`, `dims`, `pricePerMillionTokens`, `latencyMs` and
 *   its `metrics`.
 *
 * `winners` is already implemented: once you have the rows, it reports
 * which model wins on each measure (recall@k and nDCG: highest wins; cost
 * and latency: lowest wins), breaking a tie in favour of the model that
 * comes first in the rows you pass it.
 */
import { readFileSync } from "node:fs";

import type { RetrievalMetrics } from "../../../shared/metrics/index.ts";

export type Question = {
  id: string;
  text: string;
  relevantDocIds: string[];
};

export type Model = {
  id: string;
  label: string;
  dims: number;
  pricePerMillionTokens: number;
  latencyMs: number;
  docVectors: Record<string, number[]>;
  questionVectors: Record<string, number[]>;
};

export type ModelResult = {
  id: string;
  label: string;
  dims: number;
  pricePerMillionTokens: number;
  latencyMs: number;
  metrics: RetrievalMetrics;
};

type FixtureFile = {
  provenance: string;
  questions: Question[];
  models: Model[];
  documentIds: string[];
};

const FIXTURE = new URL("../fixture/models.json", import.meta.url);

function loadFixture(): FixtureFile {
  return JSON.parse(readFileSync(FIXTURE, "utf8")) as FixtureFile;
}

const FIXTURE_DATA = loadFixture();

/** Where this data came from, so the reader can say it out loud. */
export const PROVENANCE: string = FIXTURE_DATA.provenance;

/** The twelve held-out test questions, each with its relevant document id. */
export const QUESTIONS: Question[] = FIXTURE_DATA.questions;

/** The three models' metadata and precomputed vectors. */
export const MODELS: Model[] = FIXTURE_DATA.models;

/** How many results each model's ranking keeps. */
export const DEFAULT_K = 5;

export function compareModels(_k: number = DEFAULT_K): ModelResult[] {
  throw new Error(
    "not implemented yet: rank each model's documents with the shared " +
      "cosineSimilarity and score the ranking with the shared retrievalMetrics",
  );
}

function best(
  rows: ModelResult[],
  key: (row: ModelResult) => number,
  highest: boolean,
): string {
  let chosenId: string | undefined;
  let chosenValue: number | undefined;
  for (const row of rows) {
    const value = key(row);
    if (
      chosenValue === undefined ||
      (highest ? value > chosenValue : value < chosenValue)
    ) {
      chosenId = row.id;
      chosenValue = value;
    }
  }
  if (chosenId === undefined) {
    throw new Error("winners: no rows to compare");
  }
  return chosenId;
}

/**
 * Which model wins on each measure.
 *
 * recall@k and nDCG: highest wins. Cost and latency: lowest wins. A tie is
 * broken in favour of the model that comes first in `results`.
 */
export function winners(results: ModelResult[]): Record<string, string> {
  return {
    recallAtK: best(results, (r) => r.metrics.recallAtK, true),
    ndcg: best(results, (r) => r.metrics.ndcg, true),
    cost: best(results, (r) => r.pricePerMillionTokens, false),
    latency: best(results, (r) => r.latencyMs, false),
  };
}
