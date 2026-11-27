/**
 * Chapter 41 Playground: Lore Continuous Evals, Tracing & Drift Dashboard
 *
 * Demonstrates:
 * - Distributed trace waterfall span inspection.
 * - Root-causing bad answers into RETRIEVAL_MISS, CONTEXT_EXCISION, or GENERATION_HALLUCINATION.
 * - Continuous evaluation scoring (Recall@k, Faithfulness).
 * - Live metric drift detection and alerting.
 */

(function () {
  const container = document.getElementById("lore-eval-dashboard");
  if (!container) return;

  const scenarios = {
    valid: {
      name: "Normal Query · Grounded Runbook Answer",
      query: "What is the primary Redis failover timeout?",
      retrievedDoc: "Redis failover sentinel timeout is configured at 5000ms with quorum 2.",
      retrievalScore: 0.94,
      promptContext: "Redis failover sentinel timeout is configured at 5000ms with quorum 2.",
      response: "The primary Redis failover timeout is 5000ms with quorum 2.",
      claims: ["The Redis failover timeout is 5000ms with quorum 2."],
      spans: [
        { name: "query_expansion", duration: 11, attrs: "term_count: 3" },
        { name: "hybrid_retrieval", duration: 28, attrs: "retrieved: 4, top_score: 0.94" },
        { name: "rerank_and_filter", duration: 15, attrs: "reranked: 2, kept: 1" },
        { name: "llm_generation", duration: 132, attrs: "prompt_tokens: 280, completion_tokens: 42" },
      ],
      expectedRootCause: "NORMAL_PASS",
      explanation: "All claims are strictly grounded in retrieved runbook context. No retrieval miss or hallucination detected.",
    },
    retrieval_miss: {
      name: "Retrieval Miss · Missing Vault Runbook",
      query: "How do we rotate Vault root storage master tokens?",
      retrievedDoc: "General Kubernetes pod restart policy and replica controller guide.",
      retrievalScore: 0.46,
      promptContext: "General Kubernetes pod restart policy and replica controller guide.",
      response: "Restart the Vault deployment using kubectl rollout restart.",
      claims: ["Restart the Vault deployment using kubectl rollout restart."],
      spans: [
        { name: "query_expansion", duration: 14, attrs: "term_count: 5" },
        { name: "hybrid_retrieval", duration: 42, attrs: "retrieved: 2, top_score: 0.46" },
        { name: "rerank_and_filter", duration: 19, attrs: "reranked: 1, kept: 1" },
        { name: "llm_generation", duration: 118, attrs: "prompt_tokens: 310, completion_tokens: 38" },
      ],
      expectedRootCause: "RETRIEVAL_MISS",
      explanation: "Top retrieved document similarity (0.46) fell below cutoff threshold (0.70). Required Vault security runbook was not indexed.",
    },
    context_excision: {
      name: "Context Excision · Truncated Runbook Snippet",
      query: "What is the Kafka broker replication factor for audit logs?",
      retrievedDoc: "Kafka audit topic replication factor must be 3 across rack-aware zones.",
      retrievalScore: 0.92,
      promptContext: "Kafka cluster runs in eu-west-1. Monitoring is managed by Prometheus.",
      response: "Replication factor is not specified in the cluster documentation.",
      claims: ["Replication factor is not specified."],
      spans: [
        { name: "query_expansion", duration: 12, attrs: "term_count: 4" },
        { name: "hybrid_retrieval", duration: 33, attrs: "retrieved: 3, top_score: 0.92" },
        { name: "rerank_and_filter", duration: 22, attrs: "token_budget_exceeded: snippet_dropped" },
        { name: "llm_generation", duration: 95, attrs: "prompt_tokens: 190, completion_tokens: 24" },
      ],
      expectedRootCause: "CONTEXT_EXCISION",
      explanation: "Document was successfully retrieved (0.92 similarity) but excised during prompt context packing due to token budget limits.",
    },
    hallucination: {
      name: "Generation Hallucination · Fabricated Queue Size",
      query: "What is the maximum allowed batch size for the ingestion queue?",
      retrievedDoc: "Ingestion queue worker batch size is strictly capped at 200 records per thread.",
      retrievalScore: 0.91,
      promptContext: "Ingestion queue worker batch size is strictly capped at 200 records per thread.",
      response: "The maximum batch size is 500 records per worker thread.",
      claims: ["The maximum batch size is 500 records per worker thread."],
      spans: [
        { name: "query_expansion", duration: 10, attrs: "term_count: 3" },
        { name: "hybrid_retrieval", duration: 31, attrs: "retrieved: 3, top_score: 0.91" },
        { name: "rerank_and_filter", duration: 16, attrs: "reranked: 2, kept: 1" },
        { name: "llm_generation", duration: 140, attrs: "prompt_tokens: 295, completion_tokens: 48" },
      ],
      expectedRootCause: "GENERATION_HALLUCINATION",
      explanation: "Context explicitly specifies '200 records' but model hallucinated '500 records' (faithfulness score: 0.00).",
    },
  };

  container.innerHTML = `
    <p class="hint"><span class="example-tag">EXAMPLE</span> Simulated Lore data, scores and timings written for this book — not measured from a live deployment.</p>
    <div class="playground-card" style="border: 1px solid var(--color-border); border-radius: 8px; padding: 1.25rem; background: var(--color-surface); margin: 1.5rem 0;">
      <h3 style="margin-top: 0; margin-bottom: 0.75rem;">Interactive Continuous Evals &amp; Root-Cause Dashboard</h3>
      <p style="font-size: 0.95rem; color: var(--color-text-muted); margin-bottom: 1.25rem;">
        Diagnose production query failures across the trace span waterfall, test groundedness faithfulness scoring, and observe metric drift alarms.
      </p>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 1rem; margin-bottom: 1.25rem;">
        <div>
          <label for="eval-scenario-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Incident Case / Scenario</label>
          <select id="eval-scenario-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="valid">Normal · Grounded Runbook Answer</option>
            <option value="retrieval_miss">Incident INC-401 · Retrieval Miss (Missing Runbook)</option>
            <option value="context_excision">Incident INC-402 · Context Excision (Budget Truncation)</option>
            <option value="hallucination">Incident INC-403 · Generation Hallucination (Wrong Batch Size)</option>
          </select>
        </div>

        <div>
          <label for="eval-drift-slider" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">
            Drift Alert Threshold: <span id="eval-drift-val" style="font-family: var(--font-mono, monospace);">15%</span>
          </label>
          <input type="range" id="eval-drift-slider" min="5" max="35" step="1" value="15" style="width: 100%; margin-top: 0.4rem;">
        </div>
      </div>

      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1.25rem;">
        <button type="button" id="btn-run-diag" class="btn" style="padding: 0.5rem 1rem; background: var(--color-primary, var(--link)); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Run Root-Cause Diagnostic
        </button>
        <button type="button" id="btn-sim-drift" class="btn" style="padding: 0.5rem 1rem; background: transparent; border: 1px solid var(--color-border); border-radius: 4px; cursor: pointer; color: var(--color-text);">
          Simulate 50 Queries Drift
        </button>
        <button type="button" id="btn-reset-eval" class="btn" style="padding: 0.5rem 1rem; background: transparent; border: 1px solid var(--color-border); border-radius: 4px; cursor: pointer; color: var(--color-text);">
          Reset
        </button>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 1rem; margin-bottom: 1rem;">
        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted);">Distributed Trace Waterfall</h4>
          <div id="eval-waterfall-display" style="border: 1px solid var(--color-border); border-radius: 4px; padding: 0.75rem; background: var(--color-bg); font-family: var(--font-mono, monospace); font-size: 0.85rem; min-height: 160px; overflow-wrap: break-word;">
            Click "Run Root-Cause Diagnostic" to inspect trace waterfall spans...
          </div>
        </div>

        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted);">Evaluation &amp; Diagnostic Verdict</h4>
          <div id="eval-verdict-display" style="border: 1px solid var(--color-border); border-radius: 4px; padding: 0.75rem; background: var(--color-bg); font-size: 0.85rem; min-height: 160px; overflow-wrap: break-word;">
            Ready for eval execution.
          </div>
        </div>
      </div>

      <div id="eval-drift-banner" style="display: none; padding: 0.75rem 1rem; border-radius: 4px; border: 1px solid var(--color-border); font-size: 0.85rem; margin-top: 0.5rem; overflow-wrap: break-word;">
      </div>
    </div>
  `;

  const scenarioSelect = document.getElementById("eval-scenario-select");
  const driftSlider = document.getElementById("eval-drift-slider");
  const driftVal = document.getElementById("eval-drift-val");
  const btnRunDiag = document.getElementById("btn-run-diag");
  const btnSimDrift = document.getElementById("btn-sim-drift");
  const btnReset = document.getElementById("btn-reset-eval");
  const waterfallDisplay = document.getElementById("eval-waterfall-display");
  const verdictDisplay = document.getElementById("eval-verdict-display");
  const driftBanner = document.getElementById("eval-drift-banner");

  driftSlider.addEventListener("input", function () {
    driftVal.textContent = `${this.value}%`;
  });

  function renderDiagnosis() {
    const key = scenarioSelect.value;
    const item = scenarios[key];
    if (!item) return;

    // Render trace spans
    let spansHtml = `<div style="font-weight: 600; margin-bottom: 0.5rem; color: var(--color-text);">Query: "${item.query}"</div>`;
    item.spans.forEach((s) => {
      spansHtml += `
        <div style="margin-bottom: 0.4rem; padding-left: 0.5rem; border-left: 3px solid var(--color-primary, var(--link));">
          <div><strong>${s.name}</strong> · <span style="color: var(--color-text-muted);">${s.duration}ms</span></div>
          <div style="font-size: 0.8rem; color: var(--color-text-muted);">${s.attrs}</div>
        </div>
      `;
    });
    waterfallDisplay.innerHTML = spansHtml;

    // Render verdict
    const badgeColor =
      item.expectedRootCause === "NORMAL_PASS"
        ? "var(--fig-store-ink)"
        : item.expectedRootCause === "RETRIEVAL_MISS"
          ? "var(--warn)"
          : item.expectedRootCause === "CONTEXT_EXCISION"
            ? "var(--warn)"
            : "var(--fig-fault)";

    verdictDisplay.innerHTML = `
      <div style="margin-bottom: 0.5rem;">
        <span style="display: inline-block; padding: 0.2rem 0.5rem; border-radius: 4px; font-weight: 700; font-size: 0.75rem; background: ${badgeColor}; color: var(--card); letter-spacing: 0.05em;">
          ${item.expectedRootCause}
        </span>
      </div>
      <div style="margin-bottom: 0.5rem;">
        <strong>Retrieved Top Doc:</strong> <em>${item.retrievedDoc}</em> (similarity: ${item.retrievalScore})
      </div>
      <div style="margin-bottom: 0.5rem;">
        <strong>Model Response:</strong> "${item.response}"
      </div>
      <div style="margin-top: 0.5rem; padding-top: 0.5rem; border-top: 1px solid var(--color-border); font-size: 0.8rem; color: var(--color-text-muted);">
        <strong>Root Cause Analysis:</strong> ${item.explanation}
      </div>
    `;
  }

  function simulateDrift() {
    const threshold = parseFloat(driftSlider.value);
    const baseline = 0.92;
    const currentMean = 0.73;
    const delta = baseline - currentMean;
    const driftPercent = (delta / baseline) * 100;
    const hasDrift = driftPercent >= threshold;

    driftBanner.style.display = "block";
    if (hasDrift) {
      driftBanner.style.background = "rgba(220, 38, 38, 0.1)";
      driftBanner.style.borderColor = "rgba(220, 38, 38, 0.4)";
      driftBanner.style.color = "var(--fig-fault)";
      driftBanner.innerHTML = `
        <strong>[CRITICAL DRIFT ALERT]</strong> Metric <code>retrieval_recall_at_3</code> degraded by <strong>${driftPercent.toFixed(1)}%</strong>
        (Baseline: ${baseline.toFixed(2)}, 50-query Window: ${currentMean.toFixed(2)}). Exceeds alert threshold (${threshold}%). PagerDuty alert dispatched!
      `;
    } else {
      driftBanner.style.background = "color-mix(in srgb, var(--fig-store-ink) 10%, transparent)";
      driftBanner.style.borderColor = "rgba(22, 163, 74, 0.4)";
      driftBanner.style.color = "var(--fig-store-ink)";
      driftBanner.innerHTML = `
        <strong>[METRIC STABLE]</strong> Metric <code>retrieval_recall_at_3</code> within threshold.
        Baseline: ${baseline.toFixed(2)}, Current: ${currentMean.toFixed(2)} (Drift: ${driftPercent.toFixed(1)}% &lt; ${threshold}%).
      `;
    }
  }

  function resetDashboard() {
    scenarioSelect.selectedIndex = 0;
    driftSlider.value = "15";
    driftVal.textContent = "15%";
    waterfallDisplay.innerHTML = 'Click "Run Root-Cause Diagnostic" to inspect trace waterfall spans...';
    verdictDisplay.innerHTML = "Ready for eval execution.";
    driftBanner.style.display = "none";
  }

  btnRunDiag.addEventListener("click", renderDiagnosis);
  btnSimDrift.addEventListener("click", simulateDrift);
  btnReset.addEventListener("click", resetDashboard);
})();
