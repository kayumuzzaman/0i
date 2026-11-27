/**
 * Exercise 12.1, the reference solution: change the query, then change how a
 * vector is stored.
 *
 * `storageCost` uses 1 byte per dimension when `quantised` is true, and 4
 * (32-bit floats) otherwise.
 */

import {
  buildCorpusIndex,
  embed,
  retrieve,
  type ScoredId,
} from "../../../shared/retrieval/index.ts";

/** Bytes per dimension for an ordinary 32-bit float vector. */
export const FLOAT32_BYTES = 4;

/** Bytes per dimension for an int8-quantised vector. */
export const INT8_BYTES = 1;

/** The top `k` Kestrel documents for `query`, best first. */
export function rankForQuery(query: string, k = 5): ScoredId[] {
  const vector = embed(query);
  const index = buildCorpusIndex();
  return retrieve(vector, index, { k });
}

/**
 * The bytes a corpus of `documentCount` vectors of `dimensions` floats takes.
 *
 * YOUR CHANGE: when `quantised` is true, use {@link INT8_BYTES} per dimension
 * instead of {@link FLOAT32_BYTES}.
 *
 * Throws a `RangeError` for a negative `documentCount` or `dimensions`.
 */
export function storageCost(
  documentCount: number,
  dimensions: number,
  quantised = false,
): number {
  if (documentCount < 0 || dimensions < 0) {
    throw new RangeError("documentCount and dimensions must not be negative");
  }
  const bytesPerDimension = quantised ? INT8_BYTES : FLOAT32_BYTES;
  return documentCount * dimensions * bytesPerDimension;
}
