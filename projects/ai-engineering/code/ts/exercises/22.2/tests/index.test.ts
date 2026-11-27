import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Exercise from "../solution/index.ts";

const ex = await load<typeof Exercise>("index");

describe("Exercise 22.2: Resource-Bounded Execution Guard", () => {
  it("returns untruncated output within normal bounds", async () => {
    const guard = new ex.BoundedExecutionGuard(50, 200);
    const res = await guard.run({ argv: ["echo", "normal short output"] });
    expect(res.output.trim()).toBe("normal short output");
    expect(res.truncated).toBe(false);
    expect(res.timedOut).toBe(false);
  });

  it("kills output that exceeds the maximum byte limit", async () => {
    const guard = new ex.BoundedExecutionGuard(10, 200);
    const res = await guard.run({
      argv: ["python3", "-c", "print('0123456789extra_characters')"],
    });
    expect(res.output).toBe("0123456789");
    expect(res.truncated).toBe(true);
    expect(res.timedOut).toBe(false);
  });

  it("kills execution that exceeds the timeout deadline", async () => {
    const guard = new ex.BoundedExecutionGuard(100, 50);
    const res = await guard.run({
      argv: ["python3", "-c", "import time; time.sleep(1)"],
    });
    expect(res.timedOut).toBe(true);
    expect(res.output).toBe("");
  });
});
