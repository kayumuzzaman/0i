/**
 * Lab 40 Starter: Model Context Protocol (MCP) Server with OAuth & Ambient Gateway
 * Complete the TODO sections to pass all checkpoints.
 *
 * handleJsonRpc answers with an HTTP status, as MCP does:
 *   no token, unknown token, expired token   401 and wwwAuthenticate
 *   malformed envelope                       400, error -32600
 *   unknown method                           404, error -32601
 *   unknown tool                             200, error -32602
 *   token without the scope of the tool      403 and wwwAuthenticate with
 *                                            error="insufficient_scope" and scope
 *   tool that throws                         200, a result with isError: true
 *   everything else                          200, a result
 * Every result carries resultType "complete"; tools/list also ttlMs and
 * cacheScope. The check of params._meta is the subject of Lab 24.
 */

export interface McpToolDeclaration {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  requiredScope?: string;
  handler: (args: Record<string, unknown>) => string;
}

export interface AmbientIncidentEvent {
  source: string;
  severity: "LOW" | "HIGH" | "CRITICAL";
  message: string;
}

/** What goes back over HTTP. A refused token is a status with a WWW-Authenticate
 *  challenge; everything after that is a JSON-RPC body. */
export interface McpGatewayResponse {
  status: 200 | 400 | 401 | 403 | 404;
  wwwAuthenticate?: string;
  body?: {
    jsonrpc: "2.0";
    id: number | string;
    result?: unknown;
    error?: { code: number; message: string };
  };
}

export class McpAmbientGateway {
  registerClient(
    _clientId: string,
    _clientSecret: string,
    _allowedScopes: string[],
  ): void {
    // TODO: Register client credentials
  }

  issueToken(
    _clientId: string,
    _clientSecret: string,
    _requestedScope: string,
    _ttlSeconds = 3600,
    _nowSeconds = Math.floor(Date.now() / 1000),
  ): string {
    // TODO: Throw "Invalid credentials" for a wrong secret and "Unauthorized scope"
    // for a scope the client may not have. Then issue a token made of 32 random
    // bytes (randomBytes) and store only its SHA-256 hash.
    return "";
  }

  registerTool(_tool: McpToolDeclaration): void {
    // TODO: Register tool
  }

  handleJsonRpc(
    _request: {
      jsonrpc: string;
      id: number | string;
      method: string;
      params?: Record<string, unknown>;
    },
    _bearerToken?: string,
    _nowSeconds = Math.floor(Date.now() / 1000),
  ): McpGatewayResponse {
    // TODO: Check the token, then handle tools/list and tools/call
    return {
      status: 400,
      body: {
        jsonrpc: "2.0",
        id: 0,
        error: { code: -32600, message: "Not implemented" },
      },
    };
  }

  transcribeVoiceAudio(_audioBase64: string): {
    text: string;
    confidence: number;
  } {
    // TODO: A stand-in for a speech model. Throw on an empty payload; for any other
    // return the text "Cluster auth-service P99 latency degraded following canary
    // rollout." with a confidence of 0.96.
    return { text: "", confidence: 0 };
  }

  generateAmbientDigest(
    _teamId: string,
    _events: AmbientIncidentEvent[],
    _idempotencyKey: string,
  ): { digestId: string; summary: string; isCached: boolean } {
    // TODO: Summarise as "Team <id> Ambient Digest: <n> events processed, <m> critical
    // issues noted.", where HIGH and CRITICAL count as critical. A second call with the
    // same team and key returns the stored digest with isCached: true.
    return { digestId: "", summary: "", isCached: false };
  }
}
