/**
 * Exercise 21.1: Idempotent Action Runner (Warm-up).
 *
 * Ensure side-effecting operations (dispatches, payments, notifications)
 * are executed at-most-once for a given idempotency key.
 */

export interface ActionRecord<T = unknown> {
  key: string;
  result: T;
  reused: boolean;
}

export class IdempotentRunner {
  /**
   * Execute an action idempotently.
   * If the key already exists in the ledger, return the cached result with reused=true.
   * Otherwise, execute the function, save the result, and return with reused=false.
   * A key reused with a different payload is an error; a failed action is not recorded.
   */
  async run<T>(
    key: string,
    actionFn: () => Promise<T> | T,
    _payload?: unknown,
  ): Promise<ActionRecord<T>> {
    // TODO: Implement idempotency check and storage
    const result = await actionFn();
    return { key, result, reused: false };
  }
}
