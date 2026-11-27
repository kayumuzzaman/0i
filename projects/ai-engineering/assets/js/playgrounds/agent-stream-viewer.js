/**
 * Chapter 37 Playground: Streaming Agent Terminal & Human Approval Gate
 *
 * Demonstrates:
 * - Server-Sent Events (SSE) streaming turns with token deltas.
 * - Human-in-the-loop tool approval gating.
 * - Mid-turn steering input injection.
 * - Resumable connection recovery using Last-Event-ID cursors.
 */

(function () {
  const container = document.getElementById("agent-stream-viewer");
  if (!container) return;

  container.innerHTML = `
    <div class="playground-card" style="border: 1px solid var(--color-border); border-radius: 8px; padding: 1.25rem; background: var(--color-surface); margin: 1.5rem 0;">
      <h3 style="margin-top: 0; margin-bottom: 0.75rem;">Interactive Streaming Agent Terminal &amp; Approval Gateway</h3>
      <p style="font-size: 0.95rem; color: var(--color-text-muted); margin-bottom: 1.25rem;">
        Observe asynchronous agent turn streaming, human-in-the-loop tool approval gates, mid-stream steering interrupts, and cursor-based reconnection recovery.
      </p>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 1rem; margin-bottom: 1.25rem;">
        <div>
          <label for="stream-steering-input" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Mid-Turn Steering Instruction</label>
          <input type="text" id="stream-steering-input" value="Skip cache clearing step" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
        </div>

        <div>
          <label for="channel-format-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Channel Surface</label>
          <select id="channel-format-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="web-sse">Web Browser (Raw SSE Stream)</option>
            <option value="slack-block">Slack Channel (Block Kit UI)</option>
            <option value="teams-card">Microsoft Teams (Adaptive Card)</option>
          </select>
        </div>
      </div>

      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1.25rem;">
        <button type="button" id="btn-start-stream" class="btn" style="padding: 0.5rem 1rem; background: var(--fig-sig); color: var(--on-accent); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Start Streaming Turn
        </button>
        <button type="button" id="btn-inject-steer" class="btn" style="padding: 0.5rem 1rem; background: var(--fig-async); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Inject Steering Feedback
        </button>
        <button type="button" id="btn-reconnect-stream" class="btn" style="padding: 0.5rem 1rem; background: var(--fig-sig); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Simulate Reconnect (Resume)
        </button>
        <button type="button" id="btn-reset-stream" class="btn" style="padding: 0.5rem 1rem; background: transparent; border: 1px solid var(--color-border); border-radius: 4px; cursor: pointer; color: var(--color-text);">
          Reset
        </button>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap: 0.75rem; margin-bottom: 1.25rem;">
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.75rem; color: var(--color-text-muted); text-transform: uppercase;">Session State</div>
          <div id="stat-stream-state" style="font-size: 1.1rem; font-weight: 700; color: var(--fig-store-ink); margin-top: 0.25rem;">IDLE</div>
        </div>
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.75rem; color: var(--color-text-muted); text-transform: uppercase;">Stream Cursor</div>
          <div id="stat-stream-cursor" style="font-size: 1.1rem; font-weight: 700; margin-top: 0.25rem;">0</div>
        </div>
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.75rem; color: var(--color-text-muted); text-transform: uppercase;">Buffered Events</div>
          <div id="stat-buffered-events" style="font-size: 1.1rem; font-weight: 700; margin-top: 0.25rem;">0</div>
        </div>
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.75rem; color: var(--color-text-muted); text-transform: uppercase;">Replayed Events</div>
          <div id="stat-replayed-events" style="font-size: 1.1rem; font-weight: 700; color: var(--fig-sig); margin-top: 0.25rem;">0</div>
        </div>
      </div>

      <!-- Human-in-the-Loop Approval Card (hidden by default) -->
      <div id="approval-gate-banner" style="display: none; background: color-mix(in srgb, var(--warn) 12%, transparent); border: 1px solid var(--warn); border-radius: 6px; padding: 0.75rem 1rem; margin-bottom: 1.25rem;">
        <div style="font-weight: 700; color: var(--warn); margin-bottom: 0.25rem;">⚠️ High-Privilege Tool Approval Required</div>
        <div id="approval-gate-msg" style="font-size: 0.9rem; color: var(--warn); margin-bottom: 0.5rem;">The agent requested: <code>drop_staging_indexes(force=True)</code></div>
        <div style="display: flex; gap: 0.5rem;">
          <button type="button" id="btn-approve-gate" class="btn" style="padding: 0.35rem 0.8rem; background: var(--ok); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600; font-size: 0.85rem;">
            Approve Tool Call
          </button>
          <button type="button" id="btn-deny-gate" class="btn" style="padding: 0.35rem 0.8rem; background: var(--bad); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600; font-size: 0.85rem;">
            Deny &amp; Abort
          </button>
        </div>
      </div>

      <div style="font-weight: 600; font-size: 0.85rem; margin-bottom: 0.4rem;">Live Stream Protocol Terminal:</div>
      <div id="stream-terminal" tabindex="0" role="region" aria-label="Streaming agent conversation terminal" style="height: 200px; overflow-y: auto; background: var(--paper-2); color: var(--card); font-family: monospace; font-size: 0.8rem; padding: 0.75rem; border-radius: 6px; border: 1px solid var(--color-border);">
        <div style="color: var(--soft);">[Ready] Click "Start Streaming Turn" to initiate connection.</div>
      </div>
    </div>
  `;

  const btnStart = document.getElementById("btn-start-stream");
  const btnSteer = document.getElementById("btn-inject-steer");
  const btnReconnect = document.getElementById("btn-reconnect-stream");
  const btnReset = document.getElementById("btn-reset-stream");

  const steerInput = document.getElementById("stream-steering-input");
  const channelSelect = document.getElementById("channel-format-select");

  const statState = document.getElementById("stat-stream-state");
  const statCursor = document.getElementById("stat-stream-cursor");
  const statBuffered = document.getElementById("stat-buffered-events");
  const statReplayed = document.getElementById("stat-replayed-events");

  const approvalBanner = document.getElementById("approval-gate-banner");
  const btnApprove = document.getElementById("btn-approve-gate");
  const btnDeny = document.getElementById("btn-deny-gate");
  const terminal = document.getElementById("stream-terminal");

  let events = [];
  let currentCursor = 0;
  let replayedCount = 0;
  let isAwaitingApproval = false;

  function appendTerminal(line, color) {
    const el = document.createElement("div");
    if (color) el.style.color = color;
    el.textContent = line;
    terminal.appendChild(el);
    terminal.scrollTop = terminal.scrollHeight;
  }

  function emitEvent(type, payload) {
    const id = events.length + 1;
    const evt = { id, type, payload };
    events.push(evt);
    currentCursor = id;
    statCursor.textContent = currentCursor;
    statBuffered.textContent = events.length;

    const surface = channelSelect.value;
    if (surface === "web-sse") {
      appendTerminal(`id: ${id} | event: ${type} | data: ${JSON.stringify(payload)}`, "var(--fig-sig)");
    } else if (surface === "slack-block") {
      appendTerminal(`[Slack Block] ${type.toUpperCase()}: ${payload.text || payload.name || JSON.stringify(payload)}`, "var(--ok)");
    } else {
      appendTerminal(`[Teams Card] ${type.toUpperCase()}: ${payload.text || payload.name || JSON.stringify(payload)}`, "var(--fig-async)");
    }
    return evt;
  }

  btnStart.addEventListener("click", () => {
    statState.textContent = "STREAMING";
    statState.style.color = "var(--fig-sig)";

    // 1. Emits initial reasoning deltas
    emitEvent("text-delta", { text: "Analyzing system telemetry and dependencies..." });
    emitEvent("text-delta", { text: "Preparing to execute database migration tool..." });

    // 2. Emits approval-required event
    emitEvent("approval-required", {
      tool: "drop_staging_indexes",
      callId: "call_m9_prod",
      risk: "HIGH",
    });

    isAwaitingApproval = true;
    statState.textContent = "WAITING APPROVAL";
    statState.style.color = "var(--warn)";
    approvalBanner.style.display = "block";
    appendTerminal("⏸️ [APPROVAL GATE] Execution paused: human approval required before proceeding.", "var(--warn)");
  });

  btnApprove.addEventListener("click", () => {
    if (!isAwaitingApproval) return;
    isAwaitingApproval = false;
    approvalBanner.style.display = "none";
    statState.textContent = "STREAMING";
    statState.style.color = "var(--fig-sig)";

    emitEvent("tool-result", {
      callId: "call_m9_prod",
      status: "APPROVED",
      result: "Indexes dropped successfully (took 140ms).",
    });
    emitEvent("finish", { reason: "turn_complete" });

    statState.textContent = "FINISHED";
    statState.style.color = "var(--fig-store-ink)";
  });

  btnDeny.addEventListener("click", () => {
    if (!isAwaitingApproval) return;
    isAwaitingApproval = false;
    approvalBanner.style.display = "none";

    emitEvent("tool-result", {
      callId: "call_m9_prod",
      status: "REJECTED",
      reason: "User denied permission to drop staging indexes.",
    });
    emitEvent("finish", { reason: "aborted_by_user" });

    statState.textContent = "FINISHED";
    statState.style.color = "var(--bad)";
  });

  btnSteer.addEventListener("click", () => {
    const text = steerInput.value.trim();
    if (!text) return;
    emitEvent("steering-injected", { instruction: text });
    appendTerminal(`⚡ [STEERING INJECTED] User provided mid-turn guidance: "${text}"`, "var(--fig-async)");
  });

  btnReconnect.addEventListener("click", () => {
    const resumeCursor = Math.max(0, currentCursor - 2);
    appendTerminal(`🔌 [DISCONNECT] Connection lost. Re-establishing SSE with Last-Event-ID: ${resumeCursor}...`, "var(--bad)");

    const replayed = events.filter((e) => e.id > resumeCursor);
    replayedCount += replayed.length;
    statReplayed.textContent = replayedCount;

    replayed.forEach((e) => {
      appendTerminal(`🔁 [REPLAY] id: ${e.id} | event: ${e.type} | data: ${JSON.stringify(e.payload)}`, "var(--warn)");
    });
    appendTerminal("✅ [RESUMED] Stream connection restored without dropped tokens.", "var(--ok)");
  });

  btnReset.addEventListener("click", () => {
    events = [];
    currentCursor = 0;
    replayedCount = 0;
    isAwaitingApproval = false;
    approvalBanner.style.display = "none";
    statState.textContent = "IDLE";
    statState.style.color = "var(--fig-store-ink)";
    statCursor.textContent = "0";
    statBuffered.textContent = "0";
    statReplayed.textContent = "0";
    terminal.innerHTML = '<div style="color: var(--soft);">[Reset] Stream initialized and ready.</div>';
  });
})();
