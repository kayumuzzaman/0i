/**
 * Chapter 39 Playground: Lore ReAct Agent & Idempotent Tool Execution Debugger
 *
 * Demonstrates:
 * - ReAct turn loop execution (Thought -> Action -> Observation -> Final Answer).
 * - Human-in-the-loop approval gating for mutating actions.
 * - Dry run simulation mode.
 * - Idempotency store deduplication on duplicate client requests.
 */

(function () {
  const container = document.getElementById("lore-agent-debugger");
  if (!container) return;

  container.innerHTML = `
    <p class="hint"><span class="example-tag">EXAMPLE</span> Simulated Lore data, scores and timings written for this book — not measured from a live deployment.</p>
    <div class="playground-card" style="border: 1px solid var(--color-border); border-radius: 8px; padding: 1.25rem; background: var(--color-surface); margin: 1.5rem 0;">
      <h3 style="margin-top: 0; margin-bottom: 0.75rem;">Interactive ReAct Agent &amp; Idempotency Debugger</h3>
      <p style="font-size: 0.95rem; color: var(--color-text-muted); margin-bottom: 1.25rem;">
        Observe autonomous tool selection, simulate safe dry runs, approve high-impact mutations, and test how idempotency keys prevent duplicate side-effects during retries.
      </p>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 1rem; margin-bottom: 1.25rem;">
        <div>
          <label for="agent-task-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Target Objective</label>
          <select id="agent-task-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="diagnose">Read-Only: Check cluster memory &amp; error logs</option>
            <option value="restart">Mutating: Restart auth-service deployment pods</option>
            <option value="drop">Destructive: Drop stale database partition p_2024_01</option>
          </select>
        </div>

        <div>
          <label for="agent-mode-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Execution Safety Mode</label>
          <select id="agent-mode-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="normal">Normal Execution (Gated)</option>
            <option value="dryrun">Dry Run (Simulation Only)</option>
          </select>
        </div>
      </div>

      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1.25rem;">
        <button type="button" id="btn-run-turn" class="btn" style="padding: 0.5rem 1rem; background: var(--color-primary, var(--link)); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Execute Agent Turn
        </button>
        <button type="button" id="btn-retry-idempotent" class="btn" style="padding: 0.5rem 1rem; background: var(--book-ink); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Replay Last Request (Test Idempotency)
        </button>
        <button type="button" id="btn-reset-agent" class="btn" style="padding: 0.5rem 1rem; background: transparent; border: 1px solid var(--color-border); border-radius: 4px; cursor: pointer; color: var(--color-text);">
          Reset
        </button>
      </div>

      <div id="agent-approval-box" style="display: none; border: 1px solid var(--warn); background: color-mix(in srgb, var(--warn) 10%, transparent); border-radius: 6px; padding: 1rem; margin-bottom: 1.25rem;">
        <div style="font-weight: bold; color: var(--warn); margin-bottom: 0.5rem;">⚠️ Human Approval Required for Mutation</div>
        <div id="approval-desc" style="font-size: 0.9rem; margin-bottom: 0.75rem;"></div>
        <div style="display: flex; gap: 0.5rem;">
          <button type="button" id="btn-approve" class="btn" style="padding: 0.4rem 0.8rem; background: var(--ok); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: bold;">Approve Execution</button>
          <button type="button" id="btn-reject" class="btn" style="padding: 0.4rem 0.8rem; background: var(--bad); color: var(--card); border: none; border-radius: 4px; cursor: pointer;">Reject Action</button>
        </div>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 1rem;">
        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted);">ReAct Reasoning Trace</h4>
          <div id="agent-trace-display" role="log" aria-live="polite" style="border: 1px solid var(--color-border); border-radius: 4px; padding: 0.75rem; background: var(--color-bg); font-family: var(--font-mono, monospace); font-size: 0.85rem; min-height: 140px; max-height: 260px; overflow-y: auto;">
            Click "Execute Agent Turn" to begin...
          </div>
        </div>

        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted);">Idempotency Store State</h4>
          <div id="agent-store-display" style="border: 1px solid var(--color-border); border-radius: 4px; padding: 0.75rem; background: var(--color-bg); font-family: var(--font-mono, monospace); font-size: 0.85rem; min-height: 140px;">
            No stored execution keys.
          </div>
        </div>
      </div>
    </div>
  `;

  let pendingAction = null;
  let lastUsedKey = null;
  let executionCount = 0;
  const store = {};

  const taskSelect = document.getElementById("agent-task-select");
  const modeSelect = document.getElementById("agent-mode-select");
  const btnRun = document.getElementById("btn-run-turn");
  const btnRetry = document.getElementById("btn-retry-idempotent");
  const btnReset = document.getElementById("btn-reset-agent");
  const approvalBox = document.getElementById("agent-approval-box");
  const approvalDesc = document.getElementById("approval-desc");
  const btnApprove = document.getElementById("btn-approve");
  const btnReject = document.getElementById("btn-reject");
  const traceDisplay = document.getElementById("agent-trace-display");
  const storeDisplay = document.getElementById("agent-store-display");

  function updateStoreDisplay() {
    const keys = Object.keys(store);
    if (keys.length === 0) {
      storeDisplay.innerHTML = "<em>No stored execution keys.</em>";
      return;
    }
    let html = "";
    for (const k of keys) {
      html += `<div style="margin-bottom: 0.4rem; padding-bottom: 0.3rem; border-bottom: 1px dashed var(--color-border);">
        <strong>${k}</strong>:<br>
        &nbsp;Result: ${store[k].result}<br>
        &nbsp;Exec Count: ${store[k].count}
      </div>`;
    }
    storeDisplay.innerHTML = html;
  }

  function appendTrace(text) {
    traceDisplay.innerHTML += `<div>${text}</div>`;
    traceDisplay.scrollTop = traceDisplay.scrollHeight;
  }

  btnRun.addEventListener("click", () => {
    const task = taskSelect.value;
    const isDryRun = modeSelect.value === "dryrun";
    const key = `key_${task}_20261123`;
    lastUsedKey = key;

    traceDisplay.innerHTML = "";
    appendTrace(`<strong>[TURN START]</strong> Goal: ${task}`);

    if (task === "diagnose") {
      appendTrace("<strong>Thought:</strong> Diagnosing cluster state using read-only probe.");
      appendTrace("<strong>Action:</strong> check_cluster_memory(region='us-east-1')");
      appendTrace("<strong>Observation:</strong> Memory consumption at 62%, error rate &lt; 0.01%");
      appendTrace("<strong>Final Answer:</strong> Cluster is healthy; no mitigation required.");
      return;
    }

    if (isDryRun) {
      appendTrace("<strong>Thought:</strong> Dry run mode enabled. Simulating action without mutation.");
      appendTrace(`<strong>Action (Dry Run):</strong> ${task === "restart" ? "restart_pods(auth-service)" : "drop_partition(p_2024_01)"}`);
      appendTrace("<strong>Observation:</strong> [DRY-RUN] Simulation successful. 0 database rows altered.");
      appendTrace("<strong>Final Answer:</strong> Plan verified safely.");
      return;
    }

    // Check idempotency store first
    if (store[key]) {
      appendTrace(`<strong>[IDEMPOTENT HIT]</strong> Key '${key}' already processed!`);
      appendTrace(`<strong>Observation (From Store):</strong> ${store[key].result}`);
      appendTrace(`<strong>Final Answer:</strong> Replayed previously executed result without side effect.`);
      return;
    }

    // Gated tool requires approval
    pendingAction = { task, key };
    approvalBox.style.display = "block";
    approvalDesc.textContent = `The agent wants to execute: ${task === "restart" ? "restart_deployment('auth-service')" : "drop_partition('p_2024_01')"}. This will mutate production state.`;
    appendTrace("<strong>Thought:</strong> Mutation detected. Pausing agent turn in WAITING_APPROVAL state.");
  });

  btnApprove.addEventListener("click", () => {
    if (!pendingAction) return;
    approvalBox.style.display = "none";
    executionCount++;
    const resMsg = `[MUTATION EXECUTED] ${pendingAction.task === "restart" ? "Deployment restarted successfully" : "Partition dropped"} (Exec #${executionCount})`;
    store[pendingAction.key] = { result: resMsg, count: executionCount };

    appendTrace("<strong>[OPERATOR APPROVED]</strong> Action signed off by human.");
    appendTrace(`<strong>Observation:</strong> ${resMsg}`);
    appendTrace("<strong>Final Answer:</strong> Remediation applied successfully.");

    updateStoreDisplay();
    pendingAction = null;
  });

  btnReject.addEventListener("click", () => {
    if (!pendingAction) return;
    approvalBox.style.display = "none";
    appendTrace("<strong>[OPERATOR REJECTED]</strong> Action denied by human.");
    appendTrace("<strong>Observation:</strong> Operation aborted per human directive.");
    appendTrace("<strong>Final Answer:</strong> Aborted safely without side effects.");
    pendingAction = null;
  });

  btnRetry.addEventListener("click", () => {
    if (!lastUsedKey) {
      alert("Run an execution turn first to generate an idempotency key.");
      return;
    }
    traceDisplay.innerHTML = "";
    appendTrace(`<strong>[REPLAY REQUEST]</strong> Retrying with existing key: '${lastUsedKey}'`);

    if (store[lastUsedKey]) {
      appendTrace(`<strong>[IDEMPOTENT HIT]</strong> Matched stored key. Reusing previous mutation result.`);
      appendTrace(`<strong>Observation:</strong> ${store[lastUsedKey].result}`);
      appendTrace(`<strong>Verification:</strong> Total mutations executed remained at ${executionCount}.`);
    } else {
      appendTrace("<strong>[MISS]</strong> No stored result for this key.");
    }
  });

  btnReset.addEventListener("click", () => {
    pendingAction = null;
    lastUsedKey = null;
    executionCount = 0;
    for (const k in store) delete store[k];
    approvalBox.style.display = "none";
    traceDisplay.innerHTML = "Click \"Execute Agent Turn\" to begin...";
    updateStoreDisplay();
  });
})();
