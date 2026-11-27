/**
 * Lab 12, checkpoint 2: semantic search over the Kestrel documents.
 *
 * No private copy of the arithmetic here (R24): `embed`, `buildCorpusIndex`
 * and `retrieve` all come from `code/ts/shared/retrieval`, the same module
 * Chapter 13, 14, 15 and Project C call into. The Python twin of this file is
 * `code/py/labs/12/solution/search.py`, and the two call the same functions
 * by the same names.
 */

import {
  buildCorpusIndex,
  embed,
  retrieve,
  type ScoredId,
} from "../../../shared/retrieval/index.ts";

/**
 * The top `k` Kestrel documents for `query`, best first.
 *
 * `query` is embedded with the shared layer's `embed` -- a lookup over the
 * shipped corpus, not a model running (see the shared module's own doc
 * comment) -- and then searched with the shared layer's exact top-`k`
 * retrieval.
 *
 * Throws a `TypeError` for a query that is not a non-empty string.
 */
export function search(query: string, k = 5): ScoredId[] {
  if (typeof query !== "string" || query.trim() === "") {
    throw new TypeError("query must be a non-empty string");
  }
  const vector = embed(query);
  const index = buildCorpusIndex();
  return retrieve(vector, index, { k });
}
