/**
 * Exercise 21.1 Solution: Idempotent Action Runner (Warm-up).
 */

export interface ActionRecord<T = unknown> {
  key: string;
  result: T;
  reused: boolean;
}

export class IdempotentRunner {
  private ledger = new Map<string, unknown>();

  async run<T>(
    key: string,
    actionFn: () => Promise<T> | T,
  ): Promise<ActionRecord<T>> {
    if (this.ledger.has(key)) {
      return {
        key,
        result: this.ledger.get(key) as T,
        reused: true,
      };
    }

    const result = await actionFn();
    this.ledger.set(key, result);
    return {
      key,
      result,
      reused: false,
    };
  }
}
