/**
 * Exercise 15.2, the reference solution: migrate the index when the
 * embedding model changes.
 */

/** One entry of an index that can be migrated. */
export type MigrationEntry = {
  id: string;
  vector: number[];
  tenantId: string;
  accessGroups: string[];
};

/** One index, in the shape `migrateIndex` moves between. */
export type MigrationIndex = {
  name: string;
  embeddingModel: string;
  entries: MigrationEntry[];
};

/** How `migrateIndex` should migrate. */
export type MigrationOptions = {
  batchSize?: number;
  now?: () => number;
};

/** What a migration did. */
export type MigrationReport = {
  source: string;
  target: string;
  total: number;
  moved: number;
  batches: number;
  durationMs: number;
  cutover: boolean;
};

/**
 * Move every document of one index into another, in backfill batches, and
 * report what happened.
 */
export function migrateIndex(
  source: MigrationIndex,
  target: MigrationIndex,
  options: MigrationOptions = {},
): MigrationReport {
  const batchSize = options.batchSize ?? 10;
  if (
    typeof batchSize !== "number" ||
    !Number.isFinite(batchSize) ||
    batchSize < 1
  ) {
    throw new RangeError("batchSize must be a number of at least 1");
  }
  const now = options.now ?? Date.now;
  const started = now();
  let moved = 0;
  let batches = 0;
  for (let start = 0; start < source.entries.length; start += batchSize) {
    const batch = source.entries.slice(start, start + batchSize);
    for (const entry of batch) {
      target.entries.push({
        id: entry.id,
        vector: [...entry.vector],
        tenantId: entry.tenantId,
        accessGroups: [...entry.accessGroups],
      });
    }
    moved += batch.length;
    batches += 1;
  }
  const durationMs = now() - started;
  return {
    source: source.name,
    target: target.name,
    total: source.entries.length,
    moved,
    batches,
    durationMs,
    cutover: moved === source.entries.length,
  };
}
