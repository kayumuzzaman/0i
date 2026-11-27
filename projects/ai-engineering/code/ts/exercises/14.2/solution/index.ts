/**
 * Exercise 14.2's solution. See `exercises/14.2/starter/index.ts` for the
 * contract.
 */
import { readFileSync } from "node:fs";

import {
  type RetrievalMetrics,
  retrievalMetrics,
} from "../../../shared/metrics/index.ts";
import { cosineSimilarity } from "../../../shared/retrieval/index.ts";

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

export const PROVENANCE: string = FIXTURE_DATA.provenance;
export const QUESTIONS: Question[] = FIXTURE_DATA.questions;
export const MODELS: Model[] = FIXTURE_DATA.models;
export const DEFAULT_K = 5;

export function compareModels(k: number = DEFAULT_K): ModelResult[] {
  return MODELS.map((model) => {
    const queries = QUESTIONS.map((question) => {
      const queryVector = model.questionVectors[question.id] ?? [];
      // A stable sort over the fixture's own document order, so two
      // documents with the same score keep the order the shared
      // searchIndex would give them.
      const ranked = Object.entries(model.docVectors)
        .map(([id, vector]) => ({
          id,
          score: cosineSimilarity(queryVector, vector),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, k)
        .map((entry) => entry.id);
      return { ranked, relevant: question.relevantDocIds };
    });
    return {
      id: model.id,
      label: model.label,
      dims: model.dims,
      pricePerMillionTokens: model.pricePerMillionTokens,
      latencyMs: model.latencyMs,
      metrics: retrievalMetrics(queries, k),
    };
  });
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

export function winners(results: ModelResult[]): Record<string, string> {
  return {
    recallAtK: best(results, (r) => r.metrics.recallAtK, true),
    ndcg: best(results, (r) => r.metrics.ndcg, true),
    cost: best(results, (r) => r.pricePerMillionTokens, false),
    latency: best(results, (r) => r.latencyMs, false),
  };
}
