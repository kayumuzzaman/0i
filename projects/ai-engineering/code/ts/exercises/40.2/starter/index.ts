/**
 * Exercise 40.2 Starter: JSON-RPC MCP Protocol Tool Dispatcher
 *
 * Answer with an HTTP status and a JSON-RPC body:
 *   malformed envelope   400, error -32600
 *   unknown method       404, error -32601
 *   unknown tool         200, error -32602
 *   tool that throws     200, a result with isError: true and the reason as text
 *   everything else      200, a result
 *
 * Every result carries resultType "complete". A tools/list result also carries
 * ttlMs and cacheScope ("public" or "private"), and each tool its inputSchema.
 */

export interface ToolRoute {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => string;
}

export interface DispatchResult {
  status: 200 | 400 | 404;
  body: {
    jsonrpc: "2.0";
    id: unknown;
    result?: unknown;
    error?: { code: number; message: string };
  };
}

export class McpDispatcher {
  register(_route: ToolRoute): void {
    // TODO: Register route
  }

  dispatch(_request: {
    jsonrpc: string;
    id?: unknown;
    method?: unknown;
    params?: unknown;
  }): DispatchResult {
    // TODO: Handle JSON-RPC 2.0 protocol dispatching
    return {
      status: 400,
      body: {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Not implemented" },
      },
    };
  }
}
