/**
 * Exercise 13.1: change the filter and watch the results narrow — the
 * solution.
 *
 * The filter runs **before** the ranking is built. A document the reader may
 * not read is never scored, never ranked and never returned: it is not
 * retrieved and then hidden, it is never retrieved. That is the whole point
 * of the exercise, and the reason the report counts the documents before and
 * after.
 *
 * The similarity comes from the shared retrieval layer, so this exercise
 * cannot drift from Chapter 12's numbers.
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
 * The filter is applied to every entry in the index, in index order, so the
 * dropped list is in index order too. The kept entries are scored and sorted
 * by descending score, with the index's own order breaking a tie.
 */
export function filterSearch(
  index: VectorIndex,
  query: number[],
  k: number,
  groups: string[],
  options: FilterOptions = {},
): FilterReport {
  if (index === null || typeof index !== "object") {
    throw new TypeError("filterSearch takes a vector index");
  }
  if (!Array.isArray(query)) {
    throw new TypeError("the query must be an array of numbers");
  }
  if (typeof k !== "number" || !Number.isFinite(k) || k < 1) {
    throw new RangeError("k must be a number of at least 1");
  }
  if (!Array.isArray(groups)) {
    throw new TypeError("groups must be an array of strings");
  }

  const granted = new Set(groups);
  const kept: ScoredId[] = [];
  const dropped: DroppedId[] = [];

  for (let i = 0; i < index.ids.length; i += 1) {
    const id = index.ids[i];
    const vector = index.vectors[i];
    if (id === undefined || vector === undefined) continue;
    const tenant = index.tenants?.[i];
    const groupsOfDocument = index.accessGroups?.[i];

    // The tenant is checked first, so a document in another tenant always
    // reports that reason, whatever its groups say.
    if (options.tenantId !== undefined && tenant !== options.tenantId) {
      dropped.push({ id, reason: "another tenant" });
      continue;
    }
    // Unknown permissions are not permissions: a document with no recorded
    // access groups is denied to everyone.
    if (groupsOfDocument === undefined || groupsOfDocument.length === 0) {
      dropped.push({ id, reason: "no recorded access groups" });
      continue;
    }
    if (!groupsOfDocument.some((group) => granted.has(group))) {
      dropped.push({ id, reason: "no shared access group" });
      continue;
    }

    kept.push({
      id,
      score: cosineSimilarity(query, vector),
      ...(tenant === undefined ? {} : { tenantId: tenant }),
      accessGroups: [...groupsOfDocument],
    });
  }

  // The kept documents come back best first; a tie keeps the index's order.
  kept.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return index.ids.indexOf(a.id) - index.ids.indexOf(b.id);
  });

  return {
    kept: kept.slice(0, k),
    dropped,
    countBefore: index.ids.length,
    countAfter: kept.length,
  };
}
