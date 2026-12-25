/**
 * Exercise 24.1 Solution: MCP JSON-RPC 2.0 Error Handler (Warm-up).
 *
 * Revision 2026-07-28 has no handshake: every request states its version and the client's
 * capabilities in `params._meta`. `server/discover` is a normal method, and `initialize`
 * is an unknown one.
 */

export const PROTOCOL_VERSION = "2026-07-28";
export const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
export const CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities";

/** The methods that this server has. */
export const METHODS = [
  "server/discover",
  "tools/list",
  "tools/call",
  "resources/list",
  "resources/read",
  "prompts/list",
  "prompts/get",
];

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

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

    if (!METHODS.includes(raw.method)) {
      const error: JsonRpcError = {
        code: -32601,
        message: `Method not found: '${raw.method}'.`,
      };
      // An old client cannot go on by itself, so tell it which version we speak.
      if (raw.method === "initialize") {
        error.data = { supported: [PROTOCOL_VERSION] };
      }
      return error;
    }

    if (raw.params !== undefined && !isObject(raw.params)) {
      return {
        code: -32602,
        message: "Invalid params: 'params' must be an object.",
      };
    }

    const meta = raw.params?._meta;
    if (
      !isObject(meta) ||
      typeof meta[VERSION_KEY] !== "string" ||
      !isObject(meta[CAPABILITIES_KEY])
    ) {
      return {
        code: -32602,
        message: "Invalid params: missing required _meta fields.",
      };
    }

    return null;
  }
}
