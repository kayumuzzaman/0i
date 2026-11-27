/**
 * Exercise 13.3: hybrid search — the solution.
 *
 * Two searches, one ranking. The dense half is the shared layer's cosine
 * similarity; the keyword half counts the query's words in the document; the
 * combined score is a weighted sum of the two.
 *
 * The similarity and the tokeniser come from the shared retrieval layer, and
 * the metrics come from the shared metrics module, so this exercise cannot
 * drift from Chapter 12's or Chapter 14's numbers.
 */

import {
  meanReciprocalRank,
  type RankedQuery,
  recallAtK,
} from "../../../shared/metrics/index.ts";
import {
  cosineSimilarity,
  type ScoredId,
  tokenize,
  type VectorIndex,
} from "../../../shared/retrieval/index.ts";

export type { RankedQuery, ScoredId, VectorIndex };
export { cosineSimilarity, meanReciprocalRank, recallAtK, tokenize };

/** One document in a hybrid index: an id, its text and its vector. */
export type HybridDocument = {
  /** The document's id. */
  id: string;
  /** The document's text, which the keyword half reads. */
  text: string;
  /** The document's vector, which the dense half reads. */
  vector: number[];
};

/** The index `buildHybridIndex` returns. */
export type HybridIndex = {
  /** The document ids, in the order they were given. */
  ids: string[];
  /** The vectors, in the same order. */
  vectors: number[][];
  /** Each document's text, keyed by id. */
  texts: Record<string, string>;
};

/** One hit of a hybrid search. */
export type HybridHit = {
  /** The document's id. */
  id: string;
  /** The combined score: the weighted sum of the two halves. */
  score: number;
  /** The cosine similarity between the query vector and the document. */
  denseScore: number;
  /** How many of the query's words the document also has. */
  keywordScore: number;
};

/** The options `hybridSearch` accepts. */
export type HybridOptions = {
  /** The weight of the dense half. Defaults to 0.7. */
  denseWeight?: number;
  /** The weight of the keyword half. Defaults to 0.3. */
  keywordWeight?: number;
};

/** The metrics of one ranking. */
export type RankingMetrics = {
  /** `recallAtK` of the ranking. */
  recallAtK: number;
  /** `meanReciprocalRank` of the ranking. */
  meanReciprocalRank: number;
};

/** The report `measureHybrid` returns. */
export type HybridReport = {
  /** The metrics of the dense ranking. */
  dense: RankingMetrics;
  /** The metrics of the hybrid ranking. */
  hybrid: RankingMetrics;
  /** The change: hybrid minus dense, for each metric. */
  change: RankingMetrics;
};

/** The default weight of the dense half. */
export const DEFAULT_DENSE_WEIGHT = 0.7;

/** The default weight of the keyword half. */
export const DEFAULT_KEYWORD_WEIGHT = 0.3;

/**
 * How many of the query's words the text also has.
 *
 * The count is over the query's words, so a word the query uses twice still
 * counts once, and a document that repeats a word is not rewarded for it.
 * The tokens come from the shared layer's `tokenize`, which lowercases and
 * keeps runs of letters and digits, so punctuation and case never change the
 * answer.
 */
export function keywordScore(query: string, text: string): number {
  if (typeof query !== "string") {
    throw new TypeError("the query must be a string");
  }
  if (typeof text !== "string") {
    throw new TypeError("the text must be a string");
  }
  const words = new Set(tokenize(query));
  if (words.size === 0) return 0;
  const documentWords = new Set(tokenize(text));
  let found = 0;
  for (const word of words) {
    if (documentWords.has(word)) found += 1;
  }
  return found;
}

/**
 * Build the hybrid index from a list of documents.
 *
 * Two documents with the same id would make the text lookup ambiguous, and a
 * document with no text would be invisible to the keyword half, so both are
 * refused.
 */
export function buildHybridIndex(documents: HybridDocument[]): HybridIndex {
  if (!Array.isArray(documents)) {
    throw new TypeError("buildHybridIndex takes an array of documents");
  }
  const ids: string[] = [];
  const vectors: number[][] = [];
  const texts: Record<string, string> = {};
  for (const document of documents) {
    if (document === null || typeof document !== "object") {
      throw new TypeError("every document must be an object");
    }
    if (typeof document.id !== "string") {
      throw new TypeError("every document needs a string id");
    }
    if (Object.hasOwn(texts, document.id)) {
      throw new RangeError(`two documents share the id ${document.id}`);
    }
    if (typeof document.text !== "string" || document.text.length === 0) {
      throw new RangeError(`${document.id} has no text for the keyword half`);
    }
    if (!Array.isArray(document.vector)) {
      throw new TypeError(`${document.id} needs a vector`);
    }
    ids.push(document.id);
    vectors.push([...document.vector]);
    texts[document.id] = document.text;
  }
  return { ids, vectors, texts };
}

/**
 * Search the hybrid index and return the `k` best documents.
 *
 * Every document in the index is scored on both halves, and the combined
 * score decides the order. A tie keeps the index's own order, so the same
 * inputs always give the same answer.
 */
export function hybridSearch(
  index: HybridIndex,
  queryText: string,
  queryVector: number[],
  k: number,
  options: HybridOptions = {},
): HybridHit[] {
  if (index === null || typeof index !== "object") {
    throw new TypeError("hybridSearch takes a hybrid index");
  }
  if (typeof queryText !== "string") {
    throw new TypeError("the query text must be a string");
  }
  if (!Array.isArray(queryVector)) {
    throw new TypeError("the query vector must be an array of numbers");
  }
  if (typeof k !== "number" || !Number.isFinite(k) || k < 1) {
    throw new RangeError("k must be a number of at least 1");
  }
  const denseWeight = options.denseWeight ?? DEFAULT_DENSE_WEIGHT;
  const keywordWeight = options.keywordWeight ?? DEFAULT_KEYWORD_WEIGHT;
  if (
    typeof denseWeight !== "number" ||
    !Number.isFinite(denseWeight) ||
    typeof keywordWeight !== "number" ||
    !Number.isFinite(keywordWeight)
  ) {
    throw new TypeError("the weights must be numbers");
  }

  const hits: HybridHit[] = [];
  for (let i = 0; i < index.ids.length; i += 1) {
    const id = index.ids[i] as string;
    const vector = index.vectors[i];
    if (vector === undefined) continue;
    const denseScore = cosineSimilarity(queryVector, vector);
    const keyword = keywordScore(queryText, index.texts[id] ?? "");
    hits.push({
      id,
      score: denseWeight * denseScore + keywordWeight * keyword,
      denseScore,
      keywordScore: keyword,
    });
  }
  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return index.ids.indexOf(a.id) - index.ids.indexOf(b.id);
  });
  return hits.slice(0, k);
}

/**
 * Measure the dense ranking and the hybrid ranking, and report the change.
 *
 * The two rankings are the same queries, ranked two ways, so the change is
 * the difference between the two measurements and nothing else.
 */
export function measureHybrid(
  dense: readonly RankedQuery[],
  hybrid: readonly RankedQuery[],
  k: number,
): HybridReport {
  if (!Array.isArray(dense) || !Array.isArray(hybrid)) {
    throw new TypeError("measureHybrid takes two arrays of ranked queries");
  }
  const denseMetrics: RankingMetrics = {
    recallAtK: recallAtK(dense, k),
    meanReciprocalRank: meanReciprocalRank(dense),
  };
  const hybridMetrics: RankingMetrics = {
    recallAtK: recallAtK(hybrid, k),
    meanReciprocalRank: meanReciprocalRank(hybrid),
  };
  return {
    dense: denseMetrics,
    hybrid: hybridMetrics,
    change: {
      recallAtK: hybridMetrics.recallAtK - denseMetrics.recallAtK,
      meanReciprocalRank:
        hybridMetrics.meanReciprocalRank - denseMetrics.meanReciprocalRank,
    },
  };
}
