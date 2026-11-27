/**
 * Exercise 13.1: change the filter and watch the results narrow.
 *
 * The lab already searches the shipped corpus with the shared retrieval
 * layer. This exercise puts the **filter** in your hands: you choose the
 * groups the reader is in, and the report tells you two things at once —
 * how many documents survived, and which documents did not, and why.
 *
 * YOUR CHANGE: implement `filterSearch`.
 *
 * ## The contract
 *
 * `filterSearch(index, query, k, groups, options?)` returns a report with
 * four fields:
 *
 * - `kept`: the documents the reader may read, best first, each with its
 *   `id` and its `score`.
 * - `dropped`: the documents the reader may **not** read, each with its
 *   `id` and a `reason` that says why it went.
 * - `countBefore`: how many documents the index holds.
 * - `countAfter`: how many survived.
 *
 * The `reason` is one of exactly three strings:
 *
 * - `"no shared access group"` — the reader shares no access group with the
 *   document.
 * - `"another tenant"` — the document belongs to a different tenant and the
 *   `options.tenantId` was given.
 * - `"no recorded access groups"` — the document carries no access groups at
 *   all, so nothing can be checked against it.
 *
 * ## The rules
 *
 * 1. The reader is in the groups given. A document is kept when it shares
 *    **at least one** group with the reader.
 * 2. A document with **no** access groups is never kept: unknown permissions
 *    are not permissions.
 * 3. When `options.tenantId` is given, a document in another tenant is
 *    dropped with the reason `"another tenant"`, and the tenant is checked
 *    **before** the groups, so a document in another tenant always reports
 *    that reason.
 * 4. The kept documents come back **best first**, by descending score, and
 *    two documents with the same score come back in the order they were put
 *    in the index.
 * 5. The dropped documents come back in the order they were put in the
 *    index, not by score.
 * 6. At most `k` documents are kept. The dropped list holds every document
 *    that did not survive, however many there are.
 * 7. A reader with no groups is denied everything: `kept` is empty and
 *    `countAfter` is 0.
 * 8. A `k` below 1 is refused: TypeScript rejects with a `RangeError`,
 *    Python raises `ValueError`.
 *
 * ## Use the shared layer
 *
 * The similarity and the index come from the shared retrieval layer
 * (`shared/retrieval`): `cosineSimilarity`, `buildIndex` and `searchIndex`.
 * Do not write your own cosine similarity — Chapter 12 embeds, Chapter 13
 * searches, and both must give the same number for the same pair or a reader
 * moving between them would meet two different answers.
 *
 * The Python twin lives in `code/py/exercises/13.1/starter/index.py` and the
 * two agree name for name and value for value.
 */

import {
  cosineSimilarity,
  type ScoredId,
  type VectorIndex,
} from "../../../shared/retrieval/index.ts";

export type { ScoredId, VectorIndex };
export { cosineSimilarity };

/** One document the reader may not read, and why it went. */
export type DroppedId = {
  /** The id of the document that was dropped. */
  id: string;
  /** Why it was dropped: one of the three reasons named in the contract. */
  reason: string;
};

/** The report `filterSearch` returns. */
export type FilterReport = {
  /** The documents the reader may read, best first. */
  kept: ScoredId[];
  /** The documents the reader may not read, in index order. */
  dropped: DroppedId[];
  /** How many documents the index holds. */
  countBefore: number;
  /** How many survived the filter. */
  countAfter: number;
};

/** The options `filterSearch` accepts. */
export type FilterOptions = {
  /** The reader's tenant. When it is given, another tenant is dropped. */
  tenantId?: string;
};

/**
 * Search an index with a filter, and report what the filter did.
 *
 * See the module's docstring for the contract.
 */
export function filterSearch(
  _index: VectorIndex,
  _query: number[],
  _k: number,
  _groups: string[],
  _options: FilterOptions = {},
): FilterReport {
  throw new Error("not implemented yet");
}
