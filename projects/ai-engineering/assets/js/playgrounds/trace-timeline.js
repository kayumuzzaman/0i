/* Chapter 31: OpenTelemetry Trace Waterfall & Root-Cause Playbook Playground
 *
 * Interactive distributed trace waterfall visualizer for autonomous agent and RAG workflows.
 * Inspect span hierarchies, token/cost breakdowns, and 7-stage root-cause diagnostic reports.
 *
 * WCAG 2.2 AA compliant: keyboard accessible, ARIA live region, high contrast indicators.
 */

(function () {
  "use strict";

  var root = document.getElementById("trace-timeline-playground");
  if (!root) return;

  var SCENARIOS = [
    {
      id: "healthy",
      name: "Healthy Agent Run",
      description: "Successful 3-step RAG agent execution with document retrieval and tool resolution.",
      totalDuration: 1840,
      totalTokens: 2280,
      totalCost: 0.0079,
      status: "OK",
      rootCauseStage: null,
      spans: [
        {
          id: "span-root",
          name: "POST /agent/solve",
          kind: "SERVER",
          start: 0,
          duration: 1840,
          status: "OK",
          service: "lore-gateway",
          attributes: {
            "http.request.method": "POST",
            "http.response.status_code": 200,
            "agent.session_id": "sess_8102",
          },
        },
        {
          id: "span-rag",
          name: "rag.hybrid_search",
          kind: "INTERNAL",
          start: 40,
          duration: 160,
          status: "OK",
          service: "lore-retrieval",
          attributes: {
            "db.system.name": "qdrant",
            "retrieval.query": "kubernetes pod crashloopbackoff runbook",
            "retrieval.k": 5,
            "retrieval.hit_count": 4,
          },
        },
        {
          id: "span-llm-1",
          name: "chat claude-sonnet-5-5",
          kind: "CLIENT",
          start: 220,
          duration: 980,
          status: "OK",
          service: "anthropic-client",
          attributes: {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "anthropic",
            "gen_ai.request.model": "claude-sonnet-5-5",
            "gen_ai.usage.input_tokens": 820,
            "gen_ai.usage.output_tokens": 140,
            "gen_ai.response.finish_reasons": '["tool_call"]',
          },
        },
        {
          id: "span-tool-1",
          name: "execute_tool fetch_cluster_logs",
          kind: "INTERNAL",
          start: 1210,
          duration: 210,
          status: "OK",
          service: "k8s-tool-worker",
          attributes: {
            "gen_ai.operation.name": "execute_tool",
            "gen_ai.tool.name": "fetch_cluster_logs",
            "gen_ai.tool.call.arguments": '{"pod":"pod-xyz","namespace":"prod"}',
            "tool.exit_code": 0,
          },
        },
        {
          id: "span-llm-2",
          name: "chat claude-sonnet-5-5",
          kind: "CLIENT",
          start: 1430,
          duration: 390,
          status: "OK",
          service: "anthropic-client",
          attributes: {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "anthropic",
            "gen_ai.request.model": "claude-sonnet-5-5",
            "gen_ai.usage.input_tokens": 1040,
            "gen_ai.usage.output_tokens": 280,
            "gen_ai.response.finish_reasons": '["stop"]',
          },
        },
      ],
    },
    {
      id: "tool_timeout",
      name: "Fault: Tool Execution Timeout",
      description: "Downstream tool worker stalled on cluster API; failed at 5,000ms timeout budget.",
      totalDuration: 5240,
      totalTokens: 910,
      totalCost: 0.0028,
      status: "ERROR",
      rootCauseStage: "Stage 5: Tool Execution Failure",
      diagnosticAdvice: "Downstream Kubernetes API gateway unresponsive. Verify worker circuit breaker and retry timeouts.",
      spans: [
        {
          id: "span-root",
          name: "POST /agent/solve",
          kind: "SERVER",
          start: 0,
          duration: 5240,
          status: "ERROR",
          service: "lore-gateway",
          attributes: {
            "http.request.method": "POST",
            "http.response.status_code": 504,
            "error.type": "GatewayTimeout",
          },
        },
        {
          id: "span-rag",
          name: "rag.hybrid_search",
          kind: "INTERNAL",
          start: 30,
          duration: 140,
          status: "OK",
          service: "lore-retrieval",
          attributes: { "retrieval.hit_count": 3 },
        },
        {
          id: "span-llm-1",
          name: "chat claude-sonnet-5-5",
          kind: "CLIENT",
          start: 180,
          duration: 60,
          status: "OK",
          service: "anthropic-client",
          attributes: {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "anthropic",
            "gen_ai.request.model": "claude-sonnet-5-5",
            "gen_ai.usage.input_tokens": 790,
            "gen_ai.usage.output_tokens": 120,
            "gen_ai.response.finish_reasons": '["tool_call"]',
          },
        },
        {
          id: "span-tool-err",
          name: "execute_tool restart_deployment",
          kind: "INTERNAL",
          start: 240,
          duration: 5000,
          status: "ERROR",
          service: "k8s-tool-worker",
          attributes: {
            "gen_ai.operation.name": "execute_tool",
            "gen_ai.tool.name": "restart_deployment",
            "error.type": "TimeoutError",
            "error.message": "ETIMEDOUT: Connection to k8s apiserver exceeded 5000ms limit",
          },
        },
      ],
    },
    {
      id: "context_overflow",
      name: "Fault: Context Loop & Token Thrashing",
      description: "Agent stuck in repetitive retrieval cycle, consuming 38k tokens before context cutoff.",
      totalDuration: 6820,
      totalTokens: 38400,
      totalCost: 0.088,
      status: "ERROR",
      rootCauseStage: "Stage 3: Context Overflow & Loop Thrashing",
      diagnosticAdvice: "Agent repeated the same query without making progress. Activate trajectory cycle breaker.",
      spans: [
        {
          id: "span-root",
          name: "POST /agent/solve",
          kind: "SERVER",
          start: 0,
          duration: 6820,
          status: "ERROR",
          service: "lore-gateway",
          attributes: {
            "http.request.method": "POST",
            "http.response.status_code": 400,
            "error.type": "ContextWindowExceeded",
          },
        },
        {
          id: "span-loop-1",
          name: "rag.search (Iter 1)",
          kind: "INTERNAL",
          start: 40,
          duration: 120,
          status: "OK",
          service: "lore-retrieval",
          attributes: { "retrieval.query": "billing invoice error 404" },
        },
        {
          id: "span-llm-loop-1",
          name: "chat claude-sonnet-5-5 (Iter 1)",
          kind: "CLIENT",
          start: 170,
          duration: 1800,
          status: "OK",
          service: "anthropic-client",
          attributes: {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "anthropic",
            "gen_ai.request.model": "claude-sonnet-5-5",
            "gen_ai.usage.input_tokens": 8400,
            "gen_ai.usage.output_tokens": 420,
          },
        },
        {
          id: "span-loop-2",
          name: "rag.search (Iter 2: Duplicate)",
          kind: "INTERNAL",
          start: 1980,
          duration: 130,
          status: "OK",
          service: "lore-retrieval",
          attributes: { "retrieval.query": "billing invoice error 404" },
        },
        {
          id: "span-llm-loop-2",
          name: "chat claude-sonnet-5-5 (Iter 2: Token Spike)",
          kind: "CLIENT",
          start: 2120,
          duration: 4700,
          status: "ERROR",
          service: "anthropic-client",
          attributes: {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "anthropic",
            "gen_ai.request.model": "claude-sonnet-5-5",
            "gen_ai.usage.input_tokens": 28600,
            "gen_ai.usage.output_tokens": 980,
            "error.type": "max_tokens_exceeded",
          },
        },
      ],
    },
  ];

  var activeScenarioIndex = 0;
  var selectedSpanId = null;

  function render() {
    var sc = SCENARIOS[activeScenarioIndex];
    if (!selectedSpanId || !sc.spans.some(function (s) { return s.id === selectedSpanId; })) {
      selectedSpanId = sc.spans[0].id;
    }
    var selSpan = sc.spans.find(function (s) { return s.id === selectedSpanId; }) || sc.spans[0];

    // Scenario buttons
    var scenarioBtns = SCENARIOS.map(function (s, idx) {
      var isCurrent = idx === activeScenarioIndex;
      return (
        '<button type="button" data-scenario="' +
        idx +
        '" style="padding: 0.4rem 0.75rem; border-radius: 4px; border: 1px solid ' +
        (isCurrent ? "var(--color-primary, var(--fig-sig))" : "var(--color-border, var(--rule-strong))") +
        "; background: " +
        (isCurrent ? "var(--color-primary, var(--fig-sig))" : "var(--color-surface, var(--card))") +
        "; color: " +
        (isCurrent ? "var(--card)" : "var(--color-text, var(--ink))") +
        '; font-size: 0.85rem; font-weight: 600; cursor: pointer; white-space: nowrap;">' +
        s.name +
        "</button>"
      );
    }).join("");

    // Waterfall rows
    var maxDuration = Math.max(sc.totalDuration, 1);
    var waterfallRows = sc.spans.map(function (span) {
      var isSelected = span.id === selSpan.id;
      var leftPct = (span.start / maxDuration) * 100;
      var widthPct = Math.max((span.duration / maxDuration) * 100, 1.5);
      var barColor = span.status === "ERROR" ? "var(--fig-fault)" : "var(--fig-sig)";

      return (
        '<div data-span-id="' +
        span.id +
        '" tabindex="0" role="button" aria-pressed="' +
        (isSelected ? "true" : "false") +
        '" style="display: flex; align-items: center; padding: 0.4rem 0.5rem; margin-bottom: 0.25rem; border-radius: 4px; cursor: pointer; background: ' +
        (isSelected ? "var(--ember-soft)" : "transparent") +
        '; border-left: 3px solid ' +
        (isSelected ? "var(--fig-sig)" : "transparent") +
        ';">' +
        '  <div style="width: 32%; min-width: 140px; font-family: var(--font-mono, monospace); font-size: 0.78rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text, var(--ink));">' +
        span.name +
        "  </div>" +
        '  <div style="flex: 1; position: relative; height: 18px; background: var(--bg-surface-elevated, var(--paper-3)); border-radius: 3px; margin: 0 0.5rem;">' +
        '    <div style="position: absolute; left: ' +
        leftPct +
        "%; width: " +
        widthPct +
        "%; height: 100%; border-radius: 2px; background: " +
        barColor +
        '; opacity: 0.9;"></div>' +
        "  </div>" +
        '  <div style="width: 60px; text-align: right; font-family: var(--font-mono, monospace); font-size: 0.75rem; color: var(--color-text-muted, var(--ink-soft));">' +
        span.duration +
        "ms</div>" +
        "</div>"
      );
    }).join("");

    // Span attribute table
    var attrRows = Object.entries(selSpan.attributes).map(function (entry) {
      var k = entry[0];
      var v = entry[1];
      return (
        '<tr style="border-bottom: 1px solid var(--border-subtle, var(--line));">' +
        '  <td style="padding: 0.35rem 0.5rem; font-family: var(--font-mono, monospace); font-size: 0.75rem; color: var(--fig-sig); font-weight: 600; word-break: break-all;">' +
        k +
        "</td>" +
        '  <td style="padding: 0.35rem 0.5rem; font-family: var(--font-mono, monospace); font-size: 0.75rem; color: var(--color-text, var(--ink)); word-break: break-all;">' +
        v +
        "</td>" +
        "</tr>"
      );
    }).join("");

    root.innerHTML =
      '<div style="border: 1px solid var(--color-border, var(--line)); border-radius: 8px; padding: 1rem; background: var(--color-surface, var(--paper-2)); font-family: var(--font-body, system-ui, sans-serif); color: var(--color-text, var(--ink));">' +
      '  <div style="display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem;">' +
      scenarioBtns +
      "  </div>" +
      '  <p style="margin: 0 0 1rem; font-size: 0.88rem; color: var(--color-text-muted, var(--ink-soft));">' +
      sc.description +
      "  </p>" +

      // Top metrics bar
      '  <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap: 0.5rem; margin-bottom: 1rem;">' +
      '    <div style="padding: 0.5rem 0.75rem; background: var(--bg-surface-elevated, var(--card)); border-radius: 6px; border: 1px solid var(--border-subtle, var(--rule));">' +
      '      <span style="display: block; font-size: 0.72rem; color: var(--color-text-muted, var(--soft));">Trace Duration</span>' +
      '      <span style="font-size: 1.15rem; font-weight: 700; font-family: var(--font-mono, monospace); color: var(--color-text, var(--paper-2));">' +
      sc.totalDuration +
      "ms</span>" +
      "    </div>" +
      '    <div style="padding: 0.5rem 0.75rem; background: var(--bg-surface-elevated, var(--card)); border-radius: 6px; border: 1px solid var(--border-subtle, var(--rule));">' +
      '      <span style="display: block; font-size: 0.72rem; color: var(--color-text-muted, var(--soft));">Total Tokens</span>' +
      '      <span style="font-size: 1.15rem; font-weight: 700; font-family: var(--font-mono, monospace); color: var(--color-text, var(--paper-2));">' +
      sc.totalTokens.toLocaleString() +
      "</span>" +
      "    </div>" +
      '    <div style="padding: 0.5rem 0.75rem; background: var(--bg-surface-elevated, var(--card)); border-radius: 6px; border: 1px solid var(--border-subtle, var(--rule));">' +
      '      <span style="display: block; font-size: 0.72rem; color: var(--color-text-muted, var(--soft));">Estimated Cost</span>' +
      '      <span style="font-size: 1.15rem; font-weight: 700; font-family: var(--font-mono, monospace); color: var(--color-text, var(--paper-2));">' +
      "$" +
      sc.totalCost.toFixed(4) +
      "</span>" +
      "    </div>" +
      '    <div style="padding: 0.5rem 0.75rem; background: ' +
      (sc.status === "OK" ? "color-mix(in srgb, var(--fig-store-ink) 12%, transparent)" : "color-mix(in srgb, var(--fig-fault) 12%, transparent)") +
      "; border-radius: 6px; border: 1px solid " +
      (sc.status === "OK" ? "var(--fig-store-ink)" : "var(--fig-fault)") +
      ';">' +
      '      <span style="display: block; font-size: 0.72rem; color: ' +
      (sc.status === "OK" ? "var(--fig-store-ink)" : "var(--fig-fault)") +
      ';">Health Status</span>' +
      '      <span style="font-size: 1.15rem; font-weight: 700; font-family: var(--font-mono, monospace); color: ' +
      (sc.status === "OK" ? "var(--fig-store-ink)" : "var(--fig-fault)") +
      ';">' +
      sc.status +
      "</span>" +
      "    </div>" +
      "  </div>" +

      // Waterfall section
      '  <div style="margin-bottom: 1rem; border: 1px solid var(--border-subtle, var(--rule)); border-radius: 6px; padding: 0.6rem; background: var(--bg-surface-elevated, var(--card));">' +
      '    <div style="display: flex; justify-content: space-between; font-size: 0.75rem; font-weight: 700; color: var(--color-text-muted, var(--soft)); margin-bottom: 0.4rem; padding: 0 0.5rem;">' +
      "      <span>Span Name / Service</span>" +
      "      <span>Timeline (0ms &rarr; " +
      sc.totalDuration +
      "ms)</span>" +
      "    </div>" +
      '    <div role="region" aria-label="Span waterfall view" tabindex="0" style="max-height: 220px; overflow-y: auto;">' +
      waterfallRows +
      "    </div>" +
      "  </div>" +

      // Selected Span Inspector & Diagnostic Alert
      '  <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 0.75rem;">' +
      '    <div style="border: 1px solid var(--border-subtle, var(--rule)); border-radius: 6px; padding: 0.75rem; background: var(--color-surface, var(--card));">' +
      '      <h4 style="margin: 0 0 0.5rem; font-size: 0.85rem; color: var(--color-text, var(--ink));">Span Attributes: <code>' +
      selSpan.id +
      "</code></h4>" +
      '      <div role="region" aria-label="Span attributes table" tabindex="0" style="max-height: 160px; overflow-y: auto;">' +
      '        <table style="width: 100%; border-collapse: collapse; text-align: left;">' +
      "          <thead>" +
      '            <tr style="border-bottom: 1px solid var(--border-subtle, var(--rule));">' +
      '              <th style="padding: 0.25rem 0.5rem; font-size: 0.7rem; color: var(--color-text-muted, var(--soft));">Key</th>' +
      '              <th style="padding: 0.25rem 0.5rem; font-size: 0.7rem; color: var(--color-text-muted, var(--soft));">Value</th>' +
      "            </tr>" +
      "          </thead>" +
      "          <tbody>" +
      attrRows +
      "          </tbody>" +
      "        </table>" +
      "      </div>" +
      "    </div>" +

      '    <div style="border: 1px solid ' +
      (sc.rootCauseStage ? "var(--fig-fault)" : "var(--fig-store-ink)") +
      "; border-radius: 6px; padding: 0.75rem; background: " +
      (sc.rootCauseStage ? "color-mix(in srgb, var(--fig-fault) 12%, transparent)" : "color-mix(in srgb, var(--fig-store-ink) 12%, transparent)") +
      ';">' +
      '      <h4 style="margin: 0 0 0.5rem; font-size: 0.85rem; color: ' +
      (sc.rootCauseStage ? "var(--fig-fault)" : "var(--fig-store-ink)") +
      ';">7-Stage Root-Cause Diagnostic</h4>' +
      '      <p style="margin: 0 0 0.5rem; font-size: 0.82rem; font-weight: 700; color: ' +
      (sc.rootCauseStage ? "var(--fig-fault)" : "var(--fig-store-ink)") +
      ';">' +
      (sc.rootCauseStage || "All 7 Pipeline Stages Healthy") +
      "      </p>" +
      '      <p style="margin: 0; font-size: 0.78rem; color: ' +
      (sc.rootCauseStage ? "var(--fig-fault)" : "var(--fig-store-ink)") +
      ';">' +
      (sc.diagnosticAdvice || "Latency, token expenditure, and tool schema adherence within nominal production SLA.") +
      "      </p>" +
      "    </div>" +
      "  </div>" +
      "</div>";

    // Bind scenario click listeners
    var btns = root.querySelectorAll("button[data-scenario]");
    btns.forEach(function (b) {
      b.addEventListener("click", function () {
        activeScenarioIndex = parseInt(b.getAttribute("data-scenario"), 10);
        selectedSpanId = null;
        render();
      });
    });

    // Bind span click listeners
    var rows = root.querySelectorAll("div[data-span-id]");
    rows.forEach(function (r) {
      var id = r.getAttribute("data-span-id");
      r.addEventListener("click", function () {
        selectedSpanId = id;
        render();
      });
      r.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectedSpanId = id;
          render();
        }
      });
    });
  }

  render();
})();
