import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { LoreMcpService, mcpRequest } from "./lore_mcp.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 40 Example: Lore MCP & Ambient Services", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("lore_mcp.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/40/lore_mcp.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/40/lore_mcp.txt", import.meta.url),
        "utf8",
      ),
    );
  });
  const metricsTool = (execute: () => string) => ({
    name: "get_metrics",
    description: "Read metrics",
    inputSchema: { type: "object" },
    requiredScope: "tools:read",
    execute,
  });

  it("enforces OAuth scope restrictions on JSON-RPC tools/call", () => {
    const service = new LoreMcpService();
    service.registerTool(metricsTool(() => "p99=12ms"));
    const request = mcpRequest(10, "tools/call", { name: "get_metrics" });

    // Authorized call
    const res = service.handleJsonRpc(
      request,
      service.issueToken("client-1", ["tools:read"]),
    );
    expect(res.status).toBe(200);
    expect(res.body?.result).toEqual({
      resultType: "complete",
      content: [{ type: "text", text: "p99=12ms" }],
      isError: false,
    });

    // Calls without a token, and with one that was never issued
    expect(service.handleJsonRpc(request).status).toBe(401);
    expect(service.handleJsonRpc(request, "mcp_tok_client-1").status).toBe(401);
  });

  it("issues random tokens and stores only their hash", () => {
    const service = new LoreMcpService();
    const first = service.issueToken("client-1", ["tools:read"]);
    const second = service.issueToken("client-1", ["tools:read"]);
    expect(first).not.toBe(second);
    expect(first).toMatch(/^mcp_tok_[\w-]{43}$/);
    expect(inspect(service, { depth: 10 })).not.toContain(first);
  });

  it("answers a missing scope with HTTP 403 insufficient_scope", () => {
    const service = new LoreMcpService();
    let ran = false;
    service.registerTool({
      name: "cordon_node",
      description: "Cordon a node",
      inputSchema: { type: "object" },
      requiredScope: "tools:admin",
      execute: () => {
        ran = true;
        return "cordoned";
      },
    });
    const res = service.handleJsonRpc(
      mcpRequest(12, "tools/call", { name: "cordon_node" }),
      service.issueToken("client-1", ["tools:read"]),
    );
    expect(res.status).toBe(403);
    expect(res.wwwAuthenticate).toBe(
      'Bearer error="insufficient_scope", scope="tools:admin"',
    );
    expect(res.body).toBeUndefined();
    expect(ran).toBe(false);
  });

  it("lists tools with their schema and the caching hints", () => {
    const service = new LoreMcpService();
    service.registerTool(metricsTool(() => "p99=12ms"));
    const token = service.issueToken("client-1", ["tools:read"]);
    const res = service.handleJsonRpc(mcpRequest(1, "tools/list"), token);
    expect(res.body?.result).toEqual({
      resultType: "complete",
      tools: [
        {
          name: "get_metrics",
          description: "Read metrics",
          inputSchema: { type: "object" },
        },
      ],
      ttlMs: 300_000,
      cacheScope: "private",
    });
  });

  it("keeps protocol errors and tool failures apart", () => {
    const service = new LoreMcpService();
    service.registerTool(
      metricsTool(() => {
        throw new Error("database offline");
      }),
    );
    const token = service.issueToken("client-1", ["tools:read"]);
    const send = (
      method: string,
      params?: Record<string, unknown>,
      meta?: unknown,
    ) => {
      const request = mcpRequest(1, method, params);
      if (meta !== undefined) Object.assign(request.params, { _meta: meta });
      const { status, body } = service.handleJsonRpc(request, token);
      return [status, body?.error?.code];
    };
    expect(send("tools/delete")).toEqual([404, -32601]);
    expect(send("tools/call", { name: "nope" })).toEqual([200, -32602]);
    expect(send("tools/list", {}, {})).toEqual([400, -32602]);
    expect(
      send(
        "tools/list",
        {},
        {
          "io.modelcontextprotocol/protocolVersion": "2025-11-25",
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      ),
    ).toEqual([400, -32022]);

    const failed = service.handleJsonRpc(
      mcpRequest(1, "tools/call", { name: "get_metrics" }),
      token,
    );
    expect(failed.status).toBe(200);
    expect(failed.body?.result).toEqual({
      resultType: "complete",
      content: [{ type: "text", text: "Tool failed: database offline" }],
      isError: true,
    });
  });

  it("triggers ambient scheduled digests with status DRAFT_READY", () => {
    const service = new LoreMcpService();
    const digest = service.triggerAmbientDigest("infra", 15, "sched_key_1");
    expect(digest.status).toBe("DRAFT_READY");
    expect(digest.summary).toContain("Weekly Digest");
    expect(digest.summary).toContain("15 telemetry signals");
    // A retry gets the stored digest; another team with the same key does not.
    expect(service.triggerAmbientDigest("infra", 99, "sched_key_1")).toBe(
      digest,
    );
    const other = service.triggerAmbientDigest("payments", 3, "sched_key_1");
    expect(other.summary).toContain("Team payments: Processed 3");
  });
});
