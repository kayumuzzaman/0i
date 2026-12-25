import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as V3Module from "../../v3/index.ts";
import {
  authHeader,
  capabilities,
  prepare,
  sessionFor,
  TENANT,
} from "../_harness.ts";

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

const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities";

const rpc = (
  method: string,
  params: Record<string, unknown> = {},
  meta: Record<string, unknown> = {
    [VERSION_KEY]: v3.MCP_PROTOCOL_VERSION,
    [CAPABILITIES_KEY]: {},
  },
) => ({
  jsonrpc: "2.0" as const,
  id: 1,
  method,
  params: { ...params, _meta: meta },
});

type Setup = Awaited<ReturnType<typeof setup>>;

async function send(
  { app, mcpToken }: Pick<Setup, "app" | "mcpToken">,
  body: unknown,
  headerVersion: string | null = v3.MCP_PROTOCOL_VERSION,
) {
  const res = await app.request("/mcp", {
    method: "POST",
    headers: {
      ...authHeader(mcpToken),
      "Content-Type": "application/json",
      ...(headerVersion === null
        ? {}
        : { "MCP-Protocol-Version": headerVersion }),
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as {
    result?: Record<string, unknown> & {
      content?: Array<{ text: string }>;
      tools?: Array<Record<string, unknown>>;
    };
    error?: { code: number; data?: unknown };
  };
  return {
    status: res.status,
    challenge: res.headers.get("WWW-Authenticate"),
    result: json.result,
    error: json.error,
  };
}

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

  it("discovers the pinned revision and lists tools with caching hints", async () => {
    const prepared = await setup();
    const discover = await send(prepared, rpc("server/discover"));
    expect(discover.status).toBe(200);
    expect(discover.result).toMatchObject({
      resultType: "complete",
      supportedVersions: [v3.MCP_PROTOCOL_VERSION],
      _meta: {
        "io.modelcontextprotocol/serverInfo": { name: "lore-capstone" },
      },
      cacheScope: "public",
    });
    expect(discover.result?.ttlMs).toBeGreaterThanOrEqual(0);

    const listed = await send(prepared, rpc("tools/list"));
    expect(listed.result?.resultType).toBe("complete");
    expect(listed.result?.tools?.map((t) => t.name)).toEqual([
      "search_docs",
      "draft_ticket",
    ]);
    expect(listed.result?.tools?.[0]?.inputSchema).toMatchObject({
      type: "object",
      required: ["query"],
    });
    expect(listed.result?.ttlMs).toBeGreaterThanOrEqual(0);
    expect(listed.result?.cacheScope).toBe("private");
  });

  it("searches with the tenant and the groups of the token", async () => {
    const prepared = await setup();
    const found = await send(
      prepared,
      rpc("tools/call", {
        name: "search_docs",
        arguments: { query: "runbook" },
      }),
    );
    expect(found.status).toBe(200);
    expect(found.result).toMatchObject({
      resultType: "complete",
      isError: false,
    });
    expect(found.result?.content?.[0]?.text).toContain("doc_1");

    const oauth = prepared.service.state.oauth as V3Module.McpOAuthService;
    oauth.registerClient("other", "other-secret", ["tools:read"], "team_other");
    const other = oauth.issueToken("other", "other-secret", "tools:read");
    const nothing = await send(
      { ...prepared, mcpToken: other.accessToken },
      rpc("tools/call", {
        name: "search_docs",
        arguments: { query: "runbook" },
      }),
    );
    expect(nothing.result?.content?.[0]?.text).toBe("[]");
  });

  it("drafts a ticket only after a person of the tenant approves", async () => {
    const prepared = await setup();
    const { app, service } = prepared;
    const oauth = service.state.oauth as V3Module.McpOAuthService;
    oauth.registerClient("writer", "writer-secret", ["tools:execute"], TENANT);
    const writer = oauth.issueToken("writer", "writer-secret", "tools:execute");
    const asked = await send(
      { app, mcpToken: writer.accessToken },
      rpc("tools/call", {
        name: "draft_ticket",
        arguments: { title: "Follow up", body: "Details" },
      }),
    );
    expect(asked.result?.isError).toBe(false);
    const { status, callId } = JSON.parse(
      asked.result?.content?.[0]?.text ?? "{}",
    ) as { status: string; callId: string };
    expect(status).toBe("paused_for_approval");

    const approve = async (credential: string) => {
      const res = await app.request("/agent/approve", {
        method: "POST",
        headers: {
          ...authHeader(credential),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ callId, approved: true, idempotencyKey: "k1" }),
      });
      return [res.status, JSON.stringify(await res.json())] as const;
    };
    const stranger = sessionFor(prepared, { tenantId: "team_other" });
    expect((await approve(stranger))[0]).toBe(409);
    const [code, body] = await approve(prepared.token);
    expect(code).toBe(200);
    expect(body).toContain("ticket:Follow up");
  });

  it("issues random tokens and stores only their hash", async () => {
    const { service, mcpToken } = await setup();
    const oauth = service.state.oauth as V3Module.McpOAuthService;
    const issue = () =>
      oauth.issueToken("reader", "reader-secret", "tools:read", 60, 1)
        .accessToken;
    // Same client, same scope, same second: still two different tokens.
    expect(issue()).not.toBe(issue());
    // 32 bytes are 43 characters of base64url.
    expect(mcpToken.length).toBeGreaterThanOrEqual(43);
    expect(inspect(oauth, { depth: 10 })).not.toContain(mcpToken);
  });

  it("enforces scopes at HTTP, not through JSON-RPC errors", async () => {
    const prepared = await setup();
    const draft = rpc("tools/call", {
      name: "draft_ticket",
      arguments: { title: "x" },
    });
    const denied = await send(prepared, draft);
    expect(denied.status).toBe(403);
    expect(denied.challenge).toContain('error="insufficient_scope"');
    expect(denied.challenge).toContain('scope="tools:execute"');
    expect(denied.error).not.toHaveProperty("code");
    const anonymous = await send({ ...prepared, mcpToken: "bad-token" }, draft);
    expect(anonymous.status).toBe(401);
    expect(anonymous.challenge).toMatch(/^Bearer /);
  });

  it("gives each protocol error its code and its HTTP status", async () => {
    const prepared = await setup();
    const outcome = async (body: unknown, header?: string | null) => {
      const { status, error } = await send(prepared, body, header);
      return [status, error?.code];
    };
    const old = { [VERSION_KEY]: "2025-11-25", [CAPABILITIES_KEY]: {} };
    expect(
      await outcome({ jsonrpc: "1.0", id: 1, method: "tools/list" }),
    ).toEqual([400, -32600]);
    expect(await outcome(rpc("tools/delete"))).toEqual([404, -32601]);
    expect(await outcome(rpc("tools/call", { name: "nope" }))).toEqual([
      200, -32602,
    ]);
    expect(await outcome(rpc("tools/list", {}, old), "2025-11-25")).toEqual([
      400, -32022,
    ]);
  });

  it("requires both _meta fields in params and a header that says the same", async () => {
    const prepared = await setup();
    const outcome = async (body: unknown, header?: string | null) => {
      const { status, error } = await send(prepared, body, header);
      return [status, error?.code];
    };
    const version = { [VERSION_KEY]: v3.MCP_PROTOCOL_VERSION };
    const missing = [400, -32602];
    expect(await outcome(rpc("tools/list", {}, {}))).toEqual(missing);
    expect(await outcome(rpc("tools/list", {}, version))).toEqual(missing);
    // _meta next to params instead of inside it does not count.
    const { params, ...envelope } = rpc("tools/list");
    expect(await outcome({ ...envelope, _meta: params._meta })).toEqual(
      missing,
    );

    const mismatch = [400, -32020];
    const old = { [VERSION_KEY]: "2025-11-25", [CAPABILITIES_KEY]: {} };
    expect(await outcome(rpc("tools/list", {}, old))).toEqual(mismatch);
    expect(await outcome(rpc("tools/list"), "2025-11-25")).toEqual(mismatch);
    expect(await outcome(rpc("tools/list"), null)).toEqual(mismatch);
  });

  it("reports tool execution failures as isError results", async () => {
    const prepared = await setup();
    const mcp = prepared.service.state.mcp as V3Module.LoreMcpServer;
    const tool = mcp.tools.get("search_docs");
    if (!tool) throw new Error("the MCP fixture is missing search_docs");
    tool.handler = () => {
      throw new Error("backend offline");
    };
    const failed = await send(
      prepared,
      rpc("tools/call", { name: "search_docs", arguments: { query: "x" } }),
    );
    expect(failed.status).toBe(200);
    expect(failed.result?.isError).toBe(true);
    expect(failed.result?.content?.[0]?.text).toContain("backend offline");
  });
});
