/**
 * Exercise 24.1: MCP JSON-RPC 2.0 Error Handler (Warm-up).
 *
 * Check a request to a server that speaks only MCP revision 2026-07-28, in this order:
 * 1. -32600: `jsonrpc` is not "2.0", `id` is missing or null, or `method` is not a
 *    non-empty string.
 * 2. -32601: the method is not in METHODS. `initialize` belongs to older revisions. Its
 *    error also has `data: { supported: [PROTOCOL_VERSION] }`, because an old client
 *    has no other way to learn the version.
 * 3. -32602: `params` is not an object, or `params._meta` does not have the version (a
 *    string) and the client capabilities (an object). The keys are below.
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

export class JsonRpcValidator {
  /**
   * Validate incoming JSON-RPC 2.0 request.
   * Returns null if valid, or a JsonRpcError object if invalid.
   */
  validate(_raw: Record<string, unknown>): JsonRpcError | null {
    // TODO: implement validation
    return null;
  }
}
