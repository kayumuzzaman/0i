/**
 * Chapter 40 example: the checks of Lore's MCP endpoint, in the order v3 runs them, and
 * v4's idempotent ambient digest.
 *
 * 1. Tokens: 32 random bytes handed out once; only their SHA-256 is stored.
 * 2. One POST to /mcp: token, JSON-RPC shape, _meta, the mirrored headers, the version,
 *    then the method; a tool's scope, an unknown tool and a failing tool.
 * 3. A digest keyed by (tenant, groups, key): a retry returns the stored digest.
 *
 * No HTTP server, no SDK and no model: each request is a plain object handed to a
 * function, so the order of the checks is visible. The capstone's v3 and v4 do the same
 * behind Hono or FastAPI. Run: node examples/40/lore_mcp.ts
 */
import { createHash, randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const VERSION = "2026-07-28";
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const CAPS_KEY = "io.modelcontextprotocol/clientCapabilities";

// #region tokens
interface TokenRecord {
  client: string;
  tenantId: string;
  scopes: string[];
  expiresAt: number;
}

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

/** The store holds hashes. A copy of it gives an attacker no token that works. */
export class TokenStore {
  readonly byHash = new Map<string, TokenRecord>();

  issue(record: TokenRecord): string {
    const token = `mcp_${randomBytes(32).toString("base64url")}`;
    this.byHash.set(sha256(token), record);
    return token;
  }

  verify(token: string, now: number): TokenRecord | null {
    const record = this.byHash.get(sha256(token));
    return record && now < record.expiresAt ? record : null;
  }
}
// #endregion tokens

// #region endpoint
export interface HttpRequest {
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export interface HttpReply {
  status: number;
  wwwAuthenticate?: string;
  body?: Record<string, unknown>;
}

interface Tool {
  scope: string;
  run: (args: Record<string, unknown>, who: TokenRecord) => unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** One POST to /mcp. Each check that fails ends the request with its own answer. */
export function handle(
  req: HttpRequest,
  tokens: TokenStore,
  tools: Record<string, Tool>,
  now: number,
): HttpReply {
  const id = req.body.id ?? null;
  const fail = (status: number, code: number, message: string): HttpReply => ({
    status,
    body: { jsonrpc: "2.0", id, error: { code, message } },
  });
  const ok = (result: Record<string, unknown>): HttpReply => ({
    status: 200,
    body: { jsonrpc: "2.0", id, result: { resultType: "complete", ...result } },
  });

  // 1. Who is asking: an HTTP answer, not a JSON-RPC one.
  const bearer = (req.headers.Authorization ?? "").replace(/^Bearer /, "");
  const who = tokens.verify(bearer, now);
  if (!who) {
    return {
      status: 401,
      wwwAuthenticate:
        'Bearer resource_metadata="https://lore.example/.well-known/oauth-protected-resource/mcp", error="invalid_token"',
    };
  }
  // 2. A JSON-RPC request at all.
  const { method, params } = req.body;
  if (req.body.jsonrpc !== "2.0" || typeof method !== "string" || id === null) {
    return fail(400, -32600, "Invalid Request");
  }
  // 3. Every request says which version it speaks, in params._meta.
  const meta = isObject(params) && isObject(params._meta) ? params._meta : {};
  const version = meta[VERSION_KEY];
  if (typeof version !== "string" || !isObject(meta[CAPS_KEY])) {
    return fail(400, -32602, "Invalid params: missing required _meta fields");
  }
  // 4. Headers a proxy may route on must say what the body says.
  const name = isObject(params) ? params.name : undefined;
  if (req.headers["MCP-Protocol-Version"] !== version) {
    return fail(400, -32020, "Header mismatch: MCP-Protocol-Version");
  }
  if (req.headers["Mcp-Method"] !== method) {
    return fail(400, -32020, "Header mismatch: Mcp-Method");
  }
  if (method === "tools/call" && req.headers["Mcp-Name"] !== name) {
    return fail(400, -32020, "Header mismatch: Mcp-Name");
  }
  // 5. A version this server speaks.
  if (version !== VERSION) {
    return fail(400, -32022, `Unsupported protocol version: ${version}`);
  }
  // 6. The method.
  if (method === "server/discover") {
    return ok({ supportedVersions: [VERSION] });
  }
  if (method === "tools/list") {
    return ok({ tools: Object.keys(tools) });
  }
  if (method === "tools/call") {
    const tool = tools[String(name)];
    if (!tool) return fail(200, -32602, `Unknown tool: ${String(name)}`);
    if (!who.scopes.includes(tool.scope)) {
      return {
        status: 403,
        wwwAuthenticate: `Bearer error="insufficient_scope", scope="${tool.scope}", resource_metadata="https://lore.example/.well-known/oauth-protected-resource/mcp"`,
      };
    }
    const args =
      isObject(params) && isObject(params.arguments) ? params.arguments : {};
    try {
      return ok({
        content: [{ type: "text", text: JSON.stringify(tool.run(args, who)) }],
        isError: false,
      });
    } catch (error) {
      return ok({
        content: [{ type: "text", text: (error as Error).message }],
        isError: true,
      });
    }
  }
  return fail(404, -32601, `Method not found: ${method}`);
}
// #endregion endpoint

// #region digest
interface AmbientEvent {
  source: string;
  summary: string;
  group?: string;
}

/** Keyed by tenant, groups and key: two teams, or two readers, never share a digest. */
export class DigestStore {
  readonly stored = new Map<string, { summary: string; sources: number }>();
  calls = 0;

  run(tenantId: string, groups: string[], key: string, events: AmbientEvent[]) {
    const lookup = JSON.stringify([tenantId, [...new Set(groups)].sort(), key]);
    const found = this.stored.get(lookup);
    if (found) return { ...found, replay: true };
    const visible = events.filter((e) => !e.group || groups.includes(e.group));
    this.calls++; // the one place a summariser model would be called
    const digest = {
      summary: visible.map((e) => `[${e.source}] ${e.summary}`).join("; "),
      sources: visible.length,
    };
    this.stored.set(lookup, digest);
    return { ...digest, replay: false };
  }
}
// #endregion digest

function main(): void {
  const NOW = 1_000_000;
  const tokens = new TokenStore();
  const reader = tokens.issue({
    client: "ide",
    tenantId: "sre",
    scopes: ["tools:read"],
    expiresAt: NOW + 3600,
  });
  const expired = tokens.issue({
    client: "old",
    tenantId: "sre",
    scopes: ["tools:read"],
    expiresAt: NOW - 1,
  });
  const tools: Record<string, Tool> = {
    search_docs: {
      scope: "tools:read",
      run: (a, who) => ({
        tenant: who.tenantId,
        query: a.query,
        hits: ["sre-01"],
      }),
    },
    draft_ticket: {
      scope: "tools:execute",
      run: () => ({ status: "paused_for_approval" }),
    },
    get_metrics: {
      scope: "tools:read",
      run: () => {
        throw new Error("metrics backend timed out");
      },
    },
  };

  console.log("1. Tokens");
  console.log(
    `   a token is ${reader.length} characters; the store keeps ${tokens.byHash.size} hashes of 64 hex characters`,
  );
  console.log(
    `   the store holds the token itself: ${[...tokens.byHash.keys()].includes(reader)}`,
  );

  const rpc = (
    method: string,
    params: Record<string, unknown> = {},
    version = VERSION,
  ) => ({
    jsonrpc: "2.0",
    id: 1,
    method,
    params: { ...params, _meta: { [VERSION_KEY]: version, [CAPS_KEY]: {} } },
  });
  const headersFor = (token: string, body: ReturnType<typeof rpc>) => {
    const h: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      "MCP-Protocol-Version": String(body.params._meta[VERSION_KEY]),
      "Mcp-Method": body.method,
    };
    const params: Record<string, unknown> = body.params;
    if (typeof params.name === "string") h["Mcp-Name"] = params.name;
    return h;
  };
  const show = (label: string, req: HttpRequest) => {
    const reply = handle(req, tokens, tools, NOW);
    const error = reply.body?.error as { code: number } | undefined;
    const result = reply.body?.result as Record<string, unknown> | undefined;
    let detail: string;
    if (reply.wwwAuthenticate)
      detail = reply.wwwAuthenticate.split(",")[0] ?? "";
    else if (error) detail = `error ${error.code}`;
    else if (Array.isArray(result?.tools))
      detail = `tools ${result.tools.join(", ")}`;
    else if (result?.isError !== undefined)
      detail = `isError ${String(result.isError)}`;
    else detail = `result ${JSON.stringify(result)}`;
    console.log(`   ${label.padEnd(38)} ${reply.status}  ${detail}`);
  };

  console.log("\n2. POST /mcp, one request per line");
  const call = rpc("tools/call", {
    name: "search_docs",
    arguments: { query: "pager" },
  });
  show("no token", { headers: {}, body: call });
  show("expired token", { headers: headersFor(expired, call), body: call });
  show("not JSON-RPC", {
    headers: headersFor(reader, call),
    body: { method: "tools/call" },
  });
  const noMeta = { ...call, params: { name: "search_docs" } };
  show("no _meta", { headers: headersFor(reader, call), body: noMeta });
  show("Mcp-Name says draft_ticket", {
    headers: { ...headersFor(reader, call), "Mcp-Name": "draft_ticket" },
    body: call,
  });
  const old = rpc("tools/list", {}, "2025-11-25");
  show("version 2025-11-25", { headers: headersFor(reader, old), body: old });
  const list = rpc("tools/list");
  show("tools/list", { headers: headersFor(reader, list), body: list });
  show("tools/call search_docs", {
    headers: headersFor(reader, call),
    body: call,
  });
  const write = rpc("tools/call", { name: "draft_ticket", arguments: {} });
  show("tools/call draft_ticket (read token)", {
    headers: headersFor(reader, write),
    body: write,
  });
  const unknown = rpc("tools/call", { name: "drop_tables", arguments: {} });
  show("tools/call drop_tables", {
    headers: headersFor(reader, unknown),
    body: unknown,
  });
  const failing = rpc("tools/call", { name: "get_metrics", arguments: {} });
  show("tools/call get_metrics (fails)", {
    headers: headersFor(reader, failing),
    body: failing,
  });
  const nope = rpc("resources/list");
  show("resources/list", { headers: headersFor(reader, nope), body: nope });

  console.log("\n3. Ambient digest");
  const digests = new DigestStore();
  const events: AmbientEvent[] = [
    { source: "pager", summary: "auth-service p99 1450 ms" },
    { source: "deploy", summary: "canary 12 promoted" },
    {
      source: "incident",
      summary: "root credential rotated",
      group: "incidents",
    },
  ];
  const print = (who: string, d: ReturnType<DigestStore["run"]>) =>
    console.log(
      `   ${who.padEnd(22)} sources ${d.sources}, replay ${d.replay}: ${d.summary}`,
    );
  print("sre, key mon-09", digests.run("sre", ["sre"], "mon-09", events));
  print("sre, key mon-09 again", digests.run("sre", ["sre"], "mon-09", events));
  print(
    "sre+incidents, mon-09",
    digests.run("sre", ["incidents", "sre"], "mon-09", events),
  );
  print(
    "payments, mon-09",
    digests.run("payments", ["payments"], "mon-09", events.slice(0, 1)),
  );
  console.log(`   summariser calls: ${digests.calls} for 4 requests`);
}

const entry = process.argv[1];
if (
  entry &&
  realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
) {
  main();
}
