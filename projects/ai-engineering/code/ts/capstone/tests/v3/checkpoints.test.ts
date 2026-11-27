import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as V3Module from "../../v3/index.ts";
import { authHeader, capabilities, prepare, TENANT } from "../_harness.ts";

const v3 = await load<typeof V3Module>("index");

async function setup() {
  const prepared = await prepare(v3 as never, { prompt: "x", tokens: ["y"] });
  (prepared.service.state.oauth as V3Module.McpOAuthService).registerClient(
    "reader",
    "reader-secret",
    ["tools:read"],
    TENANT,
    ["tenant", "sre"],
  );
  (
    prepared.service.state.retriever as V3Module.LoreKnowledgeRetriever
  ).addDocument({
    id: "doc_1",
    tenantId: TENANT,
    title: "Runbook",
    content: "runbook steps",
    confidentiality: "public",
  });
  const issued = await prepared.app.request("/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grantType: "client_credentials",
      clientId: "reader",
      clientSecret: "reader-secret",
      scope: "tools:read",
    }),
  });
  const { accessToken } = (await issued.json()) as { accessToken: string };
  return { ...prepared, mcpToken: accessToken };
}

const rpc = (method: string, params?: Record<string, unknown>) => ({
  jsonrpc: "2.0" as const,
  id: 1,
  method,
  params,
  _meta: { "io.modelcontextprotocol/protocolVersion": v3.MCP_PROTOCOL_VERSION },
});

describe("Capstone v3 = v2 + MCP over Streamable HTTP", () => {
  it("keeps every earlier capability", async () => {
    const { app } = await setup();
    expect(await capabilities(app)).toEqual(
      expect.arrayContaining([
        "http.sse",
        "rag.citations",
        "agent.approval",
        "mcp.streamable-http",
        "mcp.scoped-oauth",
      ]),
    );
  });

  it("discovers the pinned revision and lists tools", async () => {
    const { app, mcpToken } = await setup();
    const post = (body: unknown) =>
      app.request("/mcp", {
        method: "POST",
        headers: {
          ...authHeader(mcpToken),
          "Content-Type": "application/json",
          "MCP-Protocol-Version": v3.MCP_PROTOCOL_VERSION,
        },
        body: JSON.stringify(body),
      });
    const discover = (await (await post(rpc("server/discover"))).json()) as {
      result: { supportedVersions: string[] };
    };
    expect(discover.result.supportedVersions).toEqual([
      v3.MCP_PROTOCOL_VERSION,
    ]);
    const listed = (await (await post(rpc("tools/list"))).json()) as {
      result: { tools: Array<{ name: string }> };
    };
    expect(listed.result.tools.map((t) => t.name)).toEqual([
      "search_docs",
      "draft_ticket",
    ]);
  });

  it("enforces scopes at HTTP, not through JSON-RPC errors", async () => {
    const { app, mcpToken } = await setup();
    const call = (token: string, name: string) =>
      app.request("/mcp", {
        method: "POST",
        headers: {
          ...authHeader(token),
          "Content-Type": "application/json",
          "MCP-Protocol-Version": v3.MCP_PROTOCOL_VERSION,
        },
        body: JSON.stringify(
          rpc("tools/call", { name, arguments: { title: "x" } }),
        ),
      });
    const denied = await call(mcpToken, "draft_ticket");
    expect(denied.status).toBe(403);
    expect(denied.headers.get("WWW-Authenticate")).toContain(
      "insufficient_scope",
    );
    expect((await call("bad-token", "search_docs")).status).toBe(401);
    const unknown = (await (await call(mcpToken, "nope")).json()) as {
      error: { code: number };
    };
    expect(unknown.error.code).toBe(-32602);
  });

  it("rejects unsupported protocol versions per request", async () => {
    const { app, mcpToken } = await setup();
    const res = await app.request("/mcp", {
      method: "POST",
      headers: { ...authHeader(mcpToken), "Content-Type": "application/json" },
      body: JSON.stringify({
        ...rpc("tools/list"),
        _meta: { "io.modelcontextprotocol/protocolVersion": "2025-11-25" },
      }),
    });
    const body = (await res.json()) as { error: { code: number } };
    expect(body.error.code).toBe(-32022);
  });

  it("reports tool execution failures as isError results", async () => {
    const { app, mcpToken, service } = await setup();
    const mcp = service.state.mcp as V3Module.LoreMcpServer;
    const tool = mcp.tools.get("search_docs");
    if (!tool) throw new Error("the MCP fixture is missing search_docs");
    tool.handler = () => {
      throw new Error("backend offline");
    };
    const res = await app.request("/mcp", {
      method: "POST",
      headers: {
        ...authHeader(mcpToken),
        "Content-Type": "application/json",
        "MCP-Protocol-Version": v3.MCP_PROTOCOL_VERSION,
      },
      body: JSON.stringify(
        rpc("tools/call", { name: "search_docs", arguments: { query: "x" } }),
      ),
    });
    const body = (await res.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0]?.text).toContain("backend offline");
  });
});
