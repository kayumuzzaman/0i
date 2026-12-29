/**
 * Exercise 33.3 Starter: a deletion coordinator that deletes, verifies and keeps no name.
 *
 * Each sink is a real store (a Map of item id to record). Refuse to track a copy in a sink
 * you do not know, delete a user's records from every registered sink, re-read each sink to
 * verify, and return a receipt that names the user only by a keyed hash.
 */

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
export function subjectRef(_key: string, _userId: string): string {
  // TODO: use createHmac from node:crypto.
  return "";
}

export class DeletionCoordinator {
  private readonly key: string;

  constructor(key: string) {
    this.key = key;
  }

  registerSink(_name: string, _sink: Sink): void {
    // TODO: remember the sink by name.
  }

  recordUserObject(
    _sinkName: string,
    _itemId: string,
    _record: StoredRecord,
  ): void {
    // TODO: write the record into the sink; throw for a sink that was never registered.
  }

  deleteUser(userId: string): DeletionReceipt {
    // TODO: delete from every sink, re-read each one, and fill in the rest of the receipt.
    return {
      subjectRef: subjectRef(this.key, userId),
      purgedBySink: {},
      failedSinks: [],
      verified: false,
    };
  }
}
