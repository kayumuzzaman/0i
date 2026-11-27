/**
 * Exercise 38.1 Starter: Zero-Downtime Dual Index Migration
 */

export class DualIndexMigrator {
  public activeModel: "v1" | "v2" = "v1";

  insert(_docId: string, _v1Vec?: number[], _v2Vec?: number[]): void {
    // TODO: store in primaryStore and shadowStore
  }

  migrateBatch(_batch: Array<{ docId: string; v2Vec: number[] }>): void {
    // TODO: update shadowStore with migrated v2 vectors
  }

  progress(): {
    totalDocs: number;
    shadowMigrated: number;
    percentage: number;
  } {
    // TODO: return progress metrics
    return { totalDocs: 0, shadowMigrated: 0, percentage: 0 };
  }

  promoteShadow(): void {
    // TODO: promote shadow store to v2 active only if 100% migrated
  }

  search(_queryVec: number[]): string[] {
    // TODO: search active store
    return [];
  }
}
