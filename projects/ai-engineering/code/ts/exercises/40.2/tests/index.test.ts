import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

const schemaTool = (
  handler: (args: Record<string, unknown>) => string,
): ExModule.ToolRoute => ({
  name: "fetch_schema",
  description: "Get database table schema",
  inputSchema: {
    type: "object",
    properties: { table: { type: "string" } },
    required: ["table"],
  },
  handler,
});

describe("Exercise 40.2: JSON-RPC MCP Dispatcher", () => {
  it("handles valid tools/list and tools/call JSON-RPC envelopes", () => {
    const dispatcher = new exMod.McpDispatcher();
    const tool = schemaTool((args) => `Schema for ${args.table}: 5 columns`);
    dispatcher.register(tool);

    // 1. tools/list
    const listed = dispatcher.dispatch({
      jsonrpc: "2.0",
      id: 101,
      method: "tools/list",
    });
    expect(listed.status).toBe(200);
    expect(listed.body.id).toBe(101);
    expect(listed.body.error).toBeUndefined();
    const list = listed.body.result as {
      resultType: string;
      tools: Array<Record<string, unknown>>;
      ttlMs: number;
      cacheScope: string;
    };
    expect(list.resultType).toBe("complete");
    expect(list.tools).toEqual([
      {
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      },
    ]);
    expect(list.ttlMs).toBeGreaterThanOrEqual(0);
    expect(["public", "private"]).toContain(list.cacheScope);

    // 2. tools/call
    const called = dispatcher.dispatch({
      jsonrpc: "2.0",
      id: 102,
      method: "tools/call",
      params: { name: "fetch_schema", arguments: { table: "users" } },
    });
    expect(called.status).toBe(200);
    expect(called.body.error).toBeUndefined();
    const result = called.body.result as {
      resultType: string;
      content: Array<{ text: string }>;
      isError?: boolean;
    };
    expect(result.resultType).toBe("complete");
    expect(result.content[0]?.text).toContain("Schema for users");
    expect(result.isError ?? false).toBe(false);
  });

  it("keeps the three protocol errors apart", () => {
    const dispatcher = new exMod.McpDispatcher();

    // Malformed envelope
    const invalidVersion = dispatcher.dispatch({
      jsonrpc: "1.0",
      id: 1,
      method: "tools/list",
    });
    expect(invalidVersion.status).toBe(400);
    expect(invalidVersion.body.error?.code).toBe(-32600);

    // Unknown method
    const unknownMethod = dispatcher.dispatch({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/delete",
    });
    expect(unknownMethod.status).toBe(404);
    expect(unknownMethod.body.error?.code).toBe(-32601);

    // Unknown tool: the method is known, its params are not valid
    const unknownTool = dispatcher.dispatch({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "non_existent" },
    });
    expect(unknownTool.status).toBe(200);
    expect(unknownTool.body.error?.code).toBe(-32602);
  });

  it("reports a tool that throws as a result with isError", () => {
    const dispatcher = new exMod.McpDispatcher();
    dispatcher.register(
      schemaTool(() => {
        throw new Error("database offline");
      }),
    );
    const failed = dispatcher.dispatch({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "fetch_schema", arguments: { table: "users" } },
    });
    expect(failed.status).toBe(200);
    expect(failed.body.error).toBeUndefined();
    const result = failed.body.result as {
      content: Array<{ text: string }>;
      isError?: boolean;
    };
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("database offline");
  });
});
