/**
 * Chapter 40 Playground: Lore MCP JSON-RPC Protocol & Ambient Job Explorer
 *
 * Demonstrates:
 * - Scoped Bearer tokens: random, and refused with HTTP 401 when expired.
 * - Model Context Protocol (MCP) JSON-RPC 2.0 message dispatch (tools/list, tools/call).
 * - A missing scope as HTTP 403 with a challenge, and the JSON-RPC errors of the protocol.
 * - Simulated voice transcription and ambient scheduled digests over plain HTTP routes.
 */

(function () {
  const container = document.getElementById("lore-mcp-explorer");
  if (!container) return;

  container.innerHTML = `
    <p class="hint"><span class="example-tag">EXAMPLE</span> Simulated Lore data, scores and timings written for this book — not measured from a live deployment.</p>
    <div class="playground-card" style="border: 1px solid var(--color-border); border-radius: 8px; padding: 1.25rem; background: var(--color-surface); margin: 1.5rem 0;">
      <h3 style="margin-top: 0; margin-bottom: 0.75rem;">Interactive Model Context Protocol (MCP) &amp; Ambient Explorer</h3>
      <p style="font-size: 0.95rem; color: var(--color-text-muted); margin-bottom: 1.25rem;">
        Inspect Lore's external MCP interface: send requests with a scoped Bearer token, read the HTTP status and the JSON-RPC answer, and see what happens without the scope or with an expired token.
      </p>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 1rem; margin-bottom: 1.25rem;">
        <div>
          <label for="mcp-client-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">MCP Client &amp; Scope Grant</label>
          <select id="mcp-client-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="cursor">Cursor IDE · Scope: tools:read</option>
            <option value="slackbot">Slack Channel Bot · Scope: tools:read tools:execute media:read</option>
            <option value="scheduler">Cloud Scheduler · Scope: ambient:run</option>
            <option value="expired">Old client · Token expired</option>
          </select>
        </div>

        <div>
          <label for="mcp-action-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Request</label>
          <select id="mcp-action-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="list">tools/list (Inspect available tools)</option>
            <option value="search_docs">tools/call: search_docs (Requires tools:read)</option>
            <option value="draft_ticket">tools/call: draft_ticket (Requires tools:execute)</option>
            <option value="unknown_tool">tools/call: drop_tables (No such tool)</option>
            <option value="unknown_method">tools/delete (No such method)</option>
            <option value="voice_transcribe">POST /media/transcribe (Requires media:read)</option>
            <option value="ambient_digest">POST /ambient/digest (Requires ambient:run)</option>
          </select>
        </div>
      </div>

      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1.25rem;">
        <button type="button" id="btn-send-mcp" class="btn" style="padding: 0.5rem 1rem; background: var(--color-primary, var(--link)); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Send Request
        </button>
        <button type="button" id="btn-reset-mcp" class="btn" style="padding: 0.5rem 1rem; background: transparent; border: 1px solid var(--color-border); border-radius: 4px; cursor: pointer; color: var(--color-text);">
          Reset
        </button>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 1rem;">
        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted);">Inbound Request Envelope</h4>
          <div id="mcp-req-display" style="border: 1px solid var(--color-border); border-radius: 4px; padding: 0.75rem; background: var(--color-bg); font-family: var(--font-mono, monospace); font-size: 0.85rem; min-height: 140px; overflow-wrap: anywhere; white-space: pre-wrap;">
            Select a request and click "Send Request"...
          </div>
        </div>

        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted);">Lore Server Response</h4>
          <div id="mcp-res-display" role="log" aria-live="polite" style="border: 1px solid var(--color-border); border-radius: 4px; padding: 0.75rem; background: var(--color-bg); font-family: var(--font-mono, monospace); font-size: 0.85rem; min-height: 140px; overflow-wrap: anywhere; white-space: pre-wrap;">
            Awaiting dispatch...
          </div>
        </div>
      </div>
    </div>
  `;

  // The same tools, scopes and answers as code/ts/examples/40 and capstone v4.
  const clients = {
    cursor: { scopes: ["tools:read"] },
    slackbot: { scopes: ["tools:read", "tools:execute", "media:read"] },
    scheduler: { scopes: ["ambient:run"] },
    expired: { scopes: [] },
  };

  // 32 random bytes: nobody can guess the token from the client or the time.
  Object.values(clients).forEach((client) => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const base64 = btoa(String.fromCharCode(...bytes));
    client.token = `mcp_tok_${base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
  });

  const VERSION = "2026-07-28";
  const tools = {
    search_docs: {
      description: "Search the tenant's documents",
      argument: "query",
      scope: "tools:read",
      run: () => "Runbook: Restart consumer group if lag > 10000 ms.",
    },
    draft_ticket: {
      description: "Draft a ticket. A person approves it before it is created",
      argument: "title",
      scope: "tools:execute",
      // A write waits for a person: the client gets an id to ask again with, and nothing runs yet.
      run: () => JSON.stringify({ status: "paused_for_approval", callId: "call_7f3a" }),
    },
  };

  // MCP goes to one endpoint. Speech and digests are ordinary HTTP routes of Lore.
  const requests = {
    list: { id: 101, method: "tools/list" },
    search_docs: { id: 102, method: "tools/call", name: "search_docs", args: { query: "kafka consumer lag" } },
    draft_ticket: { id: 103, method: "tools/call", name: "draft_ticket", args: { title: "Restart auth-service" } },
    unknown_tool: { id: 104, method: "tools/call", name: "drop_tables", args: {} },
    unknown_method: { id: 105, method: "tools/delete" },
    voice_transcribe: {
      path: "/media/transcribe",
      scope: "media:read",
      body: { audioBase64: "UklGRiQAAABXQVZF...", language: "en" },
      result: { text: "Operator note: Auth latency elevated after canary deployment.", durationSeconds: 3, confidence: 0.98 },
    },
    ambient_digest: {
      path: "/ambient/digest",
      scope: "ambient:run",
      header: "X-Idempotency-Key: weekly-digest:2026-11-23T08:00Z",
      body: { events: [{ source: "pager", summary: "auth-service latency spike" }] },
      result: {
        digestId: "digest_platform_0e7909b7",
        tenantId: "platform",
        summary: "Weekly digest: 1 event reviewed. 0 critical anomalies.",
        sourcesCount: 1,
        status: "DRAFT_READY",
      },
    },
  };

  const clientSelect = document.getElementById("mcp-client-select");
  const actionSelect = document.getElementById("mcp-action-select");
  const btnSend = document.getElementById("btn-send-mcp");
  const btnReset = document.getElementById("btn-reset-mcp");
  const reqDisplay = document.getElementById("mcp-req-display");
  const resDisplay = document.getElementById("mcp-res-display");

  const http = (status, body, challenge) =>
    [
      `HTTP ${status}`,
      challenge ? `WWW-Authenticate: Bearer ${challenge}` : "",
      body ? `\n${JSON.stringify(body, null, 2)}` : "",
    ]
      .filter(Boolean)
      .join("\n");

  // Both refusals name the page that says how to get a token (section 40.4).
  const METADATA = 'resource_metadata="https://lore.example/.well-known/oauth-protected-resource/mcp"';
  const forbidden = (scope) => http("403 Forbidden", null, `error="insufficient_scope", scope="${scope}", ${METADATA}`);

  function answer(request, client) {
    // The token comes first, whatever the request asks for.
    if (client === clients.expired) return http("401 Unauthorized", null, `${METADATA}, error="invalid_token"`);
    if (request.path) {
      return client.scopes.includes(request.scope) ? http("200 OK", request.result) : forbidden(request.scope);
    }
    const reply = (status, rest) => http(status, { jsonrpc: "2.0", id: request.id, ...rest });
    if (request.method === "tools/list") {
      const list = Object.entries(tools).map(([name, tool]) => ({
        name,
        description: tool.description,
        inputSchema: {
          type: "object",
          properties: { [tool.argument]: { type: "string" } },
          required: [tool.argument],
        },
      }));
      return reply("200 OK", { result: { resultType: "complete", tools: list, ttlMs: 300000, cacheScope: "private" } });
    }
    if (request.method !== "tools/call") {
      return reply("404 Not Found", { error: { code: -32601, message: `Method not found: ${request.method}` } });
    }
    const tool = tools[request.name];
    if (!tool) return reply("200 OK", { error: { code: -32602, message: `Unknown tool: ${request.name}` } });
    if (!client.scopes.includes(tool.scope)) return forbidden(tool.scope);
    return reply("200 OK", {
      result: { resultType: "complete", content: [{ type: "text", text: tool.run(request.args) }], isError: false },
    });
  }

  function show(request, client) {
    const headers = [`POST ${request.path || "/mcp"}`, `Authorization: Bearer ${client.token}`];
    if (request.path) {
      if (request.header) headers.push(request.header);
      return `${headers.join("\n")}\n\n${JSON.stringify(request.body, null, 2)}`;
    }
    // The headers say what the body says, so a proxy can route on them (section 40.2).
    headers.push(`MCP-Protocol-Version: ${VERSION}`, `Mcp-Method: ${request.method}`);
    if (request.name) headers.push(`Mcp-Name: ${request.name}`);
    const params = {
      ...(request.name ? { name: request.name, arguments: request.args } : {}),
      _meta: {
        "io.modelcontextprotocol/protocolVersion": VERSION,
        "io.modelcontextprotocol/clientCapabilities": {},
      },
    };
    const body = { jsonrpc: "2.0", id: request.id, method: request.method, params };
    return `${headers.join("\n")}\n\n${JSON.stringify(body, null, 2)}`;
  }

  btnSend.addEventListener("click", () => {
    const client = clients[clientSelect.value];
    const request = requests[actionSelect.value];
    reqDisplay.textContent = show(request, client);
    resDisplay.textContent = answer(request, client);
  });

  btnReset.addEventListener("click", () => {
    clientSelect.value = "cursor";
    actionSelect.value = "list";
    reqDisplay.textContent = "Select a request and click \"Send Request\"...";
    resDisplay.textContent = "Awaiting dispatch...";
  });
})();
