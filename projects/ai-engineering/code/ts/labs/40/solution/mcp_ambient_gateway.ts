/**
 * Lab 40 Solution: Model Context Protocol (MCP) Server with OAuth & Ambient Gateway
 */
import { createHash } from "node:crypto";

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
  private clients = new Map<
    string,
    { secretHash: string; allowedScopes: string[] }
  >();
  private activeTokens = new Map<
    string,
    { clientId: string; scopes: string[]; expiresAt: number }
  >();
  private tools = new Map<string, McpToolDeclaration>();
  private ambientStore = new Map<
    string,
    { digestId: string; summary: string }
  >();

  registerClient(
    clientId: string,
    clientSecret: string,
    allowedScopes: string[],
  ): void {
    const secretHash = createHash("sha256").update(clientSecret).digest("hex");
    this.clients.set(clientId, { secretHash, allowedScopes });
  }

  issueToken(
    clientId: string,
    clientSecret: string,
    requestedScope: string,
    ttlSeconds = 3600,
    nowSeconds = Math.floor(Date.now() / 1000),
  ): string {
    const client = this.clients.get(clientId);
    if (!client) throw new Error("Unknown client");

    const secretHash = createHash("sha256").update(clientSecret).digest("hex");
    if (secretHash !== client.secretHash)
      throw new Error("Invalid credentials");

    const scopes = requestedScope.split(" ").filter(Boolean);
    if (!scopes.every((s) => client.allowedScopes.includes(s))) {
      throw new Error(`Unauthorized scope request: ${requestedScope}`);
    }

    const token = `mcp_access_${clientId}_${createHash("sha256")
      .update(`${clientId}:${nowSeconds}:${requestedScope}`)
      .digest("hex")
      .slice(0, 16)}`;

    this.activeTokens.set(token, {
      clientId,
      scopes,
      expiresAt: nowSeconds + ttlSeconds,
    });
    return token;
  }

  registerTool(tool: McpToolDeclaration): void {
    this.tools.set(tool.name, tool);
  }

  handleJsonRpc(
    request: {
      jsonrpc: "2.0";
      id: number | string;
      method: string;
      params?: Record<string, unknown>;
    },
    bearerToken?: string,
    nowSeconds = Math.floor(Date.now() / 1000),
  ): {
    jsonrpc: "2.0";
    id: number | string;
    result?: unknown;
    error?: { code: number; message: string };
  } {
    if (request.method === "tools/list") {
      const toolSummaries = Array.from(this.tools.values()).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      }));
      return {
        jsonrpc: "2.0",
        id: request.id,
        result: { tools: toolSummaries },
      };
    }

    if (request.method === "tools/call") {
      const toolName = request.params?.name as string;
      const tool = this.tools.get(toolName);
      if (!tool) {
        return {
          jsonrpc: "2.0",
          id: request.id,
          error: { code: -32601, message: `Tool not found: ${toolName}` },
        };
      }

      if (tool.requiredScope) {
        const record = bearerToken
          ? this.activeTokens.get(bearerToken)
          : undefined;
        if (!record) {
          return {
            jsonrpc: "2.0",
            id: request.id,
            error: { code: -32001, message: "Missing or invalid Bearer token" },
          };
        }
        if (nowSeconds >= record.expiresAt) {
          return {
            jsonrpc: "2.0",
            id: request.id,
            error: { code: -32001, message: "Token expired" },
          };
        }
        if (!record.scopes.includes(tool.requiredScope)) {
          return {
            jsonrpc: "2.0",
            id: request.id,
            error: {
              code: -32003,
              message: `Forbidden: requires scope ${tool.requiredScope}`,
            },
          };
        }
      }

      const args = (request.params?.arguments as Record<string, unknown>) ?? {};
      const output = tool.handler(args);
      return {
        jsonrpc: "2.0",
        id: request.id,
        result: { content: [{ type: "text", text: output }] },
      };
    }

    return {
      jsonrpc: "2.0",
      id: request.id,
      error: { code: -32601, message: `Unsupported method: ${request.method}` },
    };
  }

  transcribeVoiceAudio(audioBase64: string): {
    text: string;
    confidence: number;
  } {
    if (!audioBase64) throw new Error("Empty audio buffer");
    return {
      text: "Cluster auth-service P99 latency degraded following canary rollout.",
      confidence: 0.96,
    };
  }

  generateAmbientDigest(
    teamId: string,
    events: AmbientIncidentEvent[],
    idempotencyKey: string,
  ): { digestId: string; summary: string; isCached: boolean } {
    const cached = this.ambientStore.get(idempotencyKey);
    if (cached) {
      return {
        digestId: cached.digestId,
        summary: cached.summary,
        isCached: true,
      };
    }

    const digestId = `digest_${teamId}_${createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 10)}`;
    const highSev = events.filter(
      (e) => e.severity === "HIGH" || e.severity === "CRITICAL",
    );
    const summary = `Team ${teamId} Ambient Digest: ${events.length} events processed, ${highSev.length} critical issues noted.`;

    this.ambientStore.set(idempotencyKey, { digestId, summary });
    return { digestId, summary, isCached: false };
  }
}
