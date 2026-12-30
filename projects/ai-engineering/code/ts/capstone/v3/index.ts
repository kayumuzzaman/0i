/**
 * Lore Capstone v3 = v2 + MCP over Streamable HTTP with scoped OAuth tokens.
 *
 * The MCP revision is stateless: each request carries its protocol version in
 * params._meta and in the MCP-Protocol-Version header, and the two must be equal.
 * Authorisation failures are HTTP statuses (401 invalid token, 403 insufficient scope),
 * not JSON-RPC errors. The Mcp-Method header (and Mcp-Name for tools/call) must mirror
 * the body too, so that a proxy that routes on headers sees what the server will run.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  AccessDeniedError,
  type AppOptions,
  agentOf,
  createApp as createV2App,
  createService as createV2Service,
  jsonBody,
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
/** The body fields that the transport mirrors into headers. */
export interface McpMirroredHeaders {
  method?: string;
  name?: string;
}

/** A header value may be `=?base64?…?=` when the plain text is not header-safe. */
export function decodeMcpHeader(value: string | undefined): string | undefined {
  const sentinel = /^=\?base64\?(.*)\?=$/.exec(value ?? "");
  if (!sentinel) return value;
  return Buffer.from(sentinel[1] ?? "", "base64").toString("utf8");
}

/** Like decodeURIComponent, but a stray "%" stays as it is instead of raising an error. */
const percentDecode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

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

  /** Whether the client exists and the secret is its own. */
  authenticates(clientId: string, clientSecret: string): boolean {
    const client = this.clients.get(clientId);
    return (
      client !== undefined && this.hash(clientSecret) === client.secretHash
    );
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
    mirrored: McpMirroredHeaders = {
      method: request.method,
      name:
        typeof request.params?.name === "string"
          ? request.params.name
          : undefined,
    },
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
    const headerMismatch = (header: string, sent: unknown, body: unknown) =>
      fail(
        400,
        -32020,
        `Header mismatch: ${header} is '${String(sent ?? "")}', the body says '${String(body)}'`,
      );
    if (mirrored.method !== request.method) {
      return headerMismatch("Mcp-Method", mirrored.method, request.method);
    }
    const bodyName = request.params?.name;
    if (
      request.method === "tools/call" &&
      decodeMcpHeader(mirrored.name) !== bodyName
    ) {
      return headerMismatch("Mcp-Name", mirrored.name, bodyName);
    }
    // Only a request that says the same thing twice is checked for its version.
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
  service.scopes.push("tools:read", "tools:execute");
  // The names this service answers MCP requests under. Add your own when you deploy it.
  service.state.publicHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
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

/** The scheme and host the request came to, when the host is one of this service's names. */
function originOf(requestUrl: string, service: LoreService): string {
  const url = new URL(requestUrl);
  if (!(service.state.publicHosts as Set<string>).has(url.hostname))
    throw new AccessDeniedError(403, "host not allowed");
  return url.origin;
}

export function createApp(options: AppOptions): ReturnType<typeof createV2App> {
  return createV2App({
    service: options.service,
    extend(app, svc) {
      // RFC 9728: where a client learns which authorization server guards
      // /mcp. Served at the path-inserted URI for the resource and at the
      // root, which MCP clients try when the 401 names no metadata URL.
      const resourceMetadata = (origin: string) => ({
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
        scopes_supported: ["tools:read", "tools:execute"],
        bearer_methods_supported: ["header"],
      });
      app.get("/.well-known/oauth-protected-resource/mcp", (c) =>
        c.json(resourceMetadata(originOf(c.req.url, svc))),
      );
      app.get("/.well-known/oauth-protected-resource", (c) =>
        c.json(resourceMetadata(originOf(c.req.url, svc))),
      );
      // RFC 8414: the authorization server's own metadata, so a client can
      // find the token endpoint from the issuer named above.
      app.get("/.well-known/oauth-authorization-server", (c) => {
        const origin = originOf(c.req.url, svc);
        return c.json({
          issuer: origin,
          token_endpoint: `${origin}/oauth/token`,
          grant_types_supported: ["client_credentials"],
          token_endpoint_auth_methods_supported: [
            "client_secret_basic",
            "client_secret_post",
          ],
          scopes_supported: ["tools:read", "tools:execute"],
        });
      });

      // RFC 6749 section 4.4: a form-encoded body with grant_type, and the
      // client's credentials in HTTP Basic or in the body (section 2.3.1).
      app.post("/oauth/token", async (c) => {
        const oauthError = (
          status: 400 | 401,
          error: string,
          description: string,
        ) => {
          c.header("Cache-Control", "no-store");
          if (status === 401)
            c.header("WWW-Authenticate", 'Basic realm="lore"');
          return c.json({ error, error_description: description }, status);
        };
        const type = c.req.header("Content-Type") ?? "";
        if (!type.startsWith("application/x-www-form-urlencoded")) {
          return oauthError(
            400,
            "invalid_request",
            "the body must be application/x-www-form-urlencoded",
          );
        }
        const form = new URLSearchParams(await c.req.text());
        let clientId = form.get("client_id") ?? "";
        let clientSecret = form.get("client_secret") ?? undefined;
        const basic = c.req.header("Authorization") ?? "";
        if (basic.startsWith("Basic ")) {
          const decoded = Buffer.from(basic.slice(6), "base64").toString(
            "utf8",
          );
          const colon = decoded.indexOf(":");
          if (colon > 0) {
            clientId = percentDecode(decoded.slice(0, colon));
            clientSecret = percentDecode(decoded.slice(colon + 1));
          }
        }
        const grantType = form.get("grant_type");
        if (!grantType) {
          return oauthError(400, "invalid_request", "grant_type is missing");
        }
        if (grantType !== "client_credentials") {
          return oauthError(
            400,
            "unsupported_grant_type",
            "only client_credentials is supported",
          );
        }
        if (!clientId || clientSecret === undefined) {
          return oauthError(
            401,
            "invalid_client",
            "client authentication failed",
          );
        }
        const scope = form.get("scope") ?? "";
        if (!scope) {
          return oauthError(400, "invalid_scope", "scope is required");
        }
        const oauth = oauthOf(svc);
        if (!oauth.authenticates(clientId, clientSecret)) {
          return oauthError(
            401,
            "invalid_client",
            "client authentication failed",
          );
        }
        try {
          const issued = oauth.issueToken(clientId, clientSecret, scope);
          c.header("Cache-Control", "no-store");
          return c.json({
            access_token: issued.accessToken,
            token_type: issued.tokenType,
            expires_in: issued.expiresIn,
            scope,
          });
        } catch (error) {
          return oauthError(400, "invalid_scope", (error as Error).message);
        }
      });

      // Revision 2026-07-28 has no GET stream and no sessions to DELETE.
      app.on(["GET", "DELETE"], "/mcp", (c) => {
        c.header("Allow", "POST");
        return c.body(null, 405);
      });

      app.post("/mcp", async (c) => {
        // DNS rebinding: a web page must not reach this endpoint through the browser.
        // A request from another origin is refused before anything else is read.
        // In that attack the page's own name points here, so its Origin equals the Host:
        // `originOf` therefore first refuses a Host that is not one of our names.
        const own = originOf(c.req.url, svc);
        const origin = c.req.header("Origin");
        if (origin !== undefined && origin !== own) {
          return c.json({ error: "origin not allowed" }, 403);
        }
        const header = c.req.header("Authorization") ?? "";
        const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
        const record = oauthOf(svc).verifyToken(bearer);
        if (!record) {
          // RFC 9728 section 5.1: the challenge names the metadata URL.
          c.header(
            "WWW-Authenticate",
            `Bearer resource_metadata="${own}/.well-known/oauth-protected-resource/mcp", error="invalid_token"`,
          );
          return c.json({ error: "invalid or expired token" }, 401);
        }
        // The body is read only once the caller is known.
        // `handleMessage` checks the shape itself and answers in JSON-RPC's own words.
        const body = (await jsonBody<JsonRpcRequest>(c)) as JsonRpcRequest;
        const reply = mcpOf(svc).handleMessage(
          body,
          record,
          c.req.header("MCP-Protocol-Version"),
          {
            method: c.req.header("Mcp-Method"),
            name: c.req.header("Mcp-Name"),
          },
        );
        if (reply.wwwAuthenticate) {
          // A 403 names the metadata URL too, so a client can ask for the missing scope.
          const metadata = `${own}/.well-known/oauth-protected-resource/mcp`;
          c.header(
            "WWW-Authenticate",
            `${reply.wwwAuthenticate}, resource_metadata="${metadata}"`,
          );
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
