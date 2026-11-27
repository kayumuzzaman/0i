/**
 * Exercise 15.2 (core): migrate the index when the embedding model changes.
 *
 * Chapter 15 says it plainly: changing the embedding model means
 * re-embedding every document, and the safe way to do that is **two indexes
 * side by side** — the old one keeps serving reads while the new one fills
 * up in batches — followed by a **cutover** once the new one is complete.
 *
 * YOUR TASK: implement `migrateIndex`, with a report of how many documents
 * moved, how many batches it took, how long it took, and whether the
 * cutover is safe to do yet.
 *
 * This is the same shape of migration the Chapter 15 lab performs; building
 * it again here, on your own, is the point of the exercise.
 */

/** One entry of an index that can be migrated. */
export type MigrationEntry = {
  /** The document's id. */
  id: string;
  /** The document's vector, under whichever embedding model built this index. */
  vector: number[];
  /** The document's tenant. */
  tenantId: string;
  /** The document's access groups. */
  accessGroups: string[];
};

/** One index, in the shape `migrateIndex` moves between. */
export type MigrationIndex = {
  /** The index's name, such as `"kestrel-v1"`. */
  name: string;
  /** The embedding model's name that produced this index's vectors. */
  embeddingModel: string;
  /** The documents in the index. */
  entries: MigrationEntry[];
};

/** How `migrateIndex` should migrate. */
export type MigrationOptions = {
  /** How many documents to move per backfill batch. The default is 10. */
  batchSize?: number;
  /** The clock, returning a millisecond timestamp. The default is `Date.now`. */
  now?: () => number;
};

/** What a migration did. */
export type MigrationReport = {
  /** The source index's name. */
  source: string;
  /** The target index's name. */
  target: string;
  /** How many documents were in the source. */
  total: number;
  /** How many documents reached the target. */
  moved: number;
  /** How many backfill batches the move took. */
  batches: number;
  /** How long the move took, in milliseconds. */
  durationMs: number;
  /** True once every source document is in the target. */
  cutover: boolean;
};

/**
 * Move every document of one index into another, in backfill batches, and
 * report what happened.
 *
 * - The source is never modified: the target receives **copies**.
 * - Documents move in batches of `options.batchSize` (10 by default).
 * - `report.cutover` is true only when `report.moved === report.total`: a
 *   migration that stopped partway through is not safe to cut over.
 * - The source and the target may use **different embedding models**
 *   (`source.embeddingModel` and `target.embeddingModel` can differ) — that
 *   is the whole reason two indexes exist side by side instead of one being
 *   edited in place. `migrateIndex` does not re-embed anything itself: it
 *   moves the vectors the caller already computed for the target.
 */
export function migrateIndex(
  _source: MigrationIndex,
  _target: MigrationIndex,
  _options: MigrationOptions = {},
): MigrationReport {
  throw new Error("Implement migrateIndex");
}
