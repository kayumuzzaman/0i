/**
 * Exercise 40.2 Solution: JSON-RPC MCP Protocol Tool Dispatcher
 */

export interface ToolRoute {
  name: string;
  description: string;
  handler: (args: Record<string, unknown>) => string;
}

export class McpDispatcher {
  private routes = new Map<string, ToolRoute>();

  register(route: ToolRoute): void {
    this.routes.set(route.name, route);
  }

  dispatch(request: {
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
    const id = request.id ?? null;

    if (request.jsonrpc !== "2.0" || typeof request.method !== "string") {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32600, message: "Invalid JSON-RPC request" },
      };
    }

    if (request.method === "tools/list") {
      const list = Array.from(this.routes.values()).map((r) => ({
        name: r.name,
        description: r.description,
      }));
      return { jsonrpc: "2.0", id, result: { tools: list } };
    }

    if (request.method === "tools/call") {
      const params = (request.params as Record<string, unknown>) ?? {};
      const toolName = params.name as string;
      const route = this.routes.get(toolName);

      if (!route) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Tool not found: ${toolName}` },
        };
      }

      try {
        const toolArgs = (params.arguments as Record<string, unknown>) ?? {};
        const text = route.handler(toolArgs);
        return {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text }] },
        };
      } catch (err: unknown) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32000, message: String(err) },
        };
      }
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: "Method not found" },
    };
  }
}
