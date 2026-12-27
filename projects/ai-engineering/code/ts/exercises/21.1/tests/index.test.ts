import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Exercise from "../solution/index.ts";

const ex = await load<typeof Exercise>("index");

describe("Exercise 21.1: Idempotency Key Runner", () => {
  it("executes an action once on first call and caches the result", async () => {
    const runner = new ex.IdempotentRunner();
    let counter = 0;

    const op = () => {
      counter += 1;
      return `ticket-created-${counter}`;
    };

    const first = await runner.run("key_001", op);
    expect(first.result).toBe("ticket-created-1");
    expect(first.reused).toBe(false);
    expect(counter).toBe(1);

    const second = await runner.run("key_001", op);
    expect(second.result).toBe("ticket-created-1");
    expect(second.reused).toBe(true);
    expect(counter).toBe(1); // Not called again!

    const third = await runner.run("key_002", op);
    expect(third.result).toBe("ticket-created-2");
    expect(third.reused).toBe(false);
    expect(counter).toBe(2);
  });

  it("rejects a key reused with a different payload", async () => {
    const runner = new ex.IdempotentRunner();
    await runner.run("refund-77", () => "refunded 40", {
      invoice: "INV-77",
      amount: 40,
    });
    const again = await runner.run("refund-77", () => "refunded 40", {
      amount: 40,
      invoice: "INV-77",
    });
    expect(again.reused).toBe(true);
    await expect(
      runner.run("refund-77", () => "refunded 400", {
        invoice: "INV-77",
        amount: 400,
      }),
    ).rejects.toThrow("different payload");
  });

  it("does not record a key whose action failed, so a retry runs it", async () => {
    const runner = new ex.IdempotentRunner();
    let calls = 0;
    const flaky = () => {
      calls += 1;
      if (calls === 1) throw new Error("timeout");
      return "posted";
    };
    await expect(runner.run("post-1", flaky)).rejects.toThrow("timeout");
    const second = await runner.run("post-1", flaky);
    expect(second).toEqual({ key: "post-1", result: "posted", reused: false });
    expect(calls).toBe(2);
  });
});
