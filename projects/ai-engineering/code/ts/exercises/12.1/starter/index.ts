/**
 * Exercise 12.1: change the query, then change how a vector is stored.
 *
 * `rankForQuery` already works: it embeds a query with the shared retrieval
 * layer and ranks the shipped Kestrel documents against it. Run it with a
 * few different questions (see the chapter's lab) and watch which document
 * comes first change.
 *
 * YOUR CHANGE: `storageCost` computes the bytes a corpus of vectors would
 * take at 4 bytes per dimension (32-bit floats), which is what every example
 * elsewhere in this chapter uses. Real vector stores often *quantise* a
 * vector to 1 byte per dimension (int8) to save space. Add a `quantised`
 * option: when it is true, use 1 byte per dimension instead of 4.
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
  // TODO: use INT8_BYTES per dimension when quantised is true.
  void quantised;
  const bytesPerDimension = FLOAT32_BYTES;
  return documentCount * dimensions * bytesPerDimension;
}
