/**
 * Lore Capstone v3 = v2 + MCP over Streamable HTTP with scoped OAuth tokens.
 *
 * The MCP revision is stateless: each request carries its protocol version in
 * params._meta and in the MCP-Protocol-Version header, and the two must be equal.
 * Authorisation failures are HTTP statuses (401 invalid token, 403 insufficient scope),
 * not JSON-RPC errors. Not checked here: the Mcp-Method and Mcp-Name headers, which the
 * same revision also requires.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  type AppOptions,
  agentOf,
  createApp as createV2App,
  createService as createV2Service,
  type LoreService,
  retrieverOf,
  type ServiceOptions,
} from "../v2/index.ts";

export * from "../v2/index.ts";

export const VERSION = "v3" as const;
export const V3_CAPABILITIES = [
  "mcp.streamable-http",
  "mcp.scoped-oauth",
] as const;
/** The pinned MCP revision used by every request in this build. */
export const MCP_PROTOCOL_VERSION = "2026-07-28";
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities";
const SERVER_INFO_KEY = "io.modelcontextprotocol/serverInfo";

export interface McpClientRecord {
  clientId: string;
  secretHash: string;
  allowedScopes: string[];
  tenantId: string;
  accessGroups: string[];
}

export interface McpTokenRecord {
  clientId: string;
  scopes: string[];
  tenantId: string;
  accessGroups: string[];
  expiresAt: number;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  requiredScope?: string;
  /** The token record says whose data the tool may read. */
  handler: (args: Record<string, unknown>, record: McpTokenRecord) => unknown;
}

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/** What goes back over HTTP: a refused scope has a challenge, the rest has a body. */
export interface McpHttpResponse {
  status: 200 | 400 | 403 | 404;
  wwwAuthenticate?: string;
  body?: JsonRpcResponse;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export class McpOAuthService {
  private readonly clients = new Map<string, McpClientRecord>();
  /** Keyed by the SHA-256 of the token: a leaked store holds no usable token. */
  private readonly tokens = new Map<string, McpTokenRecord>();

  constructor(
    private readonly clock: () => number = () => Math.floor(Date.now() / 1000),
  ) {}

  private hash(secret: string): string {
    return createHash("sha256").update(secret).digest("hex");
  }

  registerClient(
    clientId: string,
    clientSecret: string,
    allowedScopes: string[],
    tenantId = "",
    accessGroups: string[] = [],
  ): void {
    this.clients.set(clientId, {
      clientId,
      secretHash: this.hash(clientSecret),
      allowedScopes: [...allowedScopes],
      tenantId,
      accessGroups: [...accessGroups],
    });
  }

  issueToken(
    clientId: string,
    clientSecret: string,
    scope: string,
    ttlSeconds = 3600,
    nowSeconds = this.clock(),
  ): { accessToken: string; tokenType: string; expiresIn: number } {
    const client = this.clients.get(clientId);
    if (!client || this.hash(clientSecret) !== client.secretHash) {
      throw new Error("Invalid client credentials");
    }
    const requested = scope.split(" ").filter(Boolean);
    if (!requested.every((s) => client.allowedScopes.includes(s))) {
      throw new Error(`Requested scopes not permitted: ${scope}`);
    }
    // 32 random bytes. A hash of the client id and the time can be guessed.
    const accessToken = `mcp_${randomBytes(32).toString("base64url")}`;
    this.tokens.set(this.hash(accessToken), {
      clientId,
      scopes: requested,
      tenantId: client.tenantId,
      accessGroups: [...client.accessGroups],
      expiresAt: nowSeconds + ttlSeconds,
    });
    return { accessToken, tokenType: "Bearer", expiresIn: ttlSeconds };
  }

  verifyToken(
    token: string,
    requiredScope?: string,
    nowSeconds = this.clock(),
  ): McpTokenRecord | null {
    const record = this.tokens.get(this.hash(token));
    if (!record || nowSeconds >= record.expiresAt) return null;
    if (requiredScope && !record.scopes.includes(requiredScope)) return null;
    return record;
  }
}

export class LoreMcpServer {
  readonly tools = new Map<string, McpToolDefinition>();

  constructor(readonly oauth: McpOAuthService) {}

  registerTool(tool: McpToolDefinition): this {
    this.tools.set(tool.name, tool);
    return this;
  }

  handleMessage(
    request: JsonRpcRequest,
    record: McpTokenRecord,
    headerVersion?: string,
  ): McpHttpResponse {
    const ok = (result: Record<string, unknown>): McpHttpResponse => ({
      status: 200,
      body: {
        jsonrpc: "2.0",
        id: request.id,
        result: { resultType: "complete", ...result },
      },
    });
    const fail = (
      status: McpHttpResponse["status"],
      code: number,
      message: string,
      data?: unknown,
    ): McpHttpResponse => ({
      status,
      body: {
        jsonrpc: "2.0",
        id: request.id ?? null,
        error: { code, message, ...(data === undefined ? {} : { data }) },
      },
    });

    if (
      request.jsonrpc !== "2.0" ||
      typeof request.method !== "string" ||
      request.id === undefined
    ) {
      return fail(400, -32600, "Invalid Request");
    }
    const meta = isObject(request.params?._meta) ? request.params._meta : {};
    const version = meta[VERSION_KEY];
    if (typeof version !== "string" || !isObject(meta[CAPABILITIES_KEY])) {
      return fail(400, -32602, "Invalid params: missing required _meta fields");
    }
    // A proxy may route on the header, so header and body must say the same.
    if (headerVersion !== version) {
      return fail(
        400,
        -32020,
        `Header mismatch: MCP-Protocol-Version is '${headerVersion ?? ""}', the body says '${version}'`,
      );
    }
    if (version !== MCP_PROTOCOL_VERSION) {
      return fail(400, -32022, "Unsupported protocol version", {
        supported: [MCP_PROTOCOL_VERSION],
        requested: version,
      });
    }

    if (request.method === "server/discover") {
      return ok({
        supportedVersions: [MCP_PROTOCOL_VERSION],
        capabilities: { tools: { listChanged: false } },
        _meta: {
          [SERVER_INFO_KEY]: { name: "lore-capstone", version: VERSION },
        },
        ttlMs: 3_600_000,
        cacheScope: "public",
      });
    }
    if (request.method === "tools/list") {
      return ok({
        tools: [...this.tools.values()].map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
        // Clients may cache the list for five minutes, but not share it between tokens.
        ttlMs: 300_000,
        cacheScope: "private",
      });
    }
    if (request.method === "tools/call") {
      const name = String(request.params?.name ?? "");
      const tool = this.tools.get(name);
      if (!tool) return fail(200, -32602, `Unknown tool: ${name}`);
      if (tool.requiredScope && !record.scopes.includes(tool.requiredScope)) {
        return {
          status: 403,
          wwwAuthenticate: `Bearer error="insufficient_scope", scope="${tool.requiredScope}"`,
        };
      }
      const args = isObject(request.params?.arguments)
        ? request.params.arguments
        : {};
      try {
        const text = JSON.stringify(tool.handler(args, record));
        return ok({ content: [{ type: "text", text }], isError: false });
      } catch (error) {
        const text = `Tool execution failed: ${(error as Error).message}`;
        return ok({ content: [{ type: "text", text }], isError: true });
      }
    }
    return fail(404, -32601, `Method not found: ${request.method}`);
  }
}

export const oauthOf = (service: LoreService): McpOAuthService =>
  service.state.oauth as McpOAuthService;
export const mcpOf = (service: LoreService): LoreMcpServer =>
  service.state.mcp as LoreMcpServer;

export function createService(options: ServiceOptions = {}): LoreService {
  const service = createV2Service(options);
  service.capabilities.push(...V3_CAPABILITIES);
  service.scopes.push("tools:read", "tools:execute", "mcp:register");
  const oauth = new McpOAuthService(() => service.now());
  const mcp = new LoreMcpServer(oauth);
  mcp.registerTool({
    name: "search_docs",
    description: "Read-only document search",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
    requiredScope: "tools:read",
    handler: (args, record) =>
      retrieverOf(service).retrieve(
        String(args.query ?? ""),
        record.tenantId,
        record.accessGroups,
      ),
  });
  mcp.registerTool({
    name: "draft_ticket",
    description: "Ask for a ticket; a person of the tenant has to approve it",
    inputSchema: {
      type: "object",
      properties: { title: { type: "string" }, body: { type: "string" } },
      required: ["title", "body"],
    },
    requiredScope: "tools:execute",
    // The same queue as `/agent/turn`: `/agent/approve` decides, not the MCP client.
    handler: (args, record) => {
      const call = agentOf(service).requestApproval("draft_ticket", args, {
        ...record,
        userId: `mcp:${record.clientId}`,
        role: "mcp-client",
      });
      return { status: "paused_for_approval", callId: call.id };
    },
  });
  service.state.oauth = oauth;
  service.state.mcp = mcp;
  return service;
}

export function createApp(options: AppOptions): ReturnType<typeof createV2App> {
  return createV2App({
    service: options.service,
    extend(app, svc) {
      app.post("/oauth/token", async (c) => {
        const body = await c.req.json<{
          grantType?: string;
          clientId?: string;
          clientSecret?: string;
          scope?: string;
        }>();
        if (
          body.grantType !== "client_credentials" ||
          !body.clientId ||
          body.clientSecret === undefined ||
          !body.scope
        ) {
          return c.json({ error: "invalid client_credentials request" }, 400);
        }
        try {
          return c.json(
            oauthOf(svc).issueToken(
              body.clientId,
              body.clientSecret,
              body.scope,
            ),
          );
        } catch (error) {
          return c.json({ error: (error as Error).message }, 401);
        }
      });

      app.post("/mcp", async (c) => {
        const header = c.req.header("Authorization") ?? "";
        const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
        const body = await c.req.json<JsonRpcRequest>();
        const record = oauthOf(svc).verifyToken(bearer);
        if (!record) {
          c.header("WWW-Authenticate", 'Bearer error="invalid_token"');
          return c.json({ error: "invalid or expired token" }, 401);
        }
        const reply = mcpOf(svc).handleMessage(
          body,
          record,
          c.req.header("MCP-Protocol-Version"),
        );
        if (reply.wwwAuthenticate) {
          c.header("WWW-Authenticate", reply.wwwAuthenticate);
        }
        return c.json(
          reply.body ?? { error: "insufficient scope" },
          reply.status,
        );
      });

      options.extend?.(app, svc);
    },
  });
}
