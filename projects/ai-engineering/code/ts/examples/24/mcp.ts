/**
 * Chapter 24 Example: MCP 2026-07-28 — stateless, per-request versioning.
 *
 * Teaching stand-in: this is an in-process JSON-RPC handler so the wire shape can
 * be inspected offline. A real deployment binds these same messages to stdio or
 * Streamable HTTP; no transport is opened here. In 2026-07-28 there is no
 * `initialize` handshake: every request carries its version in `_meta`.
 */

export const MCP_VERSION = "2026-07-28";
export const SUPPORTED_VERSIONS: readonly string[] = [MCP_VERSION];

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/** How long a client may reuse a list, and whether a shared cache may serve it to others. */
const CACHE_HINTS = { ttlMs: 300_000, cacheScope: "public" };

export class McpServer {
  private serverInfo = { name: "kestrel-incident-server", version: "1.0.0" };

  private tools = [
    {
      name: "search_incidents",
      description: "Search active incidents by service or severity",
      inputSchema: {
        type: "object",
        properties: { service: { type: "string" } },
        required: ["service"],
      },
    },
  ];

  private error(
    id: string | number,
    code: number,
    message: string,
    data?: unknown,
  ): JsonRpcResponse {
    return {
      jsonrpc: "2.0",
      id,
      error: { code, message, ...(data === undefined ? {} : { data }) },
    };
  }

  public handleMessage(req: JsonRpcRequest): JsonRpcResponse {
    const meta = (req.params?._meta ?? {}) as Record<string, unknown>;
    const version = meta["io.modelcontextprotocol/protocolVersion"];

    // Required per-request fields: a request without them is malformed (-32602).
    if (
      typeof version !== "string" ||
      !("io.modelcontextprotocol/clientCapabilities" in meta)
    ) {
      return this.error(
        req.id,
        -32602,
        "Invalid params: missing required _meta fields",
      );
    }
    if (!SUPPORTED_VERSIONS.includes(version)) {
      return this.error(req.id, -32022, "Unsupported protocol version", {
        supported: [...SUPPORTED_VERSIONS],
        requested: version,
      });
    }

    if (req.method === "server/discover") {
      return {
        jsonrpc: "2.0",
        id: req.id,
        result: {
          resultType: "complete",
          supportedVersions: [...SUPPORTED_VERSIONS],
          capabilities: { tools: { listChanged: false } },
          _meta: { "io.modelcontextprotocol/serverInfo": this.serverInfo },
          instructions: "Query incidents through search_incidents.",
          ...CACHE_HINTS,
        },
      };
    }

    if (req.method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id: req.id,
        result: {
          resultType: "complete",
          tools: this.tools,
          ...CACHE_HINTS,
        },
      };
    }

    if (req.method === "tools/call") {
      const toolName = (req.params?.name as string) ?? "";
      const args = (req.params?.arguments as Record<string, unknown>) ?? {};

      // An unknown tool is a protocol error, not a JSON-RPC method error.
      if (!this.tools.some((t) => t.name === toolName)) {
        return this.error(req.id, -32602, `Unknown tool: ${toolName}`);
      }

      // A failed tool execution is a successful JSON-RPC result with isError.
      if (typeof args.service !== "string") {
        return {
          jsonrpc: "2.0",
          id: req.id,
          result: {
            resultType: "complete",
            content: [
              { type: "text", text: "Invalid arguments: service is required" },
            ],
            isError: true,
          },
        };
      }

      return {
        jsonrpc: "2.0",
        id: req.id,
        result: {
          resultType: "complete",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                service: args.service,
                activeIncidents: 2,
                status: "elevated_error_rates",
              }),
            },
          ],
          isError: false,
        },
      };
    }

    return this.error(req.id, -32601, `Method not found: ${req.method}`);
  }
}

export class McpClient {
  constructor(
    private server: McpServer,
    private version: string = MCP_VERSION,
  ) {}

  public request(
    method: string,
    params: Record<string, unknown> = {},
    id: string | number = 1,
  ): JsonRpcResponse {
    const req: JsonRpcRequest = {
      jsonrpc: "2.0",
      id,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": this.version,
          "io.modelcontextprotocol/clientInfo": {
            name: "kestrel-agent",
            version: "2.0",
          },
          "io.modelcontextprotocol/clientCapabilities": {},
          ...((params._meta as Record<string, unknown>) ?? {}),
        },
      },
    };
    return this.server.handleMessage(req);
  }
}

export function runMcpDemo(): void {
  const server = new McpServer();
  const client = new McpClient(server);

  console.log("=== 1. Discovery (server/discover; no initialize) ===");
  console.log(
    `Discovered: ${JSON.stringify(client.request("server/discover", {}, 1).result)}`,
  );

  console.log("\n=== 2. Tool Discovery (tools/list) ===");
  console.log(
    `Discovered tools: ${JSON.stringify(client.request("tools/list", {}, 2).result)}`,
  );

  console.log("\n=== 3. Tool Invocation (tools/call) ===");
  console.log(
    `Tool result: ${JSON.stringify(client.request("tools/call", { name: "search_incidents", arguments: { service: "auth-gateway" } }, 3).result)}`,
  );

  console.log("\n=== 4. Unknown Tool (protocol error -32602) ===");
  const unknown = client.request(
    "tools/call",
    { name: "drop_tables", arguments: {} },
    4,
  );
  console.log(`Error code: ${unknown.error?.code}`);
  console.log(`Error message: ${unknown.error?.message}`);

  console.log("\n=== 5. Tool Execution Error (isError: true) ===");
  const execError = client.request(
    "tools/call",
    { name: "search_incidents", arguments: {} },
    5,
  );
  console.log(
    `isError: ${(execError.result as { isError?: boolean }).isError}`,
  );

  console.log("\n=== 6. Unsupported Version (-32022) ===");
  const oldClient = new McpClient(server, "1900-01-01");
  const versionError = oldClient.request("tools/list", {}, 6);
  const versionErrorData: { code?: number; data?: unknown } =
    versionError.error ?? {};
  console.log(`Error code: ${versionErrorData.code}`);
  const supported =
    (versionErrorData.data as { supported?: string[] } | undefined)
      ?.supported ?? [];
  console.log(`Supported: ${JSON.stringify(supported)}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runMcpDemo();
}
