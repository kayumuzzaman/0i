import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Exercise from "../solution/index.ts";

const ex = await load<typeof Exercise>("index");

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
};

const validate = (request: Record<string, unknown>) =>
  new ex.JsonRpcValidator().validate({
    jsonrpc: "2.0",
    id: 1,
    params: { _meta: META },
    ...request,
  });

describe("Exercise 24.1: MCP JSON-RPC 2.0 Validator", () => {
  it("approves the methods of the revision, server/discover among them", () => {
    for (const method of ["server/discover", "tools/list", "tools/call"]) {
      expect(validate({ method }), method).toBeNull();
    }
  });

  it("returns -32600 for a malformed envelope", () => {
    const method = "tools/list";
    expect(validate({ method, jsonrpc: "1.0" })?.code).toBe(-32600);
    expect(validate({ method, id: null })?.code).toBe(-32600);
    expect(validate({ method: "" })?.code).toBe(-32600);
  });

  it("returns -32601 for unknown methods", () => {
    for (const method of ["system/shutdown", "tools/delete"]) {
      expect(validate({ method })?.code, method).toBe(-32601);
    }
  });

  it("refuses initialize and names the version that it speaks", () => {
    // As an old client sends it: without the _meta fields.
    const error = validate({
      method: "initialize",
      params: { protocolVersion: "2025-11-25", capabilities: {} },
    });
    expect(error?.code).toBe(-32601);
    expect(error?.data).toEqual({ supported: ["2026-07-28"] });
  });

  it("returns -32602 for non-object params", () => {
    const error = validate({ method: "tools/call", params: "invalid_string" });
    expect(error?.code).toBe(-32602);
  });

  it("returns -32602 when a required _meta field is missing", () => {
    const method = "tools/list";
    expect(validate({ method, params: undefined })?.code).toBe(-32602);
    expect(validate({ method, params: {} })?.code).toBe(-32602);
    for (const key of Object.keys(META)) {
      const _meta = { ...META, [key]: undefined };
      expect(validate({ method, params: { _meta } })?.code, key).toBe(-32602);
    }
  });
});
