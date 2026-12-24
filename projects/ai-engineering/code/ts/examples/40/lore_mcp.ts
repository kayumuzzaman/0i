/**
 * Chapter 40 Example: Lore Model Context Protocol (MCP), OAuth & Ambient Services
 * Demonstrates MCP JSON-RPC protocol, OAuth scoped tokens, and ambient scheduled digests.
 */

export interface McpTool {
  name: string;
  description: string;
  requiredScope: string;
  execute: (args: Record<string, unknown>) => string;
}

/** What goes back over HTTP. Authorisation failures are HTTP statuses with a
 *  WWW-Authenticate challenge, not JSON-RPC errors. */
export interface McpResponse {
  status: 200 | 401 | 403;
  wwwAuthenticate?: string;
  body?: {
    jsonrpc: "2.0";
    id: number | string;
    result?: unknown;
    error?: { code: number; message: string };
  };
}

const RESOURCE_METADATA =
  "https://lore.example/.well-known/oauth-protected-resource";

export class LoreMcpService {
  private tools = new Map<string, McpTool>();
  private activeTokens = new Map<
    string,
    { clientId: string; scopes: string[] }
  >();

  registerTool(tool: McpTool): void {
    this.tools.set(tool.name, tool);
  }

  issueToken(clientId: string, scopes: string[]): string {
    const token = `mcp_tok_${clientId}_${Date.now()}`;
    this.activeTokens.set(token, { clientId, scopes });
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
      ? this.activeTokens.get(bearerToken)
      : undefined;
    if (!tokenRecord) {
      return {
        status: 401,
        wwwAuthenticate: `Bearer resource_metadata="${RESOURCE_METADATA}"`,
      };
    }
    const reply = (
      outcome:
        | { result: unknown }
        | { error: { code: number; message: string } },
    ): McpResponse => ({
      status: 200,
      body: { jsonrpc: "2.0", id: request.id, ...outcome },
    });

    if (request.method === "tools/list") {
      const toolList = Array.from(this.tools.values()).map((t) => ({
        name: t.name,
        description: t.description,
        requiredScope: t.requiredScope,
      }));
      return reply({ result: { tools: toolList } });
    }

    if (request.method === "tools/call") {
      const toolName = request.params?.name as string;
      const tool = this.tools.get(toolName);
      if (!tool) {
        // MCP reports an unknown tool as invalid params.
        return reply({ error: { code: -32602, message: "Unknown tool" } });
      }

      if (!tokenRecord.scopes.includes(tool.requiredScope)) {
        return {
          status: 403,
          wwwAuthenticate: `Bearer error="insufficient_scope", scope="${tool.requiredScope}"`,
        };
      }

      const output = tool.execute(
        (request.params?.arguments as Record<string, unknown>) ?? {},
      );
      return reply({ result: { content: [{ type: "text", text: output }] } });
    }

    return reply({ error: { code: -32601, message: "Method not supported" } });
  }

  triggerAmbientDigest(
    teamId: string,
    eventCount: number,
    _idempotencyKey: string,
  ): {
    digestId: string;
    summary: string;
    status: string;
  } {
    return {
      digestId: `digest_${teamId}_20261123`,
      summary: `Weekly Digest for Team ${teamId}: Processed ${eventCount} telemetry signals. 0 critical anomalies.`,
      status: "DRAFT_READY",
    };
  }
}

export function runDemo(): void {
  const service = new LoreMcpService();

  service.registerTool({
    name: "read_runbook",
    description: "Fetch operational runbook procedures",
    requiredScope: "tools:read",
    execute: (args) =>
      `Runbook content for '${args.service}' found: step 1, verify pods.`,
  });

  service.registerTool({
    name: "cordon_node",
    description: "Cordon Kubernetes worker node",
    requiredScope: "tools:admin",
    execute: (args) => `Node '${args.node}' cordoned successfully.`,
  });

  console.log("=== Lore Chapter 40: MCP Server, OAuth & Ambient Jobs ===");

  // Step 1: Issue token
  const token = service.issueToken("client-cursor-ide", ["tools:read"]);
  console.log(`[1] Issued Scoped OAuth Token for 'client-cursor-ide'`);
  console.log(`    Granted Scopes: [tools:read]\n`);

  // Step 2: Query tools/list
  console.log("[2] MCP JSON-RPC 'tools/list' Request:");
  const listRes = service.handleJsonRpc(
    { jsonrpc: "2.0", id: 1, method: "tools/list" },
    token,
  );
  const tools = (
    listRes.body?.result as
      | {
          tools: Array<{ name: string; requiredScope: string }>;
        }
      | undefined
  )?.tools;
  for (const t of tools ?? []) {
    console.log(`    - Tool: ${t.name} (Scope: ${t.requiredScope})`);
  }
  console.log();

  // Step 3: Call authorized tool
  console.log("[3] MCP JSON-RPC 'tools/call' for 'read_runbook' (Authorized):");
  const callRes = service.handleJsonRpc(
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "read_runbook", arguments: { service: "kafka" } },
    },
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
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "cordon_node", arguments: { node: "worker-04" } },
    },
    token,
  );
  console.log(
    `    HTTP ${unauthRes.status}, WWW-Authenticate: ${unauthRes.wwwAuthenticate}\n`,
  );

  // Step 5: Ambient Scheduled Digest
  console.log("[5] Cloud Scheduler Ambient Digest Trigger:");
  const digest = service.triggerAmbientDigest(
    "platform",
    42,
    "key_sched_20261123",
  );
  console.log(`    Digest ID: ${digest.digestId}`);
  console.log(`    Summary: ${digest.summary}`);
  console.log(`    Status: ${digest.status}\n`);

  console.log("Status: Protocol roundtrip and ambient job completed.");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runDemo();
}
