import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { ToolRegistry } from "../../../shared/agents/index.ts";
import type * as Exercise from "../solution/index.ts";

const ex = await load<typeof Exercise>("index");

describe("Exercise 16.2: Tool execution budget and error isolation", () => {
  it("executes all calls when well within budget", async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: "echo",
      description: "Echo",
      parameters: { type: "object", properties: { v: { type: "string" } } },
      execute: ({ v }: { v: string }) => `echo:${v}`,
    });

    const calls = [
      { id: "c1", name: "echo", arguments: { v: "1" } },
      { id: "c2", name: "echo", arguments: { v: "2" } },
    ];

    const summary = await ex.executeWithBudget(registry, calls, {
      maxCalls: 5,
    });
    expect(summary.completedCount).toBe(2);
    expect(summary.abortedEarly).toBe(false);
    expect(summary.results[0].result).toBe("echo:1");
    expect(summary.results[1].result).toBe("echo:2");
  });

  it("halts execution when maxCalls limit is reached", async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: "inc",
      description: "Increment",
      parameters: { type: "object" },
      execute: () => 1,
    });

    const calls = [
      { id: "c1", name: "inc", arguments: {} },
      { id: "c2", name: "inc", arguments: {} },
      { id: "c3", name: "inc", arguments: {} },
    ];

    const summary = await ex.executeWithBudget(registry, calls, {
      maxCalls: 2,
    });
    expect(summary.completedCount).toBe(2);
    expect(summary.abortedEarly).toBe(true);
    expect(summary.abortReason).toContain("Tool call budget exceeded");
  });

  it("halts execution when maxErrors limit is reached", async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: "faulty",
      description: "Faulty",
      parameters: { type: "object" },
      execute: () => {
        throw new Error("Disk full");
      },
    });

    const calls = [
      { id: "c1", name: "faulty", arguments: {} },
      { id: "c2", name: "faulty", arguments: {} },
      { id: "c3", name: "faulty", arguments: {} },
    ];

    const summary = await ex.executeWithBudget(registry, calls, {
      maxErrors: 1,
    });
    expect(summary.completedCount).toBe(1);
    expect(summary.abortedEarly).toBe(true);
    expect(summary.abortReason).toContain("Error threshold exceeded");
  });
});
