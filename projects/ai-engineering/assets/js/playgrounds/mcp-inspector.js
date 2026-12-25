/* Chapter 24: Model Context Protocol (MCP) Request Inspector Playground
 *
 * Interactive step-through of a stateless MCP 2026-07-28 request lifecycle:
 * per-request _meta (version, clientInfo, clientCapabilities) -> optional
 * server/discover -> tools/list -> tools/call -> protocol and HTTP auth errors.
 *
 * The wire messages are authored EXAMPLE values and the walkthrough is
 * SIMULATED: no transport is opened and no real server is contacted.
 *
 * WCAG 2.2 AA compliant: keyboard accessible, ARIA live region, high contrast indicators.
 */

(function () {
  "use strict";

  var root = document.getElementById("mcp-inspector-playground");
  if (!root) return;

  // A fresh _meta object on every request: the current revision has no session
  // handshake, so all information needed to process a message travels with it.
  function requestMeta() {
    return {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "kestrel-agent", version: "2.0" },
      "io.modelcontextprotocol/clientCapabilities": {},
    };
  }

  var STAGES = [
    {
      step: 1,
      title: "1. Stateless Request with per-request _meta",
      description:
        "Streamable HTTP: one POST per JSON-RPC message to a single MCP endpoint. HTTP+SSE is deprecated; SSE survives only as a request-scoped reply stream. Every request declares its version and capabilities in _meta.",
      request: {
        jsonrpc: "2.0",
        id: 1,
        method: "server/discover",
        params: { _meta: requestMeta() },
      },
      response: {
        jsonrpc: "2.0",
        id: 1,
        result: {
          resultType: "complete",
          supportedVersions: ["2026-07-28"],
          capabilities: { tools: { listChanged: false } },
          _meta: {
            "io.modelcontextprotocol/serverInfo": {
              name: "kestrel-incident-server",
              version: "1.0.0",
            },
          },
          instructions: "Query incidents through search_incidents.",
          ttlMs: 300000,
          cacheScope: "public",
        },
      },
      note:
        "No initialize handshake: server/discover is optional and any RPC can be sent inline. An unsupported version returns -32022 with the supported list.",
      label: "EXAMPLE · SIMULATED",
    },
    {
      step: 2,
      title: "2. Tool Discovery (tools/list)",
      description:
        "A fresh tools/list POST repeats the same _meta; no session state is assumed between requests.",
      request: {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
        params: { _meta: requestMeta() },
      },
      response: {
        jsonrpc: "2.0",
        id: 2,
        result: {
          resultType: "complete",
          tools: [
            {
              name: "search_incidents",
              description: "Search active incidents by service or severity",
              inputSchema: {
                type: "object",
                properties: { service: { type: "string" } },
                required: ["service"],
              },
            },
            {
              name: "escalate_incident",
              description: "Escalate an incident to P1",
              inputSchema: {
                type: "object",
                properties: {
                  incident_id: { type: "string" },
                  reason: { type: "string" },
                },
                required: ["incident_id", "reason"],
              },
            },
          ],
          ttlMs: 300000,
          cacheScope: "public",
        },
      },
      note:
        "ttlMs and cacheScope say how long the client may keep the list and whether users may share it. Tool schemas come from tools/list, which can return a different list later, so pin their fingerprints and re-check them before invocation to block rug pulls.",
      label: "EXAMPLE · SIMULATED",
    },
    {
      step: 3,
      title: "3. Tool Invocation (tools/call)",
      description:
        "The host model selects a tool; the client POSTs tools/call with arguments and the same per-request _meta.",
      request: {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "search_incidents",
          arguments: { service: "auth-gateway" },
          _meta: requestMeta(),
        },
      },
      response: {
        jsonrpc: "2.0",
        id: 3,
        result: {
          resultType: "complete",
          content: [
            {
              type: "text",
              text: '{"service":"auth-gateway","activeIncidents":2,"status":"elevated_error_rates"}',
            },
          ],
          isError: false,
        },
      },
      note:
        "A tool that runs but cannot finish its job returns a normal result with isError: true, not a JSON-RPC error.",
      label: "EXAMPLE · SIMULATED",
    },
    {
      step: 4,
      title: "4. Error Trapping & Method Validation",
      description:
        "Unknown tool names and unknown methods use different channels; remote HTTP also distinguishes authentication failures.",
      request: {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "drop_tables",
          arguments: {},
          _meta: requestMeta(),
        },
      },
      response: {
        jsonrpc: "2.0",
        id: 4,
        error: {
          code: -32602,
          message: "Unknown tool: drop_tables",
        },
      },
      note:
        'Unknown tool = -32602 Invalid params; unknown method = -32601; tool execution failure = result with isError true. Over HTTP, 401 means a missing or invalid bearer token and 403 carries WWW-Authenticate: Bearer error="insufficient_scope" with the minimum scope.',
      label: "EXAMPLE · SIMULATED",
    },
  ];

  var currentStage = 0;

  function render() {
    var stage = STAGES[currentStage];

    var titleEl = root.querySelector("[data-mcp='title']");
    var descEl = root.querySelector("[data-mcp='desc']");
    var reqEl = root.querySelector("[data-mcp='request']");
    var resEl = root.querySelector("[data-mcp='response']");
    var noteEl = root.querySelector("[data-mcp='note']");
    var badge = root.querySelector("[data-mcp='step-badge']");
    var labelEl = root.querySelector("[data-mcp='label']");

    if (titleEl) titleEl.textContent = stage.title;
    if (descEl) descEl.textContent = stage.description;
    if (reqEl) reqEl.textContent = JSON.stringify(stage.request, null, 2);
    if (resEl) resEl.textContent = JSON.stringify(stage.response, null, 2);
    if (noteEl) noteEl.textContent = stage.note;
    if (labelEl) labelEl.textContent = stage.label;
    if (badge) badge.textContent = "Stage " + stage.step + " of " + STAGES.length;

    var prevBtn = root.querySelector("[data-action='prev']");
    var nextBtn = root.querySelector("[data-action='next']");
    if (prevBtn) prevBtn.disabled = currentStage === 0;
    if (nextBtn) nextBtn.disabled = currentStage === STAGES.length - 1;
  }

  root.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-action]");
    if (!btn) return;

    var action = btn.getAttribute("data-action");
    if (action === "next" && currentStage < STAGES.length - 1) {
      currentStage++;
      render();
    } else if (action === "prev" && currentStage > 0) {
      currentStage--;
      render();
    } else if (action === "reset") {
      currentStage = 0;
      render();
    }
  });

  render();
})();
