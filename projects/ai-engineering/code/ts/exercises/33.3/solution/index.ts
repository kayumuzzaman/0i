/**
 * Exercise 33.3 Solution: Data Lineage & Deletion Audit Coordinator
 */

export interface DeletionSummary {
  purgedBySink: Record<string, number>;
  tombstoneId: string;
}

export class DeletionCoordinator {
  private sinks = new Set<string>();
  private inventory = new Map<string, Map<string, Set<string>>>(); // userId -> sink -> itemIds

  registerSink(sink: string): void {
    this.sinks.add(sink);
  }

  recordUserObject(userId: string, sink: string, itemId: string): void {
    let userMap = this.inventory.get(userId);
    if (!userMap) {
      userMap = new Map();
      this.inventory.set(userId, userMap);
    }
    if (!userMap.has(sink)) {
      userMap.set(sink, new Set());
    }
    userMap.get(sink)?.add(itemId);
  }

  deleteUser(userId: string): DeletionSummary {
    const userMap = this.inventory.get(userId);
    const purgedBySink: Record<string, number> = {};

    for (const sink of Array.from(this.sinks)) {
      purgedBySink[sink] = userMap?.get(sink)?.size ?? 0;
    }

    this.inventory.delete(userId);
    return {
      purgedBySink,
      tombstoneId: `tombstone_${userId}_${Date.now()}`,
    };
  }
}
