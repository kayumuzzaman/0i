/**
 * Exercise 40.2 Solution: JSON-RPC MCP Protocol Tool Dispatcher
 *
 * The dispatcher answers with an HTTP status and a JSON-RPC body, because MCP
 * over HTTP uses both. The check of params._meta is the subject of Lab 24.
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
  private routes = new Map<string, ToolRoute>();

  register(route: ToolRoute): void {
    this.routes.set(route.name, route);
  }

  dispatch(request: {
    jsonrpc: string;
    id?: unknown;
    method?: unknown;
    params?: unknown;
  }): DispatchResult {
    const id = request.id ?? null;
    const ok = (result: unknown): DispatchResult => ({
      status: 200,
      body: { jsonrpc: "2.0", id, result },
    });
    const fail = (
      status: DispatchResult["status"],
      code: number,
      message: string,
    ): DispatchResult => ({
      status,
      body: { jsonrpc: "2.0", id, error: { code, message } },
    });

    if (request.jsonrpc !== "2.0" || typeof request.method !== "string") {
      return fail(400, -32600, "Invalid JSON-RPC request");
    }

    if (request.method === "tools/list") {
      const tools = Array.from(this.routes.values()).map((r) => ({
        name: r.name,
        description: r.description,
        inputSchema: r.inputSchema,
      }));
      return ok({
        resultType: "complete",
        tools,
        ttlMs: 300_000,
        cacheScope: "private",
      });
    }

    if (request.method === "tools/call") {
      const params = (request.params as Record<string, unknown>) ?? {};
      const toolName = String(params.name ?? "");
      const route = this.routes.get(toolName);
      // The method exists; the tool name in its params is wrong.
      if (!route) return fail(200, -32602, `Unknown tool: ${toolName}`);

      try {
        const text = route.handler(
          (params.arguments as Record<string, unknown>) ?? {},
        );
        return ok({
          resultType: "complete",
          content: [{ type: "text", text }],
          isError: false,
        });
      } catch (err: unknown) {
        // The call reached the tool, so the model gets a result it can act on.
        const reason = err instanceof Error ? err.message : String(err);
        return ok({
          resultType: "complete",
          content: [{ type: "text", text: `Tool failed: ${reason}` }],
          isError: true,
        });
      }
    }

    return fail(404, -32601, `Method not found: ${request.method}`);
  }
}
