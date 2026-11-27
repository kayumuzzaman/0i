/**
 * Lab 40 Starter: Model Context Protocol (MCP) Server with OAuth & Ambient Gateway
 * Complete the TODO sections to pass all checkpoints.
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
    // TODO: Validate secret and issue scoped Bearer token
    return "";
  }

  registerTool(_tool: McpToolDeclaration): void {
    // TODO: Register tool
  }

  handleJsonRpc(
    _request: {
      jsonrpc: "2.0";
      id: number | string;
      method: string;
      params?: Record<string, unknown>;
    },
    _bearerToken?: string,
    _nowSeconds = Math.floor(Date.now() / 1000),
  ): {
    jsonrpc: "2.0";
    id: number | string;
    result?: unknown;
    error?: { code: number; message: string };
  } {
    // TODO: Handle tools/list and tools/call with scope checks
    return {
      jsonrpc: "2.0",
      id: 0,
      error: { code: -32601, message: "Not implemented" },
    };
  }

  transcribeVoiceAudio(_audioBase64: string): {
    text: string;
    confidence: number;
  } {
    // TODO: Transcribe voice audio
    return { text: "", confidence: 0 };
  }

  generateAmbientDigest(
    _teamId: string,
    _events: AmbientIncidentEvent[],
    _idempotencyKey: string,
  ): { digestId: string; summary: string; isCached: boolean } {
    // TODO: Generate ambient digest with idempotency
    return { digestId: "", summary: "", isCached: false };
  }
}
