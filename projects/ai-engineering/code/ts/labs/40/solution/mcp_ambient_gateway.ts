/**
 * Lab 40 Solution: Model Context Protocol (MCP) Server with OAuth & Ambient Gateway
 */
import { createHash, randomBytes } from "node:crypto";
import { liveProvider } from "../../../shared/live/index.ts";

const sha256 = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

const CHALLENGE =
  'resource_metadata="https://lore.example/.well-known/oauth-protected-resource"';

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
  private clients = new Map<
    string,
    { secretHash: string; allowedScopes: string[] }
  >();
  /** Keyed by the SHA-256 of the token: a leaked store holds no usable token. */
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
    this.clients.set(clientId, {
      secretHash: sha256(clientSecret),
      allowedScopes,
    });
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

    if (sha256(clientSecret) !== client.secretHash)
      throw new Error("Invalid credentials");

    const scopes = requestedScope.split(" ").filter(Boolean);
    if (!scopes.every((s) => client.allowedScopes.includes(s))) {
      throw new Error(`Unauthorized scope request: ${requestedScope}`);
    }

    // 32 random bytes. A hash of the client id and the time can be guessed.
    const token = `mcp_access_${randomBytes(32).toString("base64url")}`;
    this.activeTokens.set(sha256(token), {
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
      jsonrpc: string;
      id: number | string;
      method: string;
      params?: Record<string, unknown>;
    },
    bearerToken?: string,
    nowSeconds = Math.floor(Date.now() / 1000),
  ): McpGatewayResponse {
    // The transport checks the token before anyone reads the message.
    if (!bearerToken) {
      return { status: 401, wwwAuthenticate: `Bearer ${CHALLENGE}` };
    }
    const record = this.activeTokens.get(sha256(bearerToken));
    if (!record || nowSeconds >= record.expiresAt) {
      return {
        status: 401,
        wwwAuthenticate: `Bearer error="invalid_token", ${CHALLENGE}`,
      };
    }

    const ok = (result: Record<string, unknown>): McpGatewayResponse => ({
      status: 200,
      body: {
        jsonrpc: "2.0",
        id: request.id,
        result: { resultType: "complete", ...result },
      },
    });
    const fail = (
      status: McpGatewayResponse["status"],
      code: number,
      message: string,
    ): McpGatewayResponse => ({
      status,
      body: { jsonrpc: "2.0", id: request.id, error: { code, message } },
    });

    if (request.jsonrpc !== "2.0" || typeof request.method !== "string") {
      return fail(400, -32600, "Invalid JSON-RPC request");
    }

    if (request.method === "tools/list") {
      const tools = Array.from(this.tools.values()).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      }));
      return ok({ tools, ttlMs: 300_000, cacheScope: "private" });
    }

    if (request.method === "tools/call") {
      const toolName = String(request.params?.name ?? "");
      const tool = this.tools.get(toolName);
      if (!tool) return fail(200, -32602, `Unknown tool: ${toolName}`);

      if (tool.requiredScope && !record.scopes.includes(tool.requiredScope)) {
        return {
          status: 403,
          wwwAuthenticate: `Bearer error="insufficient_scope", scope="${tool.requiredScope}", ${CHALLENGE}`,
        };
      }

      const args = (request.params?.arguments as Record<string, unknown>) ?? {};
      try {
        const text = tool.handler(args);
        return ok({ content: [{ type: "text", text }], isError: false });
      } catch (error) {
        // The tool ran and failed: a result the model can act on, not an error.
        const text = `Tool failed: ${(error as Error).message}`;
        return ok({ content: [{ type: "text", text }], isError: true });
      }
    }

    return fail(404, -32601, `Method not found: ${request.method}`);
  }

  transcribeVoiceAudio(audioBase64: string): {
    text: string;
    confidence: number;
  } {
    // A stand-in for a speech model: any audio gives the same recorded sentence.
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
    // Every team may use the same key for the same hour, so the team is part of it.
    const lookup = JSON.stringify([teamId, idempotencyKey]);
    const cached = this.ambientStore.get(lookup);
    if (cached) {
      return {
        digestId: cached.digestId,
        summary: cached.summary,
        isCached: true,
      };
    }

    const digestId = `digest_${teamId}_${sha256(lookup).slice(0, 10)}`;
    const highSev = events.filter(
      (e) => e.severity === "HIGH" || e.severity === "CRITICAL",
    );
    let summary = `Team ${teamId} Ambient Digest: ${events.length} events processed, ${highSev.length} critical issues noted.`;
    const live = liveProvider();
    if (live) {
      // LIVE=1: a local model writes the digest (shared/live). The key, the cache
      // and the counts above stay the lab's own.
      summary = live.chatSync([
        {
          role: "system",
          content: `Write a three-sentence digest of these incident events for team ${teamId}. ${highSev.length} of them are HIGH or CRITICAL.`,
        },
        {
          role: "user",
          content: events.map((e) => JSON.stringify(e)).join("\n"),
        },
      ]).text;
    }

    this.ambientStore.set(lookup, { digestId, summary });
    return { digestId, summary, isCached: false };
  }
}
