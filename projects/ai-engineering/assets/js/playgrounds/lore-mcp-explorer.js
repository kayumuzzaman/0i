/**
 * Chapter 40 Playground: Lore MCP JSON-RPC Protocol & Ambient Job Explorer
 *
 * Demonstrates:
 * - Scoped OAuth Bearer token generation.
 * - Model Context Protocol (MCP) JSON-RPC 2.0 message dispatch (tools/list, tools/call).
 * - Scope permission enforcement and error responses.
 * - Simulated voice transcription and ambient scheduled digests.
 */

(function () {
  const container = document.getElementById("lore-mcp-explorer");
  if (!container) return;

  container.innerHTML = `
    <p class="hint"><span class="example-tag">EXAMPLE</span> Simulated Lore data, scores and timings written for this book — not measured from a live deployment.</p>
    <div class="playground-card" style="border: 1px solid var(--color-border); border-radius: 8px; padding: 1.25rem; background: var(--color-surface); margin: 1.5rem 0;">
      <h3 style="margin-top: 0; margin-bottom: 0.75rem;">Interactive Model Context Protocol (MCP) &amp; Ambient Explorer</h3>
      <p style="font-size: 0.95rem; color: var(--color-text-muted); margin-bottom: 1.25rem;">
        Inspect Lore's external MCP interface: generate scoped OAuth Bearer tokens, dispatch JSON-RPC 2.0 messages, observe scope gating, and test scheduled ambient digest jobs.
      </p>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 1rem; margin-bottom: 1.25rem;">
        <div>
          <label for="mcp-client-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">MCP Client &amp; Scope Grant</label>
          <select id="mcp-client-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="cursor">Cursor IDE · Scope: tools:read</option>
            <option value="slackbot">Slack Channel Bot · Scope: tools:read tools:execute</option>
            <option value="scheduler">Cloud Scheduler · Scope: ambient:jobs</option>
          </select>
        </div>

        <div>
          <label for="mcp-action-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">JSON-RPC Method Call</label>
          <select id="mcp-action-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="list">tools/list (Inspect available tools)</option>
            <option value="read_runbook">tools/call: read_runbook (Requires tools:read)</option>
            <option value="restart_pods">tools/call: restart_pods (Requires tools:execute)</option>
            <option value="voice_transcribe">multimodal: transcribe_audio</option>
            <option value="ambient_digest">ambient: generate_digest (Requires ambient:jobs)</option>
          </select>
        </div>
      </div>

      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1.25rem;">
        <button type="button" id="btn-send-mcp" class="btn" style="padding: 0.5rem 1rem; background: var(--color-primary, var(--link)); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Send JSON-RPC Message
        </button>
        <button type="button" id="btn-reset-mcp" class="btn" style="padding: 0.5rem 1rem; background: transparent; border: 1px solid var(--color-border); border-radius: 4px; cursor: pointer; color: var(--color-text);">
          Reset
        </button>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 1rem;">
        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted);">Inbound Request Envelope</h4>
          <div id="mcp-req-display" style="border: 1px solid var(--color-border); border-radius: 4px; padding: 0.75rem; background: var(--color-bg); font-family: var(--font-mono, monospace); font-size: 0.85rem; min-height: 140px; white-space: pre-wrap;">
            Select method and click "Send JSON-RPC Message"...
          </div>
        </div>

        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted);">Lore Server Response</h4>
          <div id="mcp-res-display" role="log" aria-live="polite" style="border: 1px solid var(--color-border); border-radius: 4px; padding: 0.75rem; background: var(--color-bg); font-family: var(--font-mono, monospace); font-size: 0.85rem; min-height: 140px; white-space: pre-wrap;">
            Awaiting dispatch...
          </div>
        </div>
      </div>
    </div>
  `;

  const clientScopes = {
    cursor: ["tools:read"],
    slackbot: ["tools:read", "tools:execute"],
    scheduler: ["ambient:jobs"],
  };

  const clientSelect = document.getElementById("mcp-client-select");
  const actionSelect = document.getElementById("mcp-action-select");
  const btnSend = document.getElementById("btn-send-mcp");
  const btnReset = document.getElementById("btn-reset-mcp");
  const reqDisplay = document.getElementById("mcp-req-display");
  const resDisplay = document.getElementById("mcp-res-display");

  btnSend.addEventListener("click", () => {
    const clientKey = clientSelect.value;
    const scopes = clientScopes[clientKey];
    const action = actionSelect.value;
    const token = `mcp_bearer_${clientKey}_xyz`;

    let reqObj = {};
    let resObj = {};

    if (action === "list") {
      reqObj = { jsonrpc: "2.0", id: 101, method: "tools/list" };
      resObj = {
        jsonrpc: "2.0",
        id: 101,
        result: {
          tools: [
            { name: "read_runbook", description: "Fetch incident runbook", requiredScope: "tools:read" },
            { name: "restart_pods", description: "Restart Kubernetes pods", requiredScope: "tools:execute" },
          ],
        },
      };
    } else if (action === "read_runbook") {
      reqObj = {
        jsonrpc: "2.0",
        id: 102,
        method: "tools/call",
        params: { name: "read_runbook", arguments: { service: "kafka-broker" } },
      };
      if (scopes.includes("tools:read")) {
        resObj = {
          jsonrpc: "2.0",
          id: 102,
          result: { content: [{ type: "text", text: "Runbook: Restart consumer group if lag > 10000 ms." }] },
        };
      } else {
        resObj = {
          jsonrpc: "2.0",
          id: 102,
          error: { code: -32003, message: "Forbidden: token lacks required scope 'tools:read'" },
        };
      }
    } else if (action === "restart_pods") {
      reqObj = {
        jsonrpc: "2.0",
        id: 103,
        method: "tools/call",
        params: { name: "restart_pods", arguments: { deployment: "auth-service" } },
      };
      if (scopes.includes("tools:execute")) {
        resObj = {
          jsonrpc: "2.0",
          id: 103,
          result: { content: [{ type: "text", text: "Pods in deployment 'auth-service' rolling restart initiated." }] },
        };
      } else {
        resObj = {
          jsonrpc: "2.0",
          id: 103,
          error: { code: -32003, message: "Forbidden: token lacks required scope 'tools:execute'" },
        };
      }
    } else if (action === "voice_transcribe") {
      reqObj = {
        jsonrpc: "2.0",
        id: 104,
        method: "multimodal/transcribe",
        params: { audioBytesLength: 48000, codec: "pcm_16k" },
      };
      resObj = {
        jsonrpc: "2.0",
        id: 104,
        result: { transcript: "Operator note: Auth latency elevated after canary deployment.", confidence: 0.98 },
      };
    } else if (action === "ambient_digest") {
      reqObj = {
        jsonrpc: "2.0",
        id: 105,
        method: "ambient/generate_digest",
        params: { teamId: "platform", cronWindow: "24h" },
      };
      if (scopes.includes("ambient:jobs")) {
        resObj = {
          jsonrpc: "2.0",
          id: 105,
          result: {
            digestId: "digest_platform_20261123",
            summary: "24h Ambient Digest: 14 telemetry alerts reviewed. 0 critical downtime.",
            status: "DRAFT_READY",
          },
        };
      } else {
        resObj = {
          jsonrpc: "2.0",
          id: 105,
          error: { code: -32003, message: "Forbidden: token lacks required scope 'ambient:jobs'" },
        };
      }
    }

    reqDisplay.textContent = `Authorization: Bearer ${token}\n\n` + JSON.stringify(reqObj, null, 2);
    resDisplay.textContent = JSON.stringify(resObj, null, 2);
  });

  btnReset.addEventListener("click", () => {
    clientSelect.value = "cursor";
    actionSelect.value = "list";
    reqDisplay.textContent = "Select method and click \"Send JSON-RPC Message\"...";
    resDisplay.textContent = "Awaiting dispatch...";
  });
})();
