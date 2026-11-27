/**
 * Exercise 40.2 Starter: JSON-RPC MCP Protocol Tool Dispatcher
 */

export interface ToolRoute {
  name: string;
  description: string;
  handler: (args: Record<string, unknown>) => string;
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
  }): {
    jsonrpc: "2.0";
    id: unknown;
    result?: unknown;
    error?: { code: number; message: string };
  } {
    // TODO: Handle JSON-RPC 2.0 protocol dispatching
    return {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Not implemented" },
    };
  }
}
