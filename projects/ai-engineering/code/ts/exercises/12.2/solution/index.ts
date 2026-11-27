/**
 * Exercise 12.2, the reference solution: an embedding-plus-classifier
 * baseline for ticket triage.
 *
 * Chapter 7's calling-models choice and Project B's LLM classifier are not
 * the only way to triage a ticket. A much cheaper baseline: embed every
 * ticket, average the training tickets of each category into a centroid,
 * and label a new ticket with the nearest centroid's category.
 *
 * The tickets' real, pinned-model vectors are already shipped in
 * `code/shared/kestrel/full/embeddings.json` (the `tickets` array), each
 * with the `split` and `category` label it was given in M4's data, so this
 * exercise does not embed anything itself.
 *
 * YOUR CHANGE: implement `trainCentroids` and `classify`.
 *
 * - `trainCentroids` groups the training tickets' vectors by category and
 *   returns each category's centroid (use the shared layer's `centroid` --
 *   do not average vectors by hand).
 * - `classify` scores a vector against every centroid with the shared
 *   layer's `cosineSimilarity` and returns the category of the closest one.
 *   A tie goes to the category that sorts first alphabetically.
 *
 * Project B's recorded classifier gets 14 of the 15 held-out tickets'
 * category right (`code/ts/projects/b-triage/tests/acceptance.test.ts`,
 * "scores against a labelled split") -- a different split and a different,
 * LLM-based method, so `compareWithProjectB` reports both numbers side by
 * side rather than pretending they measure the same thing.
 */

import { readFileSync } from "node:fs";
import {
  accuracy,
  type PredictionPair,
} from "../../../shared/metrics/index.ts";
import { centroid, cosineSimilarity } from "../../../shared/retrieval/index.ts";

const TICKETS_FILE = new URL(
  "../../../../shared/kestrel/full/embeddings.json",
  import.meta.url,
);

/** Project B's recorded classifier's accuracy on its own 15-ticket held-out
 * split (see the module doc comment for where that number comes from). */
export const PROJECT_B_ACCURACY = 14 / 15;

export type Ticket = {
  id: string;
  split: string;
  category: string;
  vector: number[];
};

/** The 200 sampled tickets the pinned model embedded, with their labels. */
export function loadTickets(): Ticket[] {
  const payload = JSON.parse(readFileSync(TICKETS_FILE, "utf8")) as {
    tickets: {
      id: string;
      split: string;
      category: string;
      vector: number[];
    }[];
  };
  return payload.tickets.map((row) => ({
    id: row.id,
    split: row.split,
    category: row.category,
    vector: row.vector,
  }));
}

/**
 * Each category's centroid, over the `train`-split tickets only.
 *
 * Throws a `RangeError` if there is no training ticket at all.
 */
export function trainCentroids(tickets: Ticket[]): Record<string, number[]> {
  const byCategory: Record<string, number[][]> = {};
  for (const ticket of tickets) {
    if (ticket.split !== "train") continue;
    const group = byCategory[ticket.category] ?? [];
    group.push(ticket.vector);
    byCategory[ticket.category] = group;
  }
  const categories = Object.keys(byCategory);
  if (categories.length === 0) {
    throw new RangeError("no training ticket to build a centroid from");
  }
  const centroids: Record<string, number[]> = {};
  for (const category of categories) {
    centroids[category] = centroid(byCategory[category] ?? []);
  }
  return centroids;
}

/**
 * The category of the centroid closest to `vector` by cosine similarity.
 *
 * Throws a `RangeError` if `centroids` is empty. A tie goes to the category
 * that sorts first alphabetically.
 */
export function classify(
  vector: number[],
  centroids: Record<string, number[]>,
): string {
  const categories = Object.keys(centroids).sort();
  if (categories.length === 0) {
    throw new RangeError("centroids must not be empty");
  }
  let bestCategory = "";
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const category of categories) {
    const score = cosineSimilarity(vector, centroids[category] ?? []);
    if (score > bestScore) {
      bestCategory = category;
      bestScore = score;
    }
  }
  return bestCategory;
}

/** Train on the `train` split, score on the `test` split. */
export function evaluateBaseline(tickets: Ticket[]): {
  size: number;
  accuracy: number;
  categories: string[];
} {
  const centroids = trainCentroids(tickets);
  const testTickets = tickets.filter((ticket) => ticket.split === "test");
  const pairs: PredictionPair[] = testTickets.map((ticket) => ({
    predicted: classify(ticket.vector, centroids),
    actual: ticket.category,
  }));
  return {
    size: pairs.length,
    accuracy: accuracy(pairs),
    categories: Object.keys(centroids).sort(),
  };
}

/** The baseline's accuracy next to Project B's recorded accuracy. */
export function compareWithProjectB(tickets: Ticket[]): {
  embeddingClassifierAccuracy: number;
  projectBAccuracy: number;
} {
  const report = evaluateBaseline(tickets);
  return {
    embeddingClassifierAccuracy: report.accuracy,
    projectBAccuracy: PROJECT_B_ACCURACY,
  };
}
