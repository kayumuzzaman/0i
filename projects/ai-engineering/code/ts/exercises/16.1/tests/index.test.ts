import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { type ToolCall, ToolRegistry } from "../../../shared/agents/index.ts";
import type * as Exercise from "../solution/index.ts";

const ex = await load<typeof Exercise>("index");

describe("Exercise 16.1: Parallel tool execution handling", () => {
  it("preserves input order across concurrent tool executions", async () => {
    const registry = new ToolRegistry()
      .register({
        name: "tool_slow",
        description: "Takes 30ms to return",
        parameters: { type: "object", properties: { val: { type: "string" } } },
        execute: async (args: { val?: string }) => {
          await new Promise((r) => setTimeout(r, 30));
          return `slow:${args.val}`;
        },
      })
      .register({
        name: "tool_fast",
        description: "Returns immediately",
        parameters: { type: "object", properties: { val: { type: "string" } } },
        execute: (args: { val?: string }) => `fast:${args.val}`,
      });

    const calls: ToolCall[] = [
      { id: "c1", name: "tool_slow", arguments: { val: "first" } },
      { id: "c2", name: "tool_fast", arguments: { val: "second" } },
      { id: "c3", name: "tool_slow", arguments: { val: "third" } },
    ];

    const results = await ex.executeParallelWithIsolation(registry, calls);

    expect(results.length).toBe(3);
    expect(results[0]?.callId).toBe("c1");
    expect(results[0]?.result).toBe("slow:first");
    expect(results[1]?.callId).toBe("c2");
    expect(results[1]?.result).toBe("fast:second");
    expect(results[2]?.callId).toBe("c3");
    expect(results[2]?.result).toBe("slow:third");
  });

  it("isolates errors so failing tool does not abort siblings", async () => {
    const registry = new ToolRegistry()
      .register({
        name: "tool_ok",
        description: "Succeeds",
        parameters: { type: "object", properties: { x: { type: "number" } } },
        execute: (args: { x?: number }) => (args.x ?? 0) * 2,
      })
      .register({
        name: "tool_crash",
        description: "Throws unexpected error",
        parameters: { type: "object", properties: {} },
        execute: () => {
          throw new Error("Disk read failure");
        },
      });

    const calls: ToolCall[] = [
      { id: "call-1", name: "tool_ok", arguments: { x: 5 } },
      { id: "call-2", name: "tool_crash", arguments: {} },
      { id: "call-3", name: "tool_ok", arguments: { x: 10 } },
    ];

    const results = await ex.executeParallelWithIsolation(registry, calls);

    expect(results.length).toBe(3);
    expect(results[0]?.isError).toBe(false);
    expect(results[0]?.result).toBe(10);

    expect(results[1]?.isError).toBe(true);
    expect(results[1]?.error).toContain("Disk read failure");

    expect(results[2]?.isError).toBe(false);
    expect(results[2]?.result).toBe(20);
  });

  it("formats tool results into agent messages", () => {
    const results = [
      { callId: "c1", name: "tool_ok", result: { data: 123 }, isError: false },
      { callId: "c2", name: "tool_fail", error: "Bad input", isError: true },
    ];

    const messages = ex.formatToolResultsAsMessages(results);
    expect(messages.length).toBe(2);
    expect(messages[0]?.role).toBe("tool");
    expect(messages[0]?.content).toBe(JSON.stringify({ data: 123 }));
    expect(messages[0]?.toolResult).toBe(results[0]);

    expect(messages[1]?.role).toBe("tool");
    expect(messages[1]?.content).toBe(JSON.stringify({ error: "Bad input" }));
    expect(messages[1]?.toolResult).toBe(results[1]);
  });

  it("runs parallel turn end-to-end", async () => {
    const registry = new ToolRegistry().register({
      name: "echo",
      description: "Echoes input",
      parameters: { type: "object", properties: { msg: { type: "string" } } },
      execute: (args: { msg?: string }) => `echo:${args.msg}`,
    });

    const calls: ToolCall[] = [
      { id: "call-a", name: "echo", arguments: { msg: "hello" } },
      { id: "call-b", name: "echo", arguments: { msg: "world" } },
    ];

    const { results, messages } = await ex.runParallelTurn(registry, calls);
    expect(results.length).toBe(2);
    expect(messages.length).toBe(2);
    expect(results[0]?.result).toBe("echo:hello");
    expect(results[1]?.result).toBe("echo:world");
  });

  it("runs the calls at the same time", async () => {
    // Each call waits until all three have started, so calls run one by one never get through.
    let started = 0;
    let open: () => void = () => {};
    const all = new Promise<void>((resolve) => {
      open = resolve;
    });
    const registry = new ToolRegistry().register({
      name: "meet",
      description: "Waits for the others",
      parameters: { type: "object" },
      execute: async () => {
        started += 1;
        if (started === 3) open();
        const late = new Promise((_, reject) =>
          setTimeout(() => reject(new Error("alone")), 1000),
        );
        await Promise.race([all, late]);
        return "met";
      },
    });
    const calls: ToolCall[] = ["c1", "c2", "c3"].map((id) => ({
      id,
      name: "meet",
      arguments: {},
    }));
    const results = await ex.executeParallelWithIsolation(registry, calls);
    expect(results.map((r) => r.result)).toEqual(["met", "met", "met"]);
  });
});
