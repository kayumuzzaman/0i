/**
 * Lab 24: MCP 2026-07-28 server and client (solution).
 *
 * Stateless: every request carries its version and capabilities in `_meta`.
 * In-process handler; a real deployment binds the same messages to stdio or
 * Streamable HTTP. There is no initialize handshake in this revision.
 */

export const MCP_VERSION = "2026-07-28";
export const SUPPORTED_VERSIONS: readonly string[] = [MCP_VERSION];

export interface McpRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export interface McpResponse {
  jsonrpc: "2.0";
  id: string | number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/** How long a client may reuse a list, and whether a shared cache may serve it to others. */
const CACHE_HINTS = { ttlMs: 300_000, cacheScope: "public" };

export class KestrelMcpServer {
  private serverInfo = { name: "kestrel-mcp-server", version: "1.0.0" };

  private tools = [
    {
      name: "kestrel_get_incident",
      description: "Lookup Kestrel incident details by ID",
      inputSchema: {
        type: "object",
        properties: { incident_id: { type: "string" } },
        required: ["incident_id"],
      },
    },
    {
      name: "kestrel_escalate_incident",
      description: "Escalate incident priority to P1",
      inputSchema: {
        type: "object",
        properties: {
          incident_id: { type: "string" },
          reason: { type: "string" },
        },
        required: ["incident_id", "reason"],
      },
    },
  ];

  private error(
    id: string | number,
    code: number,
    message: string,
    data?: unknown,
  ): McpResponse {
    return {
      jsonrpc: "2.0",
      id,
      error: { code, message, ...(data === undefined ? {} : { data }) },
    };
  }

  handleRequest(req: McpRequest): McpResponse {
    const meta = (req.params?._meta ?? {}) as Record<string, unknown>;
    const version = meta["io.modelcontextprotocol/protocolVersion"];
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
          capabilities: { tools: {} },
          _meta: { "io.modelcontextprotocol/serverInfo": this.serverInfo },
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
      const name = (req.params?.name as string) ?? "";
      const args = (req.params?.arguments as Record<string, unknown>) ?? {};

      const tool = this.tools.find((t) => t.name === name);
      if (!tool) {
        return this.error(req.id, -32602, `Unknown tool: ${name}`);
      }
      const missing = tool.inputSchema.required.find(
        (key) => typeof args[key] !== "string" || args[key] === "",
      );
      if (missing) {
        return {
          jsonrpc: "2.0",
          id: req.id,
          result: {
            resultType: "complete",
            content: [
              {
                type: "text",
                text: `Invalid arguments: ${missing} is required`,
              },
            ],
            isError: true,
          },
        };
      }

      const payload =
        name === "kestrel_get_incident"
          ? {
              id: args.incident_id,
              title: "High API error rate on auth service",
              severity: "P2",
              status: "investigating",
            }
          : {
              id: args.incident_id,
              severity: "P1",
              status: "escalated",
              escalationReason: args.reason,
              oncallNotified: true,
            };
      return {
        jsonrpc: "2.0",
        id: req.id,
        result: {
          resultType: "complete",
          content: [{ type: "text", text: JSON.stringify(payload) }],
          isError: false,
        },
      };
    }

    return this.error(req.id, -32601, `Method not found: ${req.method}`);
  }
}

export class KestrelMcpClient {
  private messageId = 1;

  constructor(
    public server: KestrelMcpServer,
    private version: string = MCP_VERSION,
  ) {}

  async sendRequest(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<McpResponse> {
    const req: McpRequest = {
      jsonrpc: "2.0",
      id: this.messageId++,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": this.version,
          "io.modelcontextprotocol/clientInfo": {
            name: "kestrel-tests",
            version: "1.0.0",
          },
          "io.modelcontextprotocol/clientCapabilities": {},
          ...((params._meta as Record<string, unknown>) ?? {}),
        },
      },
    };
    return this.server.handleRequest(req);
  }
}
