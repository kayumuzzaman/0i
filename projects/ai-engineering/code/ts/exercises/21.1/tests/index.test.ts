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
});
