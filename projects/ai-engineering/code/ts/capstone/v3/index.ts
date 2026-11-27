/**
 * Lore Capstone v3 = v2 + MCP over Streamable HTTP with scoped OAuth tokens.
 *
 * The MCP revision is stateless: each request carries its protocol version in _meta and
 * in the MCP-Protocol-Version header. Authorisation is enforced by the HTTP layer
 * (401 invalid token, 403 insufficient scope), not by JSON-RPC error codes.
 */
import { createHash } from "node:crypto";
import {
  type AppOptions,
  createApp as createV2App,
  createService as createV2Service,
  type LoreService,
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
const META_KEY = "io.modelcontextprotocol/protocolVersion";

export interface McpClientRecord {
  clientId: string;
  secretHash: string;
  allowedScopes: string[];
  tenantId: string;
  accessGroups: string[];
}

export interface McpTokenRecord {
  token: string;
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
  handler: (args: Record<string, unknown>) => unknown;
}

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export class McpOAuthService {
  private readonly clients = new Map<string, McpClientRecord>();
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
    const accessToken = `mcp_${clientId}_${createHash("sha256")
      .update(`${clientId}:${nowSeconds}:${scope}:${this.tokens.size}`)
      .digest("hex")
      .slice(0, 24)}`;
    this.tokens.set(accessToken, {
      token: accessToken,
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
    const record = this.tokens.get(token);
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
    record: McpTokenRecord | null,
    protocolVersion?: string,
  ): JsonRpcResponse {
    if (
      request.jsonrpc !== "2.0" ||
      typeof request.method !== "string" ||
      request.id === undefined
    ) {
      return {
        jsonrpc: "2.0",
        id: request.id ?? null,
        error: { code: -32600, message: "Invalid Request" },
      };
    }
    const metaVersion = String(
      (request._meta as Record<string, unknown> | undefined)?.[META_KEY] ??
        protocolVersion ??
        "",
    );
    if (metaVersion !== MCP_PROTOCOL_VERSION) {
      return {
        jsonrpc: "2.0",
        id: request.id,
        error: { code: -32022, message: "UnsupportedProtocolVersionError" },
      };
    }
    if (request.method === "server/discover") {
      return {
        jsonrpc: "2.0",
        id: request.id,
        result: {
          resultType: "complete",
          supportedVersions: [MCP_PROTOCOL_VERSION],
          capabilities: { tools: { listChanged: false } },
          _meta: { serverInfo: { name: "lore-capstone", version: VERSION } },
        },
      };
    }
    if (request.method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id: request.id,
        result: {
          tools: [...this.tools.values()].map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
          })),
        },
      };
    }
    if (request.method === "tools/call") {
      const name = String(request.params?.name ?? "");
      const tool = this.tools.get(name);
      if (!tool) {
        return {
          jsonrpc: "2.0",
          id: request.id,
          error: { code: -32602, message: `Unknown tool: ${name}` },
        };
      }
      if (tool.requiredScope && !record?.scopes.includes(tool.requiredScope)) {
        return {
          jsonrpc: "2.0",
          id: request.id,
          error: { code: -32600, message: "insufficient_scope" },
        };
      }
      try {
        const value = tool.handler(
          (request.params?.arguments ?? {}) as Record<string, unknown>,
        );
        return {
          jsonrpc: "2.0",
          id: request.id,
          result: {
            content: [{ type: "text", text: JSON.stringify(value) }],
          },
        };
      } catch (error) {
        return {
          jsonrpc: "2.0",
          id: request.id,
          result: {
            content: [
              {
                type: "text",
                text: `Tool execution failed: ${(error as Error).message}`,
              },
            ],
            isError: true,
          },
        };
      }
    }
    return {
      jsonrpc: "2.0",
      id: request.id,
      error: { code: -32601, message: `Method not found: ${request.method}` },
    };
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
    handler: (args) => {
      const session = service.state.mcpSession as {
        tenantId: string;
        accessGroups: string[];
      };
      return import_v1Retriever(service).retrieve(
        String(args.query ?? ""),
        session.tenantId,
        session.accessGroups,
      );
    },
  });
  mcp.registerTool({
    name: "draft_ticket",
    description: "Draft a ticket (write scope)",
    inputSchema: {
      type: "object",
      properties: { title: { type: "string" } },
      required: ["title"],
    },
    requiredScope: "tools:execute",
    handler: (args) => `ticket:${String(args.title ?? "")}`,
  });
  service.state.oauth = oauth;
  service.state.mcp = mcp;
  return service;
}

// Imported indirectly so the v1 module remains the single owner of retrieval.
function import_v1Retriever(service: LoreService) {
  return service.state.retriever as {
    retrieve: (
      query: string,
      tenant: string,
      groups: string[],
    ) => Array<{ docId: string }>;
  };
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
        const toolName = String(body.params?.name ?? "");
        const required = mcpOf(svc).tools.get(toolName)?.requiredScope;
        if (required && !record.scopes.includes(required)) {
          c.header(
            "WWW-Authenticate",
            `Bearer error="insufficient_scope", scope="${required}"`,
          );
          return c.json({ error: `missing scope ${required}` }, 403);
        }
        const session = {
          tenantId: record.tenantId,
          accessGroups: record.accessGroups,
        };
        svc.state.mcpSession = session;
        return c.json(
          mcpOf(svc).handleMessage(
            body,
            record,
            c.req.header("MCP-Protocol-Version"),
          ),
        );
      });

      options.extend?.(app, svc);
    },
  });
}
