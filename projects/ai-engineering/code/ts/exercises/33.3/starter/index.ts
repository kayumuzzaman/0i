/**
 * Exercise 33.3 Starter: Data Lineage & Deletion Audit Coordinator
 */

export interface DeletionSummary {
  purgedBySink: Record<string, number>;
  tombstoneId: string;
}

export class DeletionCoordinator {
  registerSink(_sink: string): void {
    // TODO: Register sink
  }

  recordUserObject(_userId: string, _sink: string, _itemId: string): void {
    // TODO: Track user object lineage in sink
  }

  deleteUser(_userId: string): DeletionSummary {
    // TODO: Purge across all sinks and generate tombstone
    return { purgedBySink: {}, tombstoneId: "" };
  }
}
