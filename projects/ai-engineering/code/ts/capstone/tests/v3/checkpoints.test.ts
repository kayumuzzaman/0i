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
  const issued = await requestToken(prepared.app, {
    grant_type: "client_credentials",
    client_id: "reader",
    client_secret: "reader-secret",
    scope: "tools:read",
  });
  const { access_token } = (await issued.json()) as { access_token: string };
  return { ...prepared, mcpToken: access_token };
}

/** RFC 6749 section 4.4.2: a form-encoded token request. */
function requestToken(
  app: {
    request: (path: string, init: RequestInit) => Response | Promise<Response>;
  },
  fields: Record<string, string>,
  headers: Record<string, string> = {},
) {
  return app.request("/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  });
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

/** The Mcp-Method and Mcp-Name headers a client mirrors from the body. */
const mirror = (body: unknown): Record<string, string> => {
  const rpcBody = body as { method?: string; params?: { name?: unknown } };
  const headers: Record<string, string> = {};
  if (typeof rpcBody.method === "string")
    headers["Mcp-Method"] = rpcBody.method;
  if (typeof rpcBody.params?.name === "string") {
    headers["Mcp-Name"] = rpcBody.params.name;
  }
  return headers;
};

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
      ...mirror(body),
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
    expect(denied.challenge).toContain(
      'resource_metadata="http://localhost/.well-known/oauth-protected-resource/mcp"',
    );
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

  it("refuses a request whose Mcp-Method or Mcp-Name header differs from the body", async () => {
    const prepared = await setup();
    const call = rpc("tools/call", {
      name: "search_docs",
      arguments: { query: "x" },
    });
    const post = async (
      headers: Record<string, string>,
      body: unknown = call,
    ) => {
      const res = await prepared.app.request("/mcp", {
        method: "POST",
        headers: {
          ...authHeader(prepared.mcpToken),
          "Content-Type": "application/json",
          "MCP-Protocol-Version": v3.MCP_PROTOCOL_VERSION,
          ...headers,
        },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: { code: number } };
      return [res.status, json.error?.code ?? 0];
    };
    expect(await post({ "Mcp-Name": "search_docs" })).toEqual([400, -32020]);
    expect(
      await post({ "Mcp-Method": "tools/list", "Mcp-Name": "search_docs" }),
    ).toEqual([400, -32020]);
    expect(
      await post({ "Mcp-Method": "tools/call", "Mcp-Name": "draft_ticket" }),
    ).toEqual([400, -32020]);
    // A name sent in the base64 form is decoded before the comparison.
    const encoded = `=?base64?${Buffer.from("search_docs").toString("base64")}?=`;
    expect(
      await post({ "Mcp-Method": "tools/call", "Mcp-Name": encoded }),
    ).toEqual([200, 0]);
    // An inconsistent request is refused as inconsistent, even in a version v3
    // does not speak: -32020 comes before -32022.
    const old = { [VERSION_KEY]: "2025-11-25", [CAPABILITIES_KEY]: {} };
    const oldList = rpc("tools/list", {}, old);
    expect(
      await post(
        { "MCP-Protocol-Version": "2025-11-25", "Mcp-Method": "tools/call" },
        oldList,
      ),
    ).toEqual([400, -32020]);
  });

  it("refuses a request from another origin", async () => {
    const prepared = await setup();
    const body = rpc("tools/list");
    const post = (origin: string) =>
      prepared.app.request("http://localhost/mcp", {
        method: "POST",
        headers: {
          ...authHeader(prepared.mcpToken),
          "Content-Type": "application/json",
          "MCP-Protocol-Version": v3.MCP_PROTOCOL_VERSION,
          "Mcp-Method": "tools/list",
          Origin: origin,
        },
        body: JSON.stringify(body),
      });
    expect((await post("https://evil.example")).status).toBe(403);
    expect((await post("http://localhost")).status).toBe(200);
  });

  it("refuses a rebound host name", async () => {
    // In a DNS rebinding attack the attacker's name points at your server, so the page's
    // Origin and the request's Host are the same wrong name.
    const prepared = await setup();
    const call = () =>
      prepared.app.request("http://evil.example/mcp", {
        method: "POST",
        headers: {
          ...authHeader(prepared.mcpToken),
          "Content-Type": "application/json",
          "MCP-Protocol-Version": v3.MCP_PROTOCOL_VERSION,
          "Mcp-Method": "tools/list",
          Origin: "http://evil.example",
        },
        body: JSON.stringify(rpc("tools/list")),
      });
    expect((await call()).status).toBe(403);
    const metadata = await prepared.app.request(
      "http://evil.example/.well-known/oauth-authorization-server",
    );
    expect(metadata.status).toBe(403);
    // A name you set yourself is yours.
    (prepared.service.state.publicHosts as Set<string>).add("evil.example");
    expect((await call()).status).toBe(200);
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
  it("issues tokens the way RFC 6749 asks, and refuses the rest", async () => {
    const prepared = await setup();
    const ok = await requestToken(prepared.app, {
      grant_type: "client_credentials",
      client_id: "reader",
      client_secret: "reader-secret",
      scope: "tools:read",
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Cache-Control")).toBe("no-store");
    const body = (await ok.json()) as Record<string, unknown>;
    expect(body.token_type).toBe("Bearer");
    expect(body.expires_in).toBe(3600);
    expect(body.scope).toBe("tools:read");
    expect(String(body.access_token)).toMatch(/^mcp_/);

    // The same client, authenticated with HTTP Basic instead of the body.
    const basic = await requestToken(
      prepared.app,
      { grant_type: "client_credentials", scope: "tools:read" },
      {
        Authorization: `Basic ${Buffer.from("reader:reader-secret").toString("base64")}`,
      },
    );
    expect(basic.status).toBe(200);

    const error = async (res: Response) =>
      [res.status, ((await res.json()) as { error: string }).error] as const;
    // A JSON body is not a token request.
    const json = await prepared.app.request("/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant_type: "client_credentials" }),
    });
    expect(await error(json)).toEqual([400, "invalid_request"]);
    expect(
      await error(
        await requestToken(prepared.app, {
          grant_type: "password",
          client_id: "reader",
          client_secret: "reader-secret",
        }),
      ),
    ).toEqual([400, "unsupported_grant_type"]);
    expect(
      await error(
        await requestToken(prepared.app, {
          grant_type: "client_credentials",
          client_id: "reader",
          client_secret: "wrong",
          scope: "tools:read",
        }),
      ),
    ).toEqual([401, "invalid_client"]);
    expect(
      await error(
        await requestToken(prepared.app, {
          grant_type: "client_credentials",
          client_id: "reader",
          client_secret: "reader-secret",
          scope: "tools:execute",
        }),
      ),
    ).toEqual([400, "invalid_scope"]);
  });

  it("answers GET and DELETE on the endpoint with 405, since 2026-07-28 has neither", async () => {
    const prepared = await setup();
    for (const method of ["GET", "DELETE"]) {
      const res = await prepared.app.request("/mcp", { method });
      expect(res.status, method).toBe(405);
      expect(res.headers.get("Allow")).toBe("POST");
    }
  });

  it("names its protected resource metadata in the 401, as RFC 9728 asks", async () => {
    const prepared = await setup();
    const anonymous = await send(
      { ...prepared, mcpToken: "bad-token" },
      rpc("tools/list"),
    );
    expect(anonymous.status).toBe(401);
    const match = /resource_metadata="([^"]+)"/.exec(anonymous.challenge ?? "");
    expect(match, "the 401 names no resource_metadata").not.toBeNull();
    const url = new URL(match?.[1] ?? "");
    expect(url.pathname).toBe("/.well-known/oauth-protected-resource/mcp");

    const metadata = (await (
      await prepared.app.request(url.pathname)
    ).json()) as {
      resource: string;
      authorization_servers: string[];
      scopes_supported: string[];
    };
    expect(new URL(metadata.resource).pathname).toBe("/mcp");
    expect(metadata.scopes_supported).toContain("tools:read");
    const root = await prepared.app.request(
      "/.well-known/oauth-protected-resource",
    );
    expect(await root.json()).toEqual(metadata);

    // The authorization server it names says where its token endpoint is.
    const issuer = new URL(metadata.authorization_servers[0] ?? "");
    const server = (await (
      await prepared.app.request("/.well-known/oauth-authorization-server")
    ).json()) as { issuer: string; token_endpoint: string };
    expect(server.issuer).toBe(issuer.origin);
    expect(new URL(server.token_endpoint).pathname).toBe("/oauth/token");
  });

  it("refuses broken encodings instead of crashing", async () => {
    const { app } = await prepare(v3 as never, { prompt: "x", tokens: ["y"] });
    const token = async (
      basic: string,
      body:
        | string
        | Uint8Array<ArrayBuffer> = "grant_type=client_credentials&scope=tools%3Aread",
    ) => {
      const res = await app.request("/oauth/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${basic}`,
        },
        body,
      });
      return res.status;
    };
    const strayPercent = Buffer.from("client%:50%zz").toString("base64");
    for (const basic of [strayPercent, "***", "/w=="])
      expect(await token(basic)).toBe(401);
    const notUtf8 = Uint8Array.from([
      ...new TextEncoder().encode("grant_type="),
      0xff,
      0xfe,
    ]);
    expect(await token("", notUtf8)).toBe(400);
  });

  it("advertises only scopes that a route uses", async () => {
    const { app } = await prepare(v3 as never, { prompt: "x", tokens: ["y"] });
    const { scopes } = (await (await app.request("/capabilities")).json()) as {
      scopes: string[];
    };
    expect(scopes).toContain("tools:read");
    expect(scopes).not.toContain("mcp:register");
  });
});
