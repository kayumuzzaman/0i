/**
 * Exercise 21.1 Solution: Idempotent Action Runner (Warm-up).
 *
 * A key is recorded only after its action succeeds, with a fingerprint of the
 * payload it was used for. Reusing a key for a different payload is an error,
 * as the IETF Idempotency-Key draft says a server should answer with 422.
 */

export interface ActionRecord<T = unknown> {
  key: string;
  result: T;
  reused: boolean;
}

/** A stable fingerprint: JSON with object keys sorted at every level. */
export function fingerprint(payload: unknown): string {
  const sort = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sort);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.keys(value as Record<string, unknown>)
          .sort()
          .map((k) => [k, sort((value as Record<string, unknown>)[k])]),
      );
    }
    return value;
  };
  return JSON.stringify(sort(payload ?? null));
}

export class IdempotentRunner {
  private ledger = new Map<string, { print: string; result: unknown }>();

  async run<T>(
    key: string,
    actionFn: () => Promise<T> | T,
    payload?: unknown,
  ): Promise<ActionRecord<T>> {
    const print = fingerprint(payload);
    const seen = this.ledger.get(key);
    if (seen) {
      if (seen.print !== print) {
        throw new Error(
          `idempotency key ${key} was used with a different payload`,
        );
      }
      return { key, result: seen.result as T, reused: true };
    }
    // If the action throws, nothing is recorded, so a retry runs it again.
    const result = await actionFn();
    this.ledger.set(key, { print, result });
    return { key, result, reused: false };
  }
}
