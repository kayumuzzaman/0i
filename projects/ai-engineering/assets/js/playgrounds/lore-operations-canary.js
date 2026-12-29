/**
 * Chapter 43 Playground: Lore Operations & Canary Rollout Controller
 *
 * Demonstrates:
 * - Dynamic canary traffic routing percentage.
 * - Simulated error injection and automated circuit breaker rollback.
 * - Multi-tenant token quotas and cost attribution calculations.
 */

(function () {
  const container = document.getElementById("lore-operations-canary");
  if (!container) return;

  container.innerHTML = `
    <p class="hint"><span class="example-tag">EXAMPLE</span> Simulated Lore data, scores and timings written for this book — not measured from a live deployment.</p>
    <div class="playground-card" style="border: 1px solid var(--color-border); border-radius: 8px; padding: 1.25rem; background: var(--color-surface); margin: 1.5rem 0; box-sizing: border-box; max-width: 100%;">
      <h3 style="margin-top: 0; margin-bottom: 0.75rem;">Interactive Canary Rollout &amp; Quota Operations Controller</h3>
      <p style="font-size: 0.95rem; color: var(--color-text-muted); margin-bottom: 1.25rem;">
        Simulate Lore v7 production operations: adjust canary routing weight, trigger consecutive errors to observe automated circuit breaker rollback, and monitor tenant quota exhaustion.
      </p>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 1rem; margin-bottom: 1.25rem;">
        <div>
          <label for="canary-weight-slider" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">
            Canary Traffic Weight: <span id="canary-weight-label" style="font-family: var(--font-mono, monospace);">20%</span>
          </label>
          <input type="range" id="canary-weight-slider" min="0" max="100" step="5" value="20" style="width: 100%; margin-top: 0.4rem; box-sizing: border-box;">
        </div>

        <div>
          <label for="canary-tenant-quota" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Tenant Monthly Quota (Tokens)</label>
          <input type="number" id="canary-tenant-quota" value="10000" step="1000" aria-label="Tenant Monthly Quota" style="width: 100%; padding: 0.45rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text); font-family: var(--font-mono, monospace); box-sizing: border-box;">
        </div>
      </div>

      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1.25rem;">
        <button type="button" id="btn-dispatch-traffic" class="btn" style="padding: 0.5rem 1rem; background: var(--color-primary, var(--link)); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Dispatch 10 Queries
        </button>
        <button type="button" id="btn-inject-error" class="btn" style="padding: 0.5rem 1rem; background: var(--fig-fault); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Inject Canary Error
        </button>
        <button type="button" id="btn-reset-breaker" class="btn" style="padding: 0.5rem 1rem; background: transparent; border: 1px solid var(--color-border); border-radius: 4px; cursor: pointer; color: var(--color-text);">
          Reset Circuit Breaker
        </button>
      </div>

      <div id="canary-status-panel" style="padding: 1rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); font-size: 0.88rem; overflow-wrap: anywhere; box-sizing: border-box;">
        <div style="color: var(--color-text-muted);">Click <strong>Dispatch 10 Queries</strong> to simulate traffic routing across primary and canary models.</div>
      </div>
    </div>
  `;

  const weightSlider = document.getElementById("canary-weight-slider");
  const weightLabel = document.getElementById("canary-weight-label");
  const quotaInput = document.getElementById("canary-tenant-quota");
  const btnDispatch = document.getElementById("btn-dispatch-traffic");
  const btnInjectError = document.getElementById("btn-inject-error");
  const btnReset = document.getElementById("btn-reset-breaker");
  const panel = document.getElementById("canary-status-panel");

  let consecutiveErrors = 0;
  let circuitBreakerTripped = false;
  let tokensConsumed = 3200;
  let nextUser = 0;
  const TOKENS_PER_QUERY = 125;

  // The share is of users, not of requests: a stable hash puts a user in one of 100
  // buckets, so the same user always gets the same model (section 43.4).
  function bucketOf(user) {
    let hash = 2166136261;
    for (const char of user) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    return (hash >>> 0) % 100;
  }

  weightSlider.addEventListener("input", function () {
    weightLabel.textContent = weightSlider.value + "%";
  });

  btnReset.addEventListener("click", function () {
    consecutiveErrors = 0;
    circuitBreakerTripped = false;
    panel.innerHTML = `
      <div style="font-weight: 600; color: var(--fig-store-ink); margin-bottom: 0.5rem;">
        ✓ Circuit Breaker Reset to Healthy State
      </div>
      <p style="margin: 0; font-size: 0.85rem; color: var(--color-text-muted);">
        Canary traffic restored to configured weight (${weightSlider.value}%).
      </p>
    `;
  });

  btnInjectError.addEventListener("click", function () {
    consecutiveErrors++;
    if (consecutiveErrors >= 3) {
      circuitBreakerTripped = true;
    }

    if (circuitBreakerTripped) {
      panel.innerHTML = `
        <div style="font-weight: 700; color: var(--warn); margin-bottom: 0.5rem; font-size: 1rem;">
          🚨 CIRCUIT BREAKER TRIPPED: Automated Rollback Executed
        </div>
        <p style="margin: 0.25rem 0 0.5rem 0;">3 consecutive errors detected on canary release candidate. Circuit breaker tripped.</p>
        <div style="background: color-mix(in srgb, var(--fig-fault) 8%, transparent); padding: 0.75rem; border-radius: 4px; border-left: 3px solid var(--fig-fault); font-size: 0.82rem; font-family: var(--font-mono, monospace);">
          Action: 100% traffic diverted back to Primary (meta-llama-3.1-8b) · Error Rate: 100% on Canary
        </div>
      `;
    } else {
      panel.innerHTML = `
        <div style="font-weight: 600; color: var(--warn); margin-bottom: 0.5rem;">
          ⚠️ Canary Error Injected (${consecutiveErrors}/3)
        </div>
        <p style="margin: 0; font-size: 0.85rem; color: var(--color-text-muted);">
          ${3 - consecutiveErrors} more consecutive failure${consecutiveErrors === 2 ? "" : "s"} will trigger an automated emergency rollback.
        </p>
      `;
    }
  });

  btnDispatch.addEventListener("click", function () {
    const weight = parseInt(weightSlider.value, 10);
    const typed = parseInt(quotaInput.value, 10);
    const quota = Number.isNaN(typed) ? 10000 : typed;

    let primaryCount = 0;
    let canaryCount = 0;
    let refusedCount = 0;

    for (let i = 0; i < 10; i++) {
      const user = `user-${nextUser}`;
      nextUser = (nextUser + 1) % 100;
      // The quota comes first: a query that does not fit gets 429 and never reaches a model.
      if (tokensConsumed + TOKENS_PER_QUERY > quota) {
        refusedCount++;
        continue;
      }
      tokensConsumed += TOKENS_PER_QUERY;
      if (!circuitBreakerTripped && bucketOf(user) < weight) {
        canaryCount++;
      } else {
        primaryCount++;
      }
    }
    // A canary call that succeeds ends a run of consecutive errors.
    if (canaryCount > 0) consecutiveErrors = 0;

    const cost = ((tokensConsumed / 1000) * 0.002).toFixed(4);
    const isExceeded = refusedCount > 0;

    panel.innerHTML = `
      <div style="font-weight: 700; color: ${isExceeded ? "var(--warn)" : "var(--fig-sig)"}; margin-bottom: 0.5rem; font-size: 1rem;">
        ${isExceeded ? `⚠️ TENANT QUOTA EXCEEDED: ${refusedCount} of 10 refused with 429, provider not called` : "✓ TRAFFIC DISPATCH SUCCESSFUL"}
      </div>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 0.75rem; margin: 0.75rem 0;">
        <div style="background: var(--color-surface); padding: 0.5rem; border-radius: 4px; border: 1px solid var(--color-border);">
          <strong>Primary (v3.1):</strong> ${primaryCount} requests
        </div>
        <div style="background: var(--color-surface); padding: 0.5rem; border-radius: 4px; border: 1px solid var(--color-border);">
          <strong>Canary (v3.2):</strong> ${circuitBreakerTripped ? "0 (Rolled Back)" : canaryCount + " requests"}
        </div>
      </div>
      <div style="font-size: 0.82rem; margin-top: 0.5rem; line-height: 1.4;">
        <div><strong>Tenant Tokens Used:</strong> ${tokensConsumed} / ${quota}</div>
        <div><strong>Accrued Usage Cost:</strong> $${cost} (@ $0.0020 / 1k tokens)</div>
        <div><strong>Circuit Breaker Status:</strong> ${circuitBreakerTripped ? '<span style="color:var(--warn); font-weight:600;">TRIPPED (Rollback active)</span>' : '<span style="color:var(--fig-store-ink); font-weight:600;">HEALTHY (Routing normal)</span>'}</div>
      </div>
    `;
  });
})();
