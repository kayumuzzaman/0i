/**
 * Lab 12, checkpoint 2: semantic search over the Kestrel documents.
 *
 * TODO: embed the query and retrieve the top `k` documents from the corpus
 * index. Reach for the shared retrieval layer's `embed`, `buildCorpusIndex`
 * and `retrieve` -- do not write your own similarity arithmetic.
 */

import type { ScoredId } from "../../../shared/retrieval/index.ts";

/**
 * The top `k` Kestrel documents for `query`, best first.
 *
 * Throws a `TypeError` for a query that is not a non-empty string.
 */
export function search(query: string, _k = 5): ScoredId[] {
  if (typeof query !== "string" || query.trim() === "") {
    throw new TypeError("query must be a non-empty string");
  }
  // TODO: replace this with a real search.
  return [];
}
