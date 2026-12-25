/**
 * Chapter 40 Example: Lore Model Context Protocol (MCP), OAuth & Ambient Services
 * Demonstrates MCP JSON-RPC protocol, OAuth scoped tokens, and ambient scheduled digests.
 *
 * Follows MCP revision 2026-07-28 in process. Left out: server/discover (Chapter 24)
 * and the comparison of the body with the MCP headers (capstone v3).
 */
import { createHash, randomBytes } from "node:crypto";

export const MCP_VERSION = "2026-07-28";
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  requiredScope: string;
  execute: (args: Record<string, unknown>) => string;
}

/** What goes back over HTTP. Authorisation failures are HTTP statuses with a
 *  WWW-Authenticate challenge, not JSON-RPC errors. */
export interface McpResponse {
  status: 200 | 400 | 401 | 403 | 404;
  wwwAuthenticate?: string;
  body?: {
    jsonrpc: "2.0";
    id: number | string;
    result?: unknown;
    error?: { code: number; message: string; data?: unknown };
  };
}

export interface AmbientDigest {
  digestId: string;
  summary: string;
  status: string;
}

const sha256 = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

const RESOURCE_METADATA =
  "https://lore.example/.well-known/oauth-protected-resource";

export class LoreMcpService {
  private tools = new Map<string, McpTool>();
  private digests = new Map<string, AmbientDigest>();
  /** Keyed by the SHA-256 of the token: a leaked store holds no usable token. */
  private activeTokens = new Map<
    string,
    { clientId: string; scopes: string[] }
  >();

  registerTool(tool: McpTool): void {
    this.tools.set(tool.name, tool);
  }

  issueToken(clientId: string, scopes: string[]): string {
    // 32 random bytes: nobody can guess the token from the client id or the time.
    const token = `mcp_tok_${randomBytes(32).toString("base64url")}`;
    this.activeTokens.set(sha256(token), { clientId, scopes });
    return token;
  }

  handleJsonRpc(
    request: {
      jsonrpc: "2.0";
      id: number | string;
      method: string;
      params?: Record<string, unknown>;
    },
    bearerToken?: string,
  ): McpResponse {
    const tokenRecord = bearerToken
      ? this.activeTokens.get(sha256(bearerToken))
      : undefined;
    if (!tokenRecord) {
      return {
        status: 401,
        wwwAuthenticate: `Bearer resource_metadata="${RESOURCE_METADATA}"`,
      };
    }
    const reply = (result: Record<string, unknown>): McpResponse => ({
      status: 200,
      body: {
        jsonrpc: "2.0",
        id: request.id,
        result: { resultType: "complete", ...result },
      },
    });
    const fail = (
      status: McpResponse["status"],
      error: { code: number; message: string; data?: unknown },
    ): McpResponse => ({
      status,
      body: { jsonrpc: "2.0", id: request.id, error },
    });

    // No handshake: every request states its version and its capabilities.
    const meta = (request.params?._meta ?? {}) as Record<string, unknown>;
    const version = meta[VERSION_KEY];
    if (typeof version !== "string" || !(CAPABILITIES_KEY in meta)) {
      return fail(400, { code: -32602, message: "Missing _meta fields" });
    }
    if (version !== MCP_VERSION) {
      return fail(400, {
        code: -32022,
        message: "Unsupported protocol version",
        data: { supported: [MCP_VERSION], requested: version },
      });
    }

    if (request.method === "tools/list") {
      const toolList = Array.from(this.tools.values()).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      }));
      // Clients may cache the list for five minutes, but not share it between tokens.
      return reply({ tools: toolList, ttlMs: 300_000, cacheScope: "private" });
    }

    if (request.method === "tools/call") {
      const toolName = String(request.params?.name ?? "");
      const tool = this.tools.get(toolName);
      if (!tool) {
        // MCP reports an unknown tool as invalid params.
        return fail(200, {
          code: -32602,
          message: `Unknown tool: ${toolName}`,
        });
      }

      if (!tokenRecord.scopes.includes(tool.requiredScope)) {
        return {
          status: 403,
          wwwAuthenticate: `Bearer error="insufficient_scope", scope="${tool.requiredScope}"`,
        };
      }

      const args = (request.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const text = tool.execute(args);
        return reply({ content: [{ type: "text", text }], isError: false });
      } catch (error) {
        // The tool ran and failed: a result the model can act on, not an error.
        const text = `Tool failed: ${(error as Error).message}`;
        return reply({ content: [{ type: "text", text }], isError: true });
      }
    }

    return fail(404, {
      code: -32601,
      message: `Method not found: ${request.method}`,
    });
  }

  /** A retry of the same scheduled run repeats its key and gets the stored digest. */
  triggerAmbientDigest(
    teamId: string,
    eventCount: number,
    idempotencyKey: string,
  ): AmbientDigest {
    // Every team may use the same key for the same hour, so the team is part of it.
    const lookup = JSON.stringify([teamId, idempotencyKey]);
    const stored = this.digests.get(lookup);
    if (stored) return stored;
    const digest = {
      digestId: `digest_${teamId}_${sha256(lookup).slice(0, 8)}`,
      summary: `Weekly Digest for Team ${teamId}: Processed ${eventCount} telemetry signals. 0 critical anomalies.`,
      status: "DRAFT_READY",
    };
    this.digests.set(lookup, digest);
    return digest;
  }
}

/** A request as a client sends it: the protocol fields travel in params._meta. */
export function mcpRequest(
  id: number,
  method: string,
  params: Record<string, unknown> = {},
) {
  const _meta = { [VERSION_KEY]: MCP_VERSION, [CAPABILITIES_KEY]: {} };
  return { jsonrpc: "2.0" as const, id, method, params: { ...params, _meta } };
}

export function runDemo(): void {
  const service = new LoreMcpService();

  service.registerTool({
    name: "read_runbook",
    description: "Fetch operational runbook procedures",
    inputSchema: {
      type: "object",
      properties: { service: { type: "string" } },
      required: ["service"],
    },
    requiredScope: "tools:read",
    execute: (args) =>
      `Runbook content for '${args.service}' found: step 1, verify pods.`,
  });

  service.registerTool({
    name: "cordon_node",
    description: "Cordon Kubernetes worker node",
    inputSchema: {
      type: "object",
      properties: { node: { type: "string" } },
      required: ["node"],
    },
    requiredScope: "tools:admin",
    execute: (args) => `Node '${args.node}' cordoned successfully.`,
  });

  console.log("=== Lore Chapter 40: MCP Server, OAuth & Ambient Jobs ===");

  // Step 1: Issue token
  const token = service.issueToken("client-cursor-ide", ["tools:read"]);
  console.log(`[1] Issued Scoped OAuth Token for 'client-cursor-ide'`);
  console.log(`    Token: ${token.slice(0, "mcp_tok_".length)}[random]`);
  console.log(`    Granted Scopes: [tools:read]\n`);

  // Step 2: Query tools/list
  console.log("[2] MCP JSON-RPC 'tools/list' Request:");
  const listRes = service.handleJsonRpc(mcpRequest(1, "tools/list"), token);
  const list = listRes.body?.result as {
    tools: Array<{ name: string; inputSchema: { required: string[] } }>;
    ttlMs: number;
    cacheScope: string;
  };
  for (const t of list.tools) {
    console.log(
      `    - Tool: ${t.name} (Arguments: ${t.inputSchema.required.join(", ")})`,
    );
  }
  console.log(
    `    Cache: ttlMs=${list.ttlMs}, cacheScope=${list.cacheScope}\n`,
  );

  // Step 3: Call authorized tool
  console.log("[3] MCP JSON-RPC 'tools/call' for 'read_runbook' (Authorized):");
  const callRes = service.handleJsonRpc(
    mcpRequest(2, "tools/call", {
      name: "read_runbook",
      arguments: { service: "kafka" },
    }),
    token,
  );
  const textOutput = (
    callRes.body?.result as { content: Array<{ text: string }> } | undefined
  )?.content[0].text;
  console.log(`    Result: ${textOutput}\n`);

  // Step 4: Call unauthorized tool
  console.log(
    "[4] MCP JSON-RPC 'tools/call' for 'cordon_node' (Unauthorized):",
  );
  const unauthRes = service.handleJsonRpc(
    mcpRequest(3, "tools/call", {
      name: "cordon_node",
      arguments: { node: "worker-04" },
    }),
    token,
  );
  console.log(
    `    HTTP ${unauthRes.status}, WWW-Authenticate: ${unauthRes.wwwAuthenticate}\n`,
  );

  // Step 5: Call a method that the server does not have
  console.log("[5] MCP JSON-RPC 'tools/delete' (Unknown Method):");
  const unknownRes = service.handleJsonRpc(
    mcpRequest(4, "tools/delete"),
    token,
  );
  const unknownError = unknownRes.body?.error;
  console.log(
    `    HTTP ${unknownRes.status}, error ${unknownError?.code}: ${unknownError?.message}\n`,
  );

  // Step 6: Ambient Scheduled Digest
  console.log("[6] Cloud Scheduler Ambient Digest Trigger:");
  const run = "weekly-digest:2026-11-23T08:00Z";
  const digest = service.triggerAmbientDigest("platform", 42, run);
  const retry = service.triggerAmbientDigest("platform", 42, run);
  console.log(`    Digest ID: ${digest.digestId}`);
  console.log(`    Summary: ${digest.summary}`);
  console.log(`    Status: ${digest.status}`);
  console.log(`    Retry returns the same digest: ${retry === digest}\n`);

  console.log("Status: Protocol roundtrip and ambient job completed.");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runDemo();
}
