import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 39.1: Idempotency Key & Deduplication Store", () => {
  it("executes side effect once and returns cached result on retry with identical key and payload", () => {
    const store = new exMod.IdempotencyStore();
    let executions = 0;
    const action = () => {
      executions++;
      return { orderId: `ord_${executions}`, status: "CONFIRMED" };
    };

    const now = 10000;
    const res1 = store.processAction(
      "order-key-1",
      { item: "laptop", qty: 1 },
      action,
      300,
      now,
    );
    expect(res1.fromCache).toBe(false);
    expect(res1.result.orderId).toBe("ord_1");
    expect(executions).toBe(1);

    const res2 = store.processAction(
      "order-key-1",
      { item: "laptop", qty: 1 },
      action,
      300,
      now + 10,
    );
    expect(res2.fromCache).toBe(true);
    expect(res2.result.orderId).toBe("ord_1");
    expect(executions).toBe(1); // Not executed again
  });

  it("rejects duplicate key with mismatched payload and evicts expired records", () => {
    const store = new exMod.IdempotencyStore();
    let executions = 0;
    const action = () => {
      executions++;
      return { count: executions };
    };

    const now = 10000;
    store.processAction("key-abc", { amount: 100 }, action, 60, now);

    // Mismatched payload
    expect(() => {
      store.processAction("key-abc", { amount: 999 }, action, 60, now + 10);
    }).toThrow(/mismatched payload/);

    // After expiration (now + 70s > 60s ttl), key should be re-executed
    const res3 = store.processAction(
      "key-abc",
      { amount: 100 },
      action,
      60,
      now + 70,
    );
    expect(res3.fromCache).toBe(false);
    expect(executions).toBe(2);
  });
});
