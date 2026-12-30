/**
 * Chapter 35 Playground: Canary Rollout & Deployment Gateway Simulator
 *
 * Simulates:
 * - Weighted traffic splitting with deterministic user hashing.
 * - Live error-rate monitoring on candidate model versions.
 * - Automated instant circuit trip / rollback on SLO breach.
 */

(function () {
  const container = document.getElementById("canary-rollout-simulator");
  if (!container) return;

  container.innerHTML = `
    <div class="playground-card" style="border: 1px solid var(--color-border); border-radius: 8px; padding: 1.25rem; background: var(--color-surface); margin: 1.5rem 0;">
      <h3 style="margin-top: 0; margin-bottom: 0.75rem;">Interactive Canary Rollout &amp; Traffic Gateway</h3>
      <p style="font-size: 0.95rem; color: var(--color-text-muted); margin-bottom: 1.25rem;">
        Observe automated progressive delivery and instantaneous circuit-breaker rollback when candidate models breach error budget thresholds.
      </p>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 1rem; margin-bottom: 1.25rem;">
        <div>
          <label for="canary-weight-slider" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">
            Canary Weight: <span id="canary-weight-label">20%</span>
          </label>
          <input type="range" id="canary-weight-slider" min="0" max="100" step="5" value="20" style="width: 100%;">
        </div>

        <div>
          <label for="error-threshold-slider" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">
            Rollback Threshold: <span id="error-threshold-label">15%</span>
          </label>
          <input type="range" id="error-threshold-slider" min="5" max="40" step="5" value="15" style="width: 100%;">
        </div>

        <div>
          <label for="candidate-behavior-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Candidate Health</label>
          <select id="candidate-behavior-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="healthy">Healthy (1% sporadic error)</option>
            <option value="degraded">Degraded (25% intermittent error)</option>
            <option value="failing">Catastrophic (75% error spike)</option>
          </select>
        </div>
      </div>

      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1.25rem;">
        <button type="button" id="btn-run-canary-traffic" class="btn" style="padding: 0.5rem 1rem; background: var(--color-primary, var(--fig-sig)); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Route 25 Requests
        </button>
        <button type="button" id="btn-manual-rollback" class="btn" style="padding: 0.5rem 1rem; background: var(--fig-fault); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Manual Emergency Rollback
        </button>
        <button type="button" id="btn-reset-canary" class="btn" style="padding: 0.5rem 1rem; background: transparent; border: 1px solid var(--color-border); border-radius: 4px; cursor: pointer; color: var(--color-text);">
          Reset Deployment
        </button>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap: 0.75rem; margin-bottom: 1.25rem;">
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.75rem; color: var(--color-text-muted); text-transform: uppercase;">Gateway Status</div>
          <div id="stat-gateway-status" style="font-size: 1.2rem; font-weight: 700; color: var(--fig-store-ink); margin-top: 0.25rem;">ROUTING</div>
        </div>
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.75rem; color: var(--color-text-muted); text-transform: uppercase;">Baseline Calls</div>
          <div id="stat-baseline-calls" style="font-size: 1.2rem; font-weight: 700; margin-top: 0.25rem;">0</div>
        </div>
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.75rem; color: var(--color-text-muted); text-transform: uppercase;">Canary Calls</div>
          <div id="stat-canary-calls" style="font-size: 1.2rem; font-weight: 700; margin-top: 0.25rem;">0</div>
        </div>
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.75rem; color: var(--color-text-muted); text-transform: uppercase;">Candidate Error Rate</div>
          <div id="stat-candidate-error-rate" style="font-size: 1.2rem; font-weight: 700; color: var(--fig-store-ink); margin-top: 0.25rem;">0.0%</div>
        </div>
      </div>

      <div style="font-weight: 600; font-size: 0.85rem; margin-bottom: 0.4rem;">Deployment &amp; Routing Event Stream:</div>
      <div id="canary-log-stream" tabindex="0" role="region" aria-label="Canary deployment event log" style="height: 180px; overflow-y: auto; background: var(--paper-2); color: var(--card); font-family: monospace; font-size: 0.8rem; padding: 0.75rem; border-radius: 6px; border: 1px solid var(--color-border);">
        <div style="color: var(--soft);">[System ready] Gateway initialized. Baseline: v1.0.0, Candidate: v1.1.0-rc1.</div>
      </div>
    </div>
  `;

  const weightSlider = document.getElementById("canary-weight-slider");
  const weightLabel = document.getElementById("canary-weight-label");
  const threshSlider = document.getElementById("error-threshold-slider");
  const threshLabel = document.getElementById("error-threshold-label");
  const behaviorSelect = document.getElementById("candidate-behavior-select");

  const btnRun = document.getElementById("btn-run-canary-traffic");
  const btnRollback = document.getElementById("btn-manual-rollback");
  const btnReset = document.getElementById("btn-reset-canary");

  const statStatus = document.getElementById("stat-gateway-status");
  const statBaseline = document.getElementById("stat-baseline-calls");
  const statCanary = document.getElementById("stat-canary-calls");
  const statErrRate = document.getElementById("stat-candidate-error-rate");
  const logStream = document.getElementById("canary-log-stream");

  let state = {
    canaryPercent: 20,
    threshold: 15,
    baselineCalls: 0,
    canaryCalls: 0,
    canaryErrors: 0,
    isRolledBack: false,
    reqCount: 0,
  };

  function appendLog(msg, color) {
    const line = document.createElement("div");
    if (color) line.style.color = color;
    line.textContent = msg;
    logStream.appendChild(line);
    logStream.scrollTop = logStream.scrollHeight;
  }

  function hashUser(id) {
    let hash = 0;
    for (let i = 0; i < id.length; i++) {
      hash = (hash << 5) - hash + id.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash) % 100;
  }

  function updateUI() {
    statBaseline.textContent = state.baselineCalls;
    statCanary.textContent = state.canaryCalls;

    const rate = state.canaryCalls > 0 ? (state.canaryErrors / state.canaryCalls) * 100 : 0;
    statErrRate.textContent = `${rate.toFixed(1)}%`;

    if (state.isRolledBack) {
      statStatus.textContent = "ROLLED BACK";
      statStatus.style.color = "var(--fig-fault-ink)";
      statErrRate.style.color = "var(--fig-fault-ink)";
    } else {
      statStatus.textContent = "ROUTING";
      statStatus.style.color = "var(--fig-store-ink)";
      statErrRate.style.color = rate >= state.threshold ? "var(--fig-fault-ink)" : "var(--fig-store-ink)";
    }
  }

  weightSlider.addEventListener("input", (e) => {
    state.canaryPercent = parseInt(e.target.value, 10);
    weightLabel.textContent = `${state.canaryPercent}%`;
  });

  threshSlider.addEventListener("input", (e) => {
    state.threshold = parseInt(e.target.value, 10);
    threshLabel.textContent = `${state.threshold}%`;
  });

  btnRun.addEventListener("click", () => {
    const behavior = behaviorSelect.value;
    const errProb = behavior === "failing" ? 0.75 : behavior === "degraded" ? 0.25 : 0.01;

    for (let i = 0; i < 25; i++) {
      state.reqCount++;
      const user = `usr_${Math.floor(Math.random() * 1000)}`;
      const bucket = hashUser(user);

      if (!state.isRolledBack && bucket < state.canaryPercent) {
        state.canaryCalls++;
        const hasError = Math.random() < errProb;
        if (hasError) {
          state.canaryErrors++;
          appendLog(`[Req #${state.reqCount}] ${user} -> v1.1.0-rc1: 500 Model Inference Error!`, "var(--fig-fault)");
        } else {
          appendLog(`[Req #${state.reqCount}] ${user} -> v1.1.0-rc1: 200 OK (310ms)`, "var(--fig-sig)");
        }

        // Check error budget
        const currentRate = (state.canaryErrors / state.canaryCalls) * 100;
        if (!state.isRolledBack && state.canaryCalls >= 5 && currentRate >= state.threshold) {
          state.isRolledBack = true;
          appendLog(`🚨 AUTO-ROLLBACK TRIGGERED: Error rate reached ${currentRate.toFixed(1)}% (Threshold: ${state.threshold}%)! Shunting 100% traffic to v1.0.0.`, "var(--fig-fault)");
        }
      } else {
        state.baselineCalls++;
        appendLog(`[Req #${state.reqCount}] ${user} -> v1.0.0: 200 OK (390ms)`, "var(--fig-store-ink)");
      }
    }
    updateUI();
  });

  btnRollback.addEventListener("click", () => {
    state.isRolledBack = true;
    appendLog("⚠️ MANUAL EMERGENCY ROLLBACK: Operator initiated traffic drain. All requests diverted to baseline v1.0.0.", "var(--warn)");
    updateUI();
  });

  btnReset.addEventListener("click", () => {
    state = {
      canaryPercent: parseInt(weightSlider.value, 10),
      threshold: parseInt(threshSlider.value, 10),
      baselineCalls: 0,
      canaryCalls: 0,
      canaryErrors: 0,
      isRolledBack: false,
      reqCount: 0,
    };
    logStream.innerHTML = '<div style="color: var(--soft);">[Deployment Reset] Ready to route traffic.</div>';
    updateUI();
  });

  updateUI();
})();
