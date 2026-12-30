/**
 * Chapter 34 Playground: Cost, Latency and Reliability Simulator
 *
 * Simulates:
 * - Two-layer caching (exact & semantic) and token cost reduction.
 * - Processing tiers (Realtime vs 50% Batch discount).
 * - Circuit breaker state machine under simulated provider 503 outages.
 */

(function () {
  const container = document.getElementById("cost-latency-simulator");
  if (!container) return;

  container.innerHTML = `
    <div class="playground-card" style="border: 1px solid var(--color-border); border-radius: 8px; padding: 1.25rem; background: var(--color-surface); margin: 1.5rem 0;">
      <h3 style="margin-top: 0; margin-bottom: 0.75rem;">Interactive Cost &amp; Latency Simulator</h3>
      <p style="font-size: 0.95rem; color: var(--color-text-muted); margin-bottom: 1.25rem;">
        Explore the financial and performance trade-offs of prompt caching, model routing tiers, and circuit breaker trip thresholds under simulated traffic.
      </p>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 1rem; margin-bottom: 1.25rem;">
        <div>
          <label for="cache-rate-slider" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">
            Cache Hit Rate: <span id="cache-rate-label">40%</span>
          </label>
          <input type="range" id="cache-rate-slider" min="0" max="90" step="5" value="40" style="width: 100%;">
        </div>

        <div>
          <label for="model-tier-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Routing Strategy</label>
          <select id="model-tier-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="hybrid">Adaptive Hybrid (Haiku + Sonnet)</option>
            <option value="reasoning">All Frontier (Sonnet only)</option>
            <option value="fast">All Fast (Haiku only)</option>
          </select>
        </div>

        <div>
          <label for="processing-tier-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Processing Tier</label>
          <select id="processing-tier-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="realtime">Realtime Stream (Standard Price)</option>
            <option value="batch">Batch Queue (50% Cost Discount)</option>
          </select>
        </div>
      </div>

      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1.25rem;">
        <button type="button" id="btn-run-traffic" class="btn" style="padding: 0.5rem 1rem; background: var(--color-primary, var(--link)); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Run 20 Requests
        </button>
        <button type="button" id="btn-inject-outage" class="btn" style="padding: 0.5rem 1rem; background: var(--fig-fault); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Inject Primary 503 Outage
        </button>
        <button type="button" id="btn-reset-simulator" class="btn" style="padding: 0.5rem 1rem; background: transparent; border: 1px solid var(--color-border); border-radius: 4px; cursor: pointer; color: var(--color-text);">
          Reset
        </button>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap: 0.75rem; margin-bottom: 1.25rem;">
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.8rem; color: var(--color-text-muted);">Circuit Breaker</div>
          <div id="stat-circuit-status" style="font-size: 1.1rem; font-weight: bold; color: var(--fig-store-ink);">CLOSED</div>
        </div>
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.8rem; color: var(--color-text-muted);">p50 Latency</div>
          <div id="stat-p50" style="font-size: 1.1rem; font-weight: bold;">--</div>
        </div>
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.8rem; color: var(--color-text-muted);">p95 Latency</div>
          <div id="stat-p95" style="font-size: 1.1rem; font-weight: bold;">--</div>
        </div>
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.8rem; color: var(--color-text-muted);">Total Cost</div>
          <div id="stat-cost" style="font-size: 1.1rem; font-weight: bold;">$0.0000</div>
        </div>
        <div style="padding: 0.75rem; border-radius: 6px; background: var(--color-bg); border: 1px solid var(--color-border); text-align: center;">
          <div style="font-size: 0.8rem; color: var(--color-text-muted);">Cost Savings</div>
          <div id="stat-savings" style="font-size: 1.1rem; font-weight: bold; color: var(--fig-store-ink);">$0.0000</div>
        </div>
      </div>

      <div style="font-weight: 600; font-size: 0.9rem; margin-bottom: 0.5rem;">Live Gateway Request Stream:</div>
      <div id="gateway-stream-log" tabindex="0" role="region" aria-label="Gateway Request Stream Output Log" style="max-height: 220px; overflow-y: auto; font-family: var(--font-mono, monospace); font-size: 0.8rem; border: 1px solid var(--color-border); border-radius: 4px; padding: 0.5rem; background: var(--color-bg);">
        <div style="color: var(--color-text-muted);">Click "Run 20 Requests" to begin simulating production gateway traffic...</div>
      </div>
    </div>
  `;

  // The breaker of Lab 34: three failures in a row open it, one second of cooldown,
  // then two good probes in a row close it. Requests arrive 100 simulated ms apart.
  const FAILURE_THRESHOLD = 3;
  const COOLDOWN_MS = 1000;
  const PROBES_TO_CLOSE = 2;
  const REQUEST_GAP_MS = 100;

  // State
  let circuitState = "CLOSED";
  let failureCount = 0;
  let probeSuccesses = 0;
  let clock = 0;
  let openedAt = 0;
  let totalCost = 0;
  let totalSavings = 0;
  let latencies = [];
  let logEntries = [];
  let reqCounter = 0;

  const slider = document.getElementById("cache-rate-slider");
  const sliderLabel = document.getElementById("cache-rate-label");
  const modelTierSelect = document.getElementById("model-tier-select");
  const processingTierSelect = document.getElementById("processing-tier-select");
  const btnRun = document.getElementById("btn-run-traffic");
  const btnOutage = document.getElementById("btn-inject-outage");
  const btnReset = document.getElementById("btn-reset-simulator");
  const logDiv = document.getElementById("gateway-stream-log");

  const statCircuit = document.getElementById("stat-circuit-status");
  const statP50 = document.getElementById("stat-p50");
  const statP95 = document.getElementById("stat-p95");
  const statCost = document.getElementById("stat-cost");
  const statSavings = document.getElementById("stat-savings");

  slider.addEventListener("input", () => {
    sliderLabel.textContent = `${slider.value}%`;
  });

  function updateDisplay() {
    statCircuit.textContent = circuitState;
    if (circuitState === "CLOSED") {
      statCircuit.style.color = "var(--fig-store-ink)";
    } else if (circuitState === "OPEN") {
      statCircuit.style.color = "var(--fig-fault-ink)";
    } else {
      statCircuit.style.color = "var(--warn)";
    }

    if (latencies.length > 0) {
      const sorted = [...latencies].sort((a, b) => a - b);
      const p50 = sorted[Math.floor(sorted.length * 0.5)];
      const p95 = sorted[Math.min(Math.floor(sorted.length * 0.95), sorted.length - 1)];
      statP50.textContent = `${p50}ms`;
      statP95.textContent = `${p95}ms`;
    } else {
      statP50.textContent = "--";
      statP95.textContent = "--";
    }

    statCost.textContent = `$${totalCost.toFixed(4)}`;
    statSavings.textContent = `$${totalSavings.toFixed(4)}`;

    logDiv.innerHTML = logEntries.map((l) => `<div style="padding: 2px 0;">${l}</div>`).join("");
    logDiv.scrollTop = logDiv.scrollHeight;
  }

  // The model this request would go to, its latency and its price.
  function routeRequest() {
    const haiku = { model: "claude-haiku-5-5", latency: 180, price: 0.0006 };
    const sonnet = { model: "claude-sonnet-5-6", latency: 650, price: 0.0045 };
    const modelTier = modelTierSelect.value;
    if (modelTier === "fast") return haiku;
    // Hybrid: 70% simple queries go to Haiku, 30% complex ones to Sonnet.
    if (modelTier === "hybrid" && Math.random() < 0.70) return haiku;
    return sonnet;
  }

  function openCircuit() {
    circuitState = "OPEN";
    openedAt = clock;
  }

  function simulateOneRequest(injectFailure = false) {
    reqCounter++;
    clock += REQUEST_GAP_MS;
    const cacheHitRate = parseInt(slider.value, 10) / 100;
    const processingTier = processingTierSelect.value;
    const batchDiscount = processingTier === "batch" ? 0.5 : 1.0;
    const route = routeRequest();
    const cost = route.price * batchDiscount;

    const isCacheHit = !injectFailure && Math.random() < cacheHitRate;

    if (isCacheHit) {
      const latency = Math.floor(Math.random() * 8) + 4;
      latencies.push(latency);
      // A hit saves what this request would have cost at its own model.
      totalSavings += cost;
      logEntries.push(`<span style="color:var(--fig-store-ink);">[REQ #${reqCounter}]</span> CACHE_HIT (exact) · Latency: ${latency}ms · Cost: $0.0000 (Saved: $${cost.toFixed(4)}, ${route.model})`);
      return;
    }

    // Circuit breaker: after the cooldown the next request is a probe.
    if (circuitState === "OPEN" && clock - openedAt >= COOLDOWN_MS) {
      circuitState = "HALF_OPEN";
      probeSuccesses = 0;
    }

    if (circuitState === "OPEN") {
      // Direct fast fallback to Haiku
      const fallbackLatency = 180;
      const fallbackCost = 0.0006 * batchDiscount;
      latencies.push(fallbackLatency);
      totalCost += fallbackCost;
      logEntries.push(`<span style="color:var(--warn);">[REQ #${reqCounter}]</span> CIRCUIT_OPEN · Fast Fallback (Haiku) · Latency: ${fallbackLatency}ms · Cost: $${fallbackCost.toFixed(4)}`);
      return;
    }

    const isProbe = circuitState === "HALF_OPEN";

    if (injectFailure) {
      failureCount++;
      // One failed probe is enough to open the breaker again.
      if (isProbe || failureCount >= FAILURE_THRESHOLD) openCircuit();
      const errLatency = 500;
      latencies.push(errLatency);
      const fallbackCost = 0.0006 * batchDiscount;
      totalCost += fallbackCost;
      logEntries.push(`<span style="color:var(--fig-fault-ink);">[REQ #${reqCounter}]</span> ${isProbe ? "HALF_OPEN PROBE · " : ""}PRIMARY_503_ERROR · Tripped to Fallback · Circuit: ${circuitState} · Latency: ${errLatency}ms`);
      return;
    }

    // Normal successful execution
    failureCount = 0;
    let probeNote = "";
    if (isProbe) {
      probeSuccesses++;
      if (probeSuccesses >= PROBES_TO_CLOSE) circuitState = "CLOSED";
      probeNote = `HALF_OPEN PROBE ${probeSuccesses}/${PROBES_TO_CLOSE} OK · Circuit: ${circuitState} · `;
    }
    const latency = route.latency + Math.floor(Math.random() * 60) - 30;
    latencies.push(latency);
    totalCost += cost;
    logEntries.push(`<span>[REQ #${reqCounter}]</span> ${probeNote}${route.model} (${processingTier}) · Latency: ${latency}ms · Cost: $${cost.toFixed(4)}`);
  }

  btnRun.addEventListener("click", () => {
    for (let i = 0; i < 20; i++) {
      simulateOneRequest(false);
    }
    updateDisplay();
  });

  btnOutage.addEventListener("click", () => {
    for (let i = 0; i < 3; i++) {
      simulateOneRequest(true);
    }
    updateDisplay();
  });

  btnReset.addEventListener("click", () => {
    circuitState = "CLOSED";
    failureCount = 0;
    probeSuccesses = 0;
    clock = 0;
    openedAt = 0;
    totalCost = 0;
    totalSavings = 0;
    latencies = [];
    logEntries = ['<div style="color: var(--color-text-muted);">Simulator reset. Click "Run 20 Requests" to begin...</div>'];
    reqCounter = 0;
    updateDisplay();
  });

  updateDisplay();
})();
