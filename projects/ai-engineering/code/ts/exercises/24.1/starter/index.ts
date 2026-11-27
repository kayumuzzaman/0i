/**
 * Exercise 24.1: MCP JSON-RPC 2.0 Error Handler (Warm-up).
 *
 * Implement strict JSON-RPC 2.0 request validation and standard error code dispatch.
 */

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
