/**
 * Chapter 24: the Kestrel incident MCP server, protocol revision 2026-07-28.
 *
 * No SDK: every message is built by hand so you can see the wire. The
 * message handler `handle` knows nothing about transports. Run this file
 * directly and it speaks stdio: one JSON-RPC message per line on stdin, one
 * reply per line on stdout, logs on stderr, exit when stdin closes.
 *
 *   node examples/24/kestrel_server.ts        # waits for messages on stdin
 *
 * http_auth.ts binds the same handler to Streamable HTTP.
 * The incidents are rows of code/shared/kestrel/incidents.csv (synthetic).
 */
import { createInterface } from "node:readline";

export const PROTOCOL_VERSION = "2026-07-28";
const SUPPORTED_VERSIONS = [PROTOCOL_VERSION];
const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities";
const SERVER_INFO = { name: "kestrel-incidents", version: "1.0.0" };

type Json = Record<string, unknown>;
export type Message = {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
};

// #region data
const INCIDENTS = [
  {
    id: "KES-INCIDENT-001",
    severity: "SEV3",
    title: "Find the webhook owner",
    minutes: 31,
    mitigation: "Identify Relay as the delivery owner.",
  },
  {
    id: "KES-INCIDENT-004",
    severity: "SEV2",
    title: "Deleted subject remains in vector search",
    minutes: 70,
    mitigation:
      "Tombstone every derived copy and verify each store acknowledgment.",
  },
  {
    id: "KES-INCIDENT-008",
    severity: "SEV2",
    title: "Payment timeout enables a second submit",
    minutes: 32,
    mitigation: "Recover the session and block submit until reconciliation.",
  },
];

const HANDOFF_RUNBOOK =
  "At handoff, record impact, owners, the last safe configuration and the " +
  "time of the next update. The on-call engineer stays commander until " +
  "another engineer explicitly accepts the role.";
// #endregion data

// #region tools
const TOOLS = [
  {
    name: "list_incidents",
    title: "List incidents",
    description:
      "List Kestrel incidents, optionally filtered by severity. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        severity: { type: "string", enum: ["SEV1", "SEV2", "SEV3"] },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_incident",
    title: "Get one incident",
    description:
      "Fetch one incident by id, such as KES-INCIDENT-004. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", pattern: "^KES-INCIDENT-[0-9]{3}$" },
      },
      required: ["id"],
      additionalProperties: false,
    },
    outputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        severity: { type: "string" },
        title: { type: "string" },
        minutes: { type: "integer" },
        mitigation: { type: "string" },
      },
      required: ["id", "severity", "title", "minutes", "mitigation"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "escalate_incident",
    title: "Escalate an incident",
    description:
      "Page the owning team for an incident. Changes state: a human should confirm.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", pattern: "^KES-INCIDENT-[0-9]{3}$" },
        reason: { type: "string", minLength: 10 },
      },
      required: ["id", "reason"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    },
  },
];

/** The OAuth scope each tool needs over HTTP. stdio uses no OAuth at all. */
export const REQUIRED_SCOPE: Record<string, string> = {
  list_incidents: "incidents:read",
  get_incident: "incidents:read",
  escalate_incident: "incidents:write",
};

const escalated = new Set<string>();

function textResult(text: string, isError = false, structured?: unknown): Json {
  const result: Json = {
    resultType: "complete",
    content: [{ type: "text", text }],
  };
  if (structured !== undefined) result.structuredContent = structured;
  result.isError = isError;
  return result;
}

function callTool(name: string, args: Json): Json {
  if (name === "list_incidents") {
    const severity = args.severity;
    if (
      severity !== undefined &&
      !["SEV1", "SEV2", "SEV3"].includes(String(severity))
    ) {
      return textResult(
        `severity must be SEV1, SEV2 or SEV3, not ${JSON.stringify(severity)}.`,
        true,
      );
    }
    const rows = INCIDENTS.filter(
      (i) => severity === undefined || i.severity === severity,
    ).map(({ id, severity: s, title }) => ({ id, severity: s, title }));
    return textResult(JSON.stringify(rows), false, rows);
  }
  const id = typeof args.id === "string" ? args.id : "";
  const incident = INCIDENTS.find((i) => i.id === id);
  if (!incident) {
    // A tool execution error: the request was well formed, the work failed.
    // The text tells the model how to recover.
    const known = INCIDENTS.map((i) => i.id).join(", ");
    return textResult(
      `No incident ${JSON.stringify(id)}. Known ids: ${known}.`,
      true,
    );
  }
  if (name === "get_incident") {
    return textResult(JSON.stringify(incident), false, incident);
  }
  const reason = typeof args.reason === "string" ? args.reason.trim() : "";
  if (reason.length < 10) {
    return textResult("reason must say why, in at least 10 characters.", true);
  }
  const already = escalated.has(id);
  escalated.add(id);
  const state = already ? "already escalated" : "escalated";
  const paged = already ? "was not paged again" : "has been paged";
  return textResult(`${id} ${state}; the owning team ${paged}.`, false, {
    id,
    state,
  });
}
// #endregion tools

const CACHE = { ttlMs: 300_000, cacheScope: "public" };

function error(
  id: unknown,
  code: number,
  message: string,
  data?: unknown,
): Json {
  const err: Json = { code, message };
  if (data !== undefined) err.data = data;
  return { jsonrpc: "2.0", id: id ?? null, error: err };
}

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// #region handle
/**
 * Handle one parsed JSON-RPC message. Returns the response, or null for a
 * notification (a message with no id), which must never be answered.
 */
export function handle(msg: Message): Json | null {
  if (
    !isObject(msg) ||
    msg.jsonrpc !== "2.0" ||
    typeof msg.method !== "string"
  ) {
    return error(isObject(msg) ? msg.id : null, -32600, "Invalid Request");
  }
  if (msg.id === undefined) return null; // e.g. notifications/cancelled
  if (typeof msg.id !== "string" && !Number.isInteger(msg.id)) {
    return error(
      null,
      -32600,
      "Invalid Request: id must be a string or an integer",
    );
  }
  if (msg.method === "initialize") {
    // A legacy client cannot fall forward, so name the versions we do speak.
    return error(
      msg.id,
      -32601,
      "initialize is not supported: send server/discover",
      {
        supported: SUPPORTED_VERSIONS,
      },
    );
  }
  const params = isObject(msg.params) ? msg.params : {};
  const meta = isObject(params._meta) ? params._meta : {};
  const version = meta[VERSION_KEY];
  // Stateless: every request carries its own version and capabilities.
  if (typeof version !== "string" || !isObject(meta[CAPABILITIES_KEY])) {
    return error(
      msg.id,
      -32602,
      "Invalid params: missing required _meta fields",
    );
  }
  if (!SUPPORTED_VERSIONS.includes(version)) {
    return error(msg.id, -32022, "Unsupported protocol version", {
      supported: SUPPORTED_VERSIONS,
      requested: version,
    });
  }
  const ok = (result: Json): Json => ({
    jsonrpc: "2.0",
    id: msg.id,
    result: {
      ...result,
      _meta: { "io.modelcontextprotocol/serverInfo": SERVER_INFO },
    },
  });

  switch (msg.method) {
    case "server/discover":
      return ok({
        resultType: "complete",
        supportedVersions: SUPPORTED_VERSIONS,
        capabilities: { tools: {}, resources: {}, prompts: {} },
        instructions:
          "Kestrel incidents. Read with list_incidents and get_incident.",
        ...CACHE,
      });
    case "tools/list":
      return ok({ resultType: "complete", tools: TOOLS, ...CACHE });
    case "tools/call": {
      const name = params.name;
      if (typeof name !== "string" || !TOOLS.some((t) => t.name === name)) {
        return error(msg.id, -32602, `Unknown tool: ${String(name)}`);
      }
      return ok(
        callTool(name, isObject(params.arguments) ? params.arguments : {}),
      );
    }
    case "resources/list":
      return ok({
        resultType: "complete",
        resources: [
          {
            uri: "kestrel://runbooks/handoff",
            name: "handoff",
            title: "On-call handoff runbook",
            mimeType: "text/plain",
          },
        ],
        ...CACHE,
      });
    case "resources/templates/list":
      return ok({
        resultType: "complete",
        resourceTemplates: [
          {
            uriTemplate: "kestrel://incidents/{id}",
            name: "incident",
            title: "One incident as JSON",
            mimeType: "application/json",
          },
        ],
        ...CACHE,
      });
    case "resources/read": {
      const uri = typeof params.uri === "string" ? params.uri : "";
      if (uri === "kestrel://runbooks/handoff") {
        return ok({
          resultType: "complete",
          contents: [{ uri, mimeType: "text/plain", text: HANDOFF_RUNBOOK }],
          ...CACHE,
        });
      }
      const incident = INCIDENTS.find(
        (i) => `kestrel://incidents/${i.id}` === uri,
      );
      if (incident) {
        return ok({
          resultType: "complete",
          contents: [
            {
              uri,
              mimeType: "application/json",
              text: JSON.stringify(incident),
            },
          ],
          ttlMs: 60_000,
          cacheScope: "private",
        });
      }
      return error(msg.id, -32602, "Resource not found", { uri });
    }
    case "prompts/list":
      return ok({
        resultType: "complete",
        prompts: [
          {
            name: "handoff_note",
            title: "Write a handoff note",
            description: "Draft an on-call handoff note for one incident.",
            arguments: [
              {
                name: "incident_id",
                description: "Incident id",
                required: true,
              },
            ],
          },
        ],
        ...CACHE,
      });
    case "prompts/get": {
      const args = isObject(params.arguments) ? params.arguments : {};
      if (params.name !== "handoff_note") {
        return error(msg.id, -32602, `Unknown prompt: ${String(params.name)}`);
      }
      const incident = INCIDENTS.find((i) => i.id === args.incident_id);
      if (!incident) {
        return error(
          msg.id,
          -32602,
          "Missing or unknown argument: incident_id",
        );
      }
      return ok({
        resultType: "complete",
        description: `Handoff note for ${incident.id}`,
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text:
                `Write an on-call handoff note for ${incident.id} (${incident.severity}, ` +
                `"${incident.title}"). Follow the runbook: ${HANDOFF_RUNBOOK}`,
            },
          },
        ],
      });
    }
    default:
      return error(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}
// #endregion handle

// #region stdio
/** Parse one line. A line that is not JSON gets -32700 (Parse error). */
export function handleLine(line: string): Json | null {
  let msg: unknown;
  try {
    msg = JSON.parse(line);
  } catch {
    return error(null, -32700, "Parse error");
  }
  return handle(msg as Message);
}

function serveStdio(): void {
  const lines = createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    if (line.trim() === "") return;
    const reply = handleLine(line);
    // stdout carries MCP messages only; JSON.stringify never emits a newline.
    if (reply !== null) process.stdout.write(`${JSON.stringify(reply)}\n`);
  });
  // Closing stdin is the client's shutdown signal.
  lines.on("close", () => process.exit(0));
  process.stderr.write("kestrel-incidents: ready on stdio\n");
}
// #endregion stdio

if (import.meta.url === `file://${process.argv[1]}`) {
  serveStdio();
}
