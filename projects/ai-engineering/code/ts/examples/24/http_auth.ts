/**
 * Chapter 24: the Kestrel server over Streamable HTTP, protected the way the
 * 2026-07-28 authorization spec describes.
 *
 *   node examples/24/http_auth.ts
 *
 * One process plays three parts on 127.0.0.1 and a free port:
 *   - an authorization server (issuer <server>/auth) with a form-encoded
 *     token endpoint that grants client_credentials tokens bound to a resource;
 *   - the MCP server at <server>/mcp, a resource server that publishes
 *     /.well-known/oauth-protected-resource/mcp and answers 401 with
 *     resource_metadata, and 403 insufficient_scope;
 *   - a client that discovers all of that from a single 401.
 * The traffic is real HTTP over loopback; nothing leaves the machine.
 * A browser sign-in (authorization code + PKCE) is the same discovery with a
 * different grant; see Behind the Login for that flow.
 */
import { randomBytes } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { handle, PROTOCOL_VERSION, REQUIRED_SCOPE } from "./kestrel_server.ts";

type Json = Record<string, any>;

// #region authorization-server
// A Map, not an object: CLIENTS["__proto__"] would find something in an object.
const CLIENTS = new Map([
  ["kestrel-agent", { secret: "book-only-secret", scopes: ["incidents:read"] }],
]);
const KNOWN_RESOURCES = new Set<string>(); // filled in once the port is known
const TOKENS = new Map<string, { aud: string; scope: string[]; exp: number }>();

function tokenEndpoint(req: IncomingMessage, body: string): [number, Json] {
  // RFC 6749 section 4.4 and OAuth 2.1: the body is form-encoded, not JSON.
  if (
    !(req.headers["content-type"] ?? "").startsWith(
      "application/x-www-form-urlencoded",
    )
  ) {
    return [
      400,
      {
        error: "invalid_request",
        error_description: "body must be application/x-www-form-urlencoded",
      },
    ];
  }
  const form = new URLSearchParams(body);
  // Client authentication: HTTP Basic (client_secret_basic).
  const basic = /^Basic (.+)$/.exec(req.headers.authorization ?? "");
  const [id, ...rest] = Buffer.from(basic?.[1] ?? "", "base64")
    .toString()
    .split(":");
  const client = CLIENTS.get(id);
  if (!client || rest.length === 0 || client.secret !== rest.join(":"))
    return [401, { error: "invalid_client" }];
  if (form.get("grant_type") !== "client_credentials")
    return [400, { error: "unsupported_grant_type" }];
  const resource = form.get("resource") ?? "";
  if (!KNOWN_RESOURCES.has(resource)) return [400, { error: "invalid_target" }]; // RFC 8707
  const asked = (form.get("scope") ?? "").split(" ").filter(Boolean);
  // No scope is refused as well: a token that may do nothing should not exist.
  if (asked.length === 0 || asked.some((s) => !client.scopes.includes(s)))
    return [400, { error: "invalid_scope" }];
  const token = randomBytes(16).toString("hex");
  TOKENS.set(token, { aud: resource, scope: asked, exp: Date.now() + 600_000 });
  return [
    200,
    {
      access_token: token,
      token_type: "Bearer",
      expires_in: 600,
      scope: asked.join(" "),
    },
  ];
}
// #endregion authorization-server

// #region resource-server
function mcpEndpoint(
  req: IncomingMessage,
  body: string,
  base: string,
): [number, Json | null, Json] {
  const resource = `${base}/mcp`;
  const metadataUrl = `${base}/.well-known/oauth-protected-resource/mcp`;
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== base) {
    return [
      403,
      null,
      {
        error: { code: -32600, message: "Origin not allowed" },
        jsonrpc: "2.0",
      },
    ];
  }
  if (req.method !== "POST") return [405, { allow: "POST" }, {}];

  const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? "");
  const grant = bearer ? TOKENS.get(bearer[1]) : undefined;
  if (!grant || grant.exp < Date.now() || grant.aud !== resource) {
    // 401 names where to learn how to get a token, and the scope to ask for.
    const why = bearer ? ', error="invalid_token"' : "";
    return [
      401,
      {
        "www-authenticate": `Bearer resource_metadata="${metadataUrl}", scope="incidents:read"${why}`,
      },
      {},
    ];
  }

  let msg: Json;
  try {
    msg = JSON.parse(body) as Json;
  } catch {
    return [
      400,
      null,
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      },
    ];
  }
  if (typeof msg !== "object" || msg === null || Array.isArray(msg)) {
    return [
      400,
      null,
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid Request" },
      },
    ];
  }
  const version =
    msg.params?._meta?.["io.modelcontextprotocol/protocolVersion"];
  const name = msg.params?.name ?? msg.params?.uri;
  const mismatch =
    req.headers["mcp-protocol-version"] !== version
      ? "MCP-Protocol-Version"
      : req.headers["mcp-method"] !== msg.method
        ? "Mcp-Method"
        : name !== undefined && req.headers["mcp-name"] !== name
          ? "Mcp-Name"
          : null;
  if (mismatch) {
    return [
      400,
      null,
      {
        jsonrpc: "2.0",
        id: msg.id,
        error: { code: -32020, message: `Header mismatch: ${mismatch}` },
      },
    ];
  }

  // Every method needs the scope that the 401 names; a tool can ask for another one.
  let needed: string | undefined = "incidents:read";
  if (msg.method === "tools/call")
    needed = Object.hasOwn(REQUIRED_SCOPE, msg.params?.name)
      ? REQUIRED_SCOPE[msg.params?.name]
      : undefined; // an unknown tool: `handle` says so
  if (needed && !grant.scope.includes(needed)) {
    return [
      403,
      {
        "www-authenticate": `Bearer error="insufficient_scope", scope="${needed}", resource_metadata="${metadataUrl}"`,
      },
      {},
    ];
  }

  const reply = handle(msg);
  if (reply === null) return [202, null, {}]; // a notification gets no body
  const err = reply.error as { code?: number; message?: string } | undefined;
  const code = err?.code;
  // Missing _meta keys is malformed (400); an unknown tool is not (200).
  const missingMeta = /missing required _meta/.test(err?.message ?? "");
  const badRequest =
    code === -32600 || code === -32022 || (code === -32602 && missingMeta);
  const status = code === -32601 ? 404 : badRequest ? 400 : 200;
  return [status, null, reply];
}
// #endregion resource-server

export function serve(): Promise<{ base: string; close: () => void }> {
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const path = new URL(req.url ?? "/", base).pathname;
      let status = 404;
      let headers: Json | null = null;
      let payload: Json = { error: "not_found" };
      if (
        path === "/.well-known/oauth-protected-resource/mcp" &&
        req.method === "GET"
      ) {
        // RFC 9728 protected resource metadata.
        [status, payload] = [
          200,
          {
            resource: `${base}/mcp`,
            authorization_servers: [`${base}/auth`],
            scopes_supported: ["incidents:read", "incidents:write"],
            bearer_methods_supported: ["header"],
          },
        ];
      } else if (
        path === "/.well-known/oauth-authorization-server/auth" &&
        req.method === "GET"
      ) {
        // RFC 8414 metadata; the issuer has a path, so the path goes after the well-known part.
        [status, payload] = [
          200,
          {
            issuer: `${base}/auth`,
            // RFC 8414 requires these two even when no grant uses them; real
            // clients (the official SDK among them) refuse metadata without them.
            authorization_endpoint: `${base}/auth/authorize`,
            response_types_supported: [],
            token_endpoint: `${base}/auth/token`,
            grant_types_supported: ["client_credentials"],
            token_endpoint_auth_methods_supported: ["client_secret_basic"],
            scopes_supported: ["incidents:read", "incidents:write"],
          },
        ];
      } else if (path === "/auth/authorize") {
        [status, payload] = [400, { error: "unsupported_response_type" }]; // client_credentials only
      } else if (path === "/auth/token" && req.method === "POST") {
        [status, payload] = tokenEndpoint(req, body);
      } else if (path === "/mcp") {
        [status, headers, payload] = mcpEndpoint(req, body, base);
      }
      res.writeHead(status, {
        "content-type": "application/json",
        ...(headers ?? {}),
      });
      res.end(
        Object.keys(payload).length > 0 ? JSON.stringify(payload) : undefined,
      );
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      KNOWN_RESOURCES.add(`${base}/mcp`);
      KNOWN_RESOURCES.add("https://billing.kestrel.example/mcp"); // another server's audience
      resolve({ base, close: () => server.close() });
    });
  });
}

// #region client
const META = {
  "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientInfo": {
    name: "kestrel-agent",
    version: "1.0.0",
  },
  "io.modelcontextprotocol/clientCapabilities": {},
};
let nextId = 1;

async function post(
  url: string,
  method: string,
  params: Json,
  token?: string,
  extra: Json = {},
) {
  const body = {
    jsonrpc: "2.0",
    id: nextId++,
    method,
    params: { ...params, _meta: META },
  };
  const headers: Json = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL_VERSION,
    "mcp-method": method,
    ...((params.name ?? params.uri)
      ? { "mcp-name": params.name ?? params.uri }
      : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return {
    status: res.status,
    auth: res.headers.get("www-authenticate"),
    json: text ? JSON.parse(text) : null,
  };
}

async function getToken(
  asMeta: Json,
  scope: string,
  resource: string,
  credentials = "kestrel-agent:book-only-secret",
) {
  const basic = Buffer.from(credentials).toString("base64");
  const form = new URLSearchParams({
    grant_type: "client_credentials",
    scope,
    resource,
  });
  const res = await fetch(asMeta.token_endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${basic}`,
    },
    body: form.toString(),
  });
  return { status: res.status, json: await res.json() };
}
// #endregion client

// #region session
async function main(): Promise<void> {
  const { base, close } = await serve();
  const mcp = `${base}/mcp`;
  // The port changes every run; print <server> in its place.
  const hide = (s: unknown) =>
    (typeof s === "string" ? s : JSON.stringify(s)).replaceAll(
      base,
      "<server>",
    );

  console.log("== 1. call without a token");
  const first = await post(mcp, "tools/list", {});
  console.log(`status ${first.status}; WWW-Authenticate: ${hide(first.auth)}`);

  console.log("\n== 2. follow resource_metadata (RFC 9728)");
  const prmUrl = /resource_metadata="([^"]+)"/.exec(first.auth ?? "")![1];
  const prm = await (await fetch(prmUrl)).json();
  console.log(
    `resource: ${hide(prm.resource)}; authorization_servers: ${hide(prm.authorization_servers)}`,
  );

  console.log(
    "\n== 3. authorization server metadata (RFC 8414, path inserted)",
  );
  const issuer = new URL(prm.authorization_servers[0]);
  const asUrl = `${issuer.origin}/.well-known/oauth-authorization-server${issuer.pathname}`;
  const asMeta = await (await fetch(asUrl)).json();
  console.log(`fetched ${hide(asUrl)}`);
  console.log(
    `issuer matches: ${asMeta.issuer === prm.authorization_servers[0]}; token_endpoint: ${hide(asMeta.token_endpoint)}`,
  );

  console.log("\n== 4. token request: form-encoded, with resource (RFC 8707)");
  const minted = await getToken(asMeta, "incidents:read", prm.resource);
  console.log(
    `status ${minted.status}; token_type ${minted.json.token_type}; scope "${minted.json.scope}"; expires_in ${minted.json.expires_in}`,
  );
  const token = minted.json.access_token as string;

  console.log("\n== 5. the same calls with the token");
  const listed = await post(mcp, "tools/list", {}, token);
  console.log(
    `tools/list: status ${listed.status}; ${listed.json.result.tools.length} tools`,
  );
  const got = await post(
    mcp,
    "tools/call",
    { name: "get_incident", arguments: { id: "KES-INCIDENT-001" } },
    token,
  );
  console.log(
    `get_incident: status ${got.status}; ${hide(got.json.result.structuredContent.title)}`,
  );

  console.log("\n== 6. a write tool needs a scope this token lacks");
  const write = await post(
    mcp,
    "tools/call",
    {
      name: "escalate_incident",
      arguments: {
        id: "KES-INCIDENT-001",
        reason: "Relay queue still growing",
      },
    },
    token,
  );
  console.log(`status ${write.status}; WWW-Authenticate: ${hide(write.auth)}`);
  const stepUp = await getToken(
    asMeta,
    "incidents:read incidents:write",
    prm.resource,
  );
  console.log(
    `step-up token request: status ${stepUp.status}; ${hide(stepUp.json)}`,
  );

  console.log("\n== 7. what the server refuses");
  const other = await getToken(
    asMeta,
    "incidents:read",
    "https://billing.kestrel.example/mcp",
  );
  const wrongAud = await post(mcp, "tools/list", {}, other.json.access_token);
  console.log(
    `token for another audience: status ${wrongAud.status}; ${hide(wrongAud.auth)}`,
  );
  const json = await fetch(asMeta.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grantType: "client_credentials",
      clientId: "kestrel-agent",
    }),
  });
  console.log(
    `JSON token request: status ${json.status}; ${hide(await json.json())}`,
  );
  const noScope = await getToken(asMeta, "", prm.resource);
  console.log(
    `token request without a scope: status ${noScope.status}; ${hide(noScope.json)}`,
  );
  // "__proto__" is on every plain JavaScript object, so an object is no client list.
  const nobody = await getToken(
    asMeta,
    "incidents:read",
    prm.resource,
    "__proto__",
  );
  console.log(
    `unknown client, no secret: status ${nobody.status}; ${hide(nobody.json)}`,
  );
  const mismatch = await post(
    mcp,
    "tools/call",
    { name: "get_incident", arguments: { id: "KES-INCIDENT-001" } },
    token,
    { "mcp-name": "list_incidents" },
  );
  console.log(
    `header and body disagree: status ${mismatch.status}; ${hide(mismatch.json.error)}`,
  );
  const version = await post(mcp, "tools/list", {}, token, {
    "mcp-protocol-version": "2025-11-25",
  });
  console.log(
    `header says 2025-11-25: status ${version.status}; ${hide(version.json.error)}`,
  );
  const evil = await post(mcp, "tools/list", {}, token, {
    origin: "https://evil.example",
  });
  console.log(`foreign Origin: status ${evil.status}`);
  const get = await fetch(mcp, {
    headers: { authorization: `Bearer ${token}` },
  });
  console.log(
    `GET /mcp: status ${get.status}; Allow: ${get.headers.get("allow")}`,
  );
  close();
}
// #endregion session

if (import.meta.url === `file://${process.argv[1]}`) await main();
