/**
 * Exercise 24.1 Solution: MCP JSON-RPC 2.0 Error Handler (Warm-up).
 */

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export class JsonRpcValidator {
  validate(raw: Record<string, unknown>): JsonRpcError | null {
    if (raw.jsonrpc !== "2.0") {
      return {
        code: -32600,
        message: "Invalid Request: 'jsonrpc' field must be '2.0'.",
      };
    }

    if (raw.id === undefined || raw.id === null) {
      return {
        code: -32600,
        message: "Invalid Request: 'id' field is required.",
      };
    }

    if (typeof raw.method !== "string" || !raw.method.trim()) {
      return {
        code: -32600,
        message: "Invalid Request: 'method' must be a non-empty string.",
      };
    }

    const knownPrefixes = ["initialize", "tools/", "resources/", "prompts/"];
    const isKnown = knownPrefixes.some((p) =>
      (raw.method as string).startsWith(p),
    );
    if (!isKnown) {
      return {
        code: -32601,
        message: `Method not found: '${raw.method}'.`,
      };
    }

    if (
      raw.params !== undefined &&
      (typeof raw.params !== "object" || raw.params === null)
    ) {
      return {
        code: -32602,
        message: "Invalid params: 'params' must be an object.",
      };
    }

    return null;
  }
}
