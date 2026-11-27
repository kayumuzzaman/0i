/**
 * Exercise 13.3: hybrid search — the starter.
 *
 * Chapter 13's lab searched the corpus with a dense vector search. That is
 * what a vector database does, and it is very good at finding documents that
 * *mean* the same thing. It is not so good at finding the document that
 * contains the exact word the reader typed: a dense vector has no words in
 * it, so a rare term like `idempotency` gets averaged into the same 64
 * numbers as everything else.
 *
 * **Hybrid search** is the fix. You run two searches — one dense, one by
 * keyword — and combine their scores. The dense half finds the paraphrase;
 * the keyword half finds the exact term. The combined ranking gets the
 * best of both.
 *
 * YOUR CHANGE: implement `keywordScore`, `buildHybridIndex`, `hybridSearch`
 * and `measureHybrid`.
 *
 * ## The mental model
 *
 * - The **dense score** is the cosine similarity from the shared retrieval
 *   layer: between the query's vector and the document's vector.
 * - The **keyword score** is a count: how many of the query's words the
 *   document also has. It is 0 for a document with none of them.
 * - The **combined score** is the weighted sum of the two:
 *
 *   > `score = denseWeight * denseScore + keywordWeight * keywordScore`
 *
 *   The default weights are `0.7` for the dense half and `0.3` for the
 *   keyword half. The weights are what you tune: the more the query looks
 *   like a keyword query, the more weight the keyword half gets.
 *
 * ## The contract
 *
 * `keywordScore(query, text)` returns the number of the query's words the
 * text also has. It is case-insensitive, it ignores punctuation, and it is 0
 * when the query has no words or the text is empty.
 *
 * `buildHybridIndex(documents)` takes a list of `{ id, text, vector }` and
 * returns the hybrid index:
 *
 * - `ids`: the document ids, in the order they were given.
 * - `vectors`: the vectors, in the same order.
 * - `texts`: each document's text, keyed by id.
 *
 * It refuses two documents with the same id, and a document with no text:
 * both are `RangeError`s.
 *
 * `hybridSearch(index, queryText, queryVector, k, options?)` searches:
 *
 * - `hits`: the `k` best documents, best first. Each hit has:
 *   - `id`: the document's id;
 *   - `score`: the combined score;
 *   - `denseScore`: the cosine similarity;
 *   - `keywordScore`: the keyword count.
 * - The `options` are `denseWeight` and `keywordWeight`; both default to
 *   `0.7` and `0.3`.
 *
 * `measureHybrid(dense, hybrid, k)` measures both rankings and reports the
 * change. Each of `dense` and `hybrid` is a list of `{ ranked, relevant }`
 * — the shape the shared metrics module takes. The report has:
 *
 * - `dense`: `{ recallAtK, meanReciprocalRank }` for the dense ranking;
 * - `hybrid`: `{ recallAtK, meanReciprocalRank }` for the hybrid ranking;
 * - `change`: the difference, hybrid minus dense, for each of the two.
 *
 * ## The rules
 *
 * 1. The keyword score counts a query word once, however many times it
 *    appears in the document.
 * 2. The combined score is exactly `denseWeight * dense + keywordWeight *
 *    keyword`, with the weights as given.
 * 3. The weights default to `0.7` and `0.3`.
 * 4. The ranking is by the combined score, and a tie keeps the index's own
 *    order.
 * 5. A `k` below 1 is refused: TypeScript rejects with a `RangeError`,
 *    Python raises `ValueError`.
 * 6. The same inputs always give the same answer.
 *
 * ## Use the shared layer
 *
 * The similarity comes from the shared retrieval layer
 * (`shared/retrieval`): use `cosineSimilarity` for the dense half, and
 * `tokenize` for the keyword half. The metrics come from the shared metrics
 * module (`shared/metrics`): use `recallAtK` and `meanReciprocalRank`.
 *
 * Do not write your own cosine similarity, your own tokeniser or your own
 * recall: Chapter 12 embeds, Chapter 13 searches, and Chapter 14 measures,
 * and they must all give the same number for the same query or a reader
 * moving between them would meet two different answers.
 *
 * The TypeScript twin lives in `code/ts/exercises/13.3/starter/index.ts` and
 * the two agree name for name and value for value.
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
 */
export function keywordScore(_query: string, _text: string): number {
  throw new Error("not implemented yet");
}

/**
 * Build the hybrid index from a list of documents.
 */
export function buildHybridIndex(_documents: HybridDocument[]): HybridIndex {
  throw new Error("not implemented yet");
}

/**
 * Search the hybrid index and return the `k` best documents.
 */
export function hybridSearch(
  _index: HybridIndex,
  _queryText: string,
  _queryVector: number[],
  _k: number,
  _options: HybridOptions = {},
): HybridHit[] {
  throw new Error("not implemented yet");
}

/**
 * Measure the dense ranking and the hybrid ranking, and report the change.
 */
export function measureHybrid(
  _dense: readonly RankedQuery[],
  _hybrid: readonly RankedQuery[],
  _k: number,
): HybridReport {
  throw new Error("not implemented yet");
}
