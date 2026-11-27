/**
 * Exercise 39.1 Solution: Idempotency Key & Deduplication Store with TTL
 */
import { createHash } from "node:crypto";

export interface IdempotencyRecord {
  key: string;
  payloadHash: string;
  result: unknown;
  expiresAt: number;
}

export class IdempotencyStore {
  private records = new Map<string, IdempotencyRecord>();

  computeHash(payload: unknown): string {
    return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  }

  processAction<T>(
    key: string,
    payload: unknown,
    action: () => T,
    ttlSeconds = 300,
    nowSeconds = Math.floor(Date.now() / 1000),
  ): { result: T; fromCache: boolean } {
    const payloadHash = this.computeHash(payload);
    const existing = this.records.get(key);

    if (existing) {
      if (nowSeconds < existing.expiresAt) {
        if (existing.payloadHash !== payloadHash) {
          throw new Error("Idempotency key reused with mismatched payload");
        }
        return { result: existing.result as T, fromCache: true };
      }
      this.records.delete(key);
    }

    const result = action();
    this.records.set(key, {
      key,
      payloadHash,
      result,
      expiresAt: nowSeconds + ttlSeconds,
    });

    return { result, fromCache: false };
  }
}
