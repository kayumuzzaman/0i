import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 40.2: JSON-RPC MCP Dispatcher", () => {
  it("handles valid tools/list and tools/call JSON-RPC envelopes", () => {
    const dispatcher = new exMod.McpDispatcher();
    dispatcher.register({
      name: "fetch_schema",
      description: "Get database table schema",
      handler: (args) => `Schema for ${args.table}: 5 columns`,
    });

    // 1. tools/list
    const listRes = dispatcher.dispatch({
      jsonrpc: "2.0",
      id: 101,
      method: "tools/list",
    });
    expect(listRes.error).toBeUndefined();
    expect(
      (listRes.result as { tools: Array<{ name: string }> }).tools[0].name,
    ).toBe("fetch_schema");

    // 2. tools/call
    const callRes = dispatcher.dispatch({
      jsonrpc: "2.0",
      id: 102,
      method: "tools/call",
      params: { name: "fetch_schema", arguments: { table: "users" } },
    });
    expect(callRes.error).toBeUndefined();
    expect(
      (callRes.result as { content: Array<{ text: string }> }).content[0].text,
    ).toContain("Schema for users");
  });

  it("returns appropriate error codes for malformed requests or missing tools", () => {
    const dispatcher = new exMod.McpDispatcher();

    // Invalid version
    const invalidVer = dispatcher.dispatch({
      jsonrpc: "1.0",
      id: 1,
      method: "tools/list",
    });
    expect(invalidVer.error?.code).toBe(-32600);

    // Missing tool
    const missing = dispatcher.dispatch({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "non_existent" },
    });
    expect(missing.error?.code).toBe(-32601);
  });
});
