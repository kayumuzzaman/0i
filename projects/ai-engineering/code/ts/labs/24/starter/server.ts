/**
 * Lab 24: MCP 2026-07-28 server and client (starter).
 *
 * Fill in: `_meta` validation, `server/discover`, `tools/list`, `tools/call`,
 * `resultType`, `isError`, and the -32602 / -32022 / -32601 error codes. The results
 * of `server/discover` and `tools/list` also carry the caching hints `ttlMs`
 * (milliseconds, 0 or more) and `cacheScope` ("public" or "private").
 * There is no initialize handshake in this revision.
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

export class KestrelMcpServer {
  handleRequest(req: McpRequest): McpResponse {
    // TODO: validate _meta, implement server/discover, tools/list, tools/call.
    return {
      jsonrpc: "2.0",
      id: req.id,
      error: { code: -32601, message: `Method not found: ${req.method}` },
    };
  }
}

export class KestrelMcpClient {
  constructor(
    public server: KestrelMcpServer,
    _version: string = MCP_VERSION,
  ) {}

  async sendRequest(
    _method: string,
    _params: Record<string, unknown> = {},
  ): Promise<McpResponse> {
    // TODO: attach _meta with protocolVersion, clientInfo and clientCapabilities.
    return {
      jsonrpc: "2.0",
      id: 1,
      error: { code: -32600, message: "Not implemented" },
    };
  }
}
