/**
 * Exercise 33.3 Solution: a deletion coordinator that deletes, verifies and keeps no name.
 *
 * Each sink is a real store (a Map of item id to record). The coordinator refuses to track
 * a copy in a sink it does not know, deletes a user's records from every registered sink,
 * re-reads each sink to verify, and returns a receipt that names the user only by a keyed hash.
 */
import { createHmac } from "node:crypto";

export interface StoredRecord {
  userId: string;
  data: string;
}
export type Sink = Map<string, StoredRecord>;

export interface DeletionReceipt {
  subjectRef: string;
  purgedBySink: Record<string, number>;
  failedSinks: string[];
  verified: boolean;
}

/** First 16 hex characters of HMAC-SHA256(key, userId). */
export function subjectRef(key: string, userId: string): string {
  return createHmac("sha256", key).update(userId).digest("hex").slice(0, 16);
}

export class DeletionCoordinator {
  private readonly key: string;
  private readonly sinks = new Map<string, Sink>();

  constructor(key: string) {
    this.key = key;
  }

  registerSink(name: string, sink: Sink): void {
    this.sinks.set(name, sink);
  }

  recordUserObject(
    sinkName: string,
    itemId: string,
    record: StoredRecord,
  ): void {
    const sink = this.sinks.get(sinkName);
    if (!sink) throw new Error(`unknown sink: ${sinkName}`);
    sink.set(itemId, record);
  }

  deleteUser(userId: string): DeletionReceipt {
    const purgedBySink: Record<string, number> = {};
    const failedSinks: string[] = [];
    for (const [name, sink] of [...this.sinks].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      const ids = [...sink]
        .filter(([, r]) => r.userId === userId)
        .map(([id]) => id);
      for (const id of ids) sink.delete(id);
      purgedBySink[name] = ids.length;
      if ([...sink.values()].some((r) => r.userId === userId))
        failedSinks.push(name);
    }
    return {
      subjectRef: subjectRef(this.key, userId),
      purgedBySink,
      failedSinks,
      verified: failedSinks.length === 0,
    };
  }
}
