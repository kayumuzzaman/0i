/**
 * Exercise 42.3 Solution: Multi-Store Tombstone Auditor
 */

export interface TombstoneTarget {
  store: "POSTGRES" | "VECTOR_INDEX" | "REDIS_CACHE";
  tombstoneId: string;
  purgedAt: number;
}

export interface DeletionReceipt {
  userId: string;
  targets: TombstoneTarget[];
  verified: boolean;
  completedAt: number;
}

export function auditTombstones(receipt: DeletionReceipt): boolean {
  if (!receipt.verified) return false;
  if (!receipt.userId || receipt.completedAt <= 0) return false;

  const requiredStores = new Set(["POSTGRES", "VECTOR_INDEX", "REDIS_CACHE"]);
  const seenStores = new Set<string>();

  for (const target of receipt.targets) {
    if (!target.tombstoneId || target.tombstoneId.trim().length === 0)
      return false;
    if (target.purgedAt <= 0 || target.purgedAt > receipt.completedAt)
      return false;
    seenStores.add(target.store);
  }

  for (const req of requiredStores) {
    if (!seenStores.has(req)) return false;
  }

  return true;
}
