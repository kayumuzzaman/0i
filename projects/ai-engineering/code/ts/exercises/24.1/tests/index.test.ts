import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Exercise from "../solution/index.ts";

const ex = await load<typeof Exercise>("index");

describe("Exercise 24.1: MCP JSON-RPC 2.0 Validator", () => {
  it("approves valid JSON-RPC 2.0 requests", () => {
    const validator = new ex.JsonRpcValidator();
    const err = validator.validate({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
    });
    expect(err).toBeNull();
  });

  it("returns -32600 for missing or invalid jsonrpc version", () => {
    const validator = new ex.JsonRpcValidator();
    const err = validator.validate({
      jsonrpc: "1.0",
      id: 1,
      method: "tools/list",
    });
    expect(err?.code).toBe(-32600);
  });

  it("returns -32601 for unknown methods", () => {
    const validator = new ex.JsonRpcValidator();
    const err = validator.validate({
      jsonrpc: "2.0",
      id: 2,
      method: "system/shutdown",
    });
    expect(err?.code).toBe(-32601);
  });

  it("returns -32602 for non-object params", () => {
    const validator = new ex.JsonRpcValidator();
    const err = validator.validate({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: "invalid_string",
    });
    expect(err?.code).toBe(-32602);
  });
});
