/* Chapter 17 agent-patterns playground.
 *
 * Interactive comparison of deterministic workflow patterns on an incident triage task:
 * 1. Prompt Chaining: Step-by-step extraction and sequential mitigation.
 * 2. Routing: Dynamic classification and domain specialist dispatch.
 * 3. Parallel Workers: Concurrent service log inspection and synthesis.
 * 4. Evaluator-Optimizer: Self-critique rubric scoring and iterative refinement.
 *
 * Follows WCAG 2.2 AA accessibility standards: keyboard-operable, high-contrast,
 * screen-reader announcements via live status region, and explanatory fallback
 * when JavaScript is disabled.
 */
(function () {
  "use strict";

  var root = document.getElementById("agent-patterns-playground");
  if (!root) return;

  var incidentSelect = root.querySelector("#ap-incident-select");
  var statusEl = root.querySelector("[data-ap-status]");
  var traceEl = root.querySelector("[data-ap-trace]");
  var resetBtn = root.querySelector("[data-ap-reset]");
  var patternRadios = root.querySelectorAll('input[name="ap-pattern"]');

  // The incident rows and timings are authored for the book, not captured from
  // a live Kestrel deployment (audit F22). Keep the label inside the control so
  // it travels with the data even when the surrounding prose is not read.
  var exampleLabel = document.createElement("p");
  exampleLabel.className = "hint";
  exampleLabel.innerHTML =
    '<span class="example-tag">EXAMPLE</span> Invented Kestrel incidents and illustrative timings — not real production data.';
  root.insertBefore(exampleLabel, root.firstChild);

  var INCIDENTS = [
    {
      id: "KES-INC-001",
      title: "Webhook delivery failure outage",
      severity: "SEV1",
      service: "relay-service",
      description: "Outgoing webhook deliveries timed out across all customer endpoints. Relay workers failing SSL handshake.",
      logs: {
        "api-gateway": ["14:00:01 INFO 200 POST /events", "14:00:05 WARN downstream queue full"],
        "relay-service": ["14:00:02 ERROR TLS handshake failed", "14:00:04 FATAL worker crashed: SSL timeout", "14:00:06 ERROR retry exhausted"],
        "billing-db": ["14:00:01 INFO query accounts ok", "14:00:03 INFO commit tx"]
      }
    },
    {
      id: "KES-INC-003",
      title: "Postgres replica deadlock under heavy read spike",
      severity: "SEV2",
      service: "billing-db",
      description: "Read queries stalled on billing accounts replica. Reporting dashboards timing out after 30s.",
      logs: {
        "api-gateway": ["14:10:01 INFO 200 GET /reports", "14:10:15 WARN 504 upstream timeout"],
        "relay-service": ["14:10:02 INFO event processed", "14:10:04 INFO queue empty"],
        "billing-db": ["14:10:05 ERROR deadlock detected on table accounts", "14:10:10 FATAL lock timeout 30000ms", "14:10:12 ERROR cancel query"]
      }
    },
    {
      id: "KES-INC-005",
      title: "Ingress gateway HTTP 504 gateway timeout",
      severity: "SEV1",
      service: "api-gateway",
      description: "Public API returning 504 errors for 12% of traffic following ingress envoy configuration change.",
      logs: {
        "api-gateway": ["14:20:01 FATAL envoy config parse error", "14:20:05 ERROR 504 gateway timeout", "14:20:08 ERROR upstream unreachable"],
        "relay-service": ["14:20:02 INFO waiting for events", "14:20:04 INFO healthy"],
        "billing-db": ["14:20:02 INFO connection pool 12/50", "14:20:06 INFO healthy"]
      }
    }
  ];

  function getSelectedIncident() {
    var id = incidentSelect ? incidentSelect.value : INCIDENTS[0].id;
    for (var i = 0; i < INCIDENTS.length; i += 1) {
      if (INCIDENTS[i].id === id) return INCIDENTS[i];
    }
    return INCIDENTS[0];
  }

  function getSelectedPattern() {
    for (var i = 0; i < patternRadios.length; i += 1) {
      if (patternRadios[i].checked) return patternRadios[i].value;
    }
    return "chaining";
  }

  function renderChaining(incident) {
    return [
      '<div class="ap-step">',
      '  <span class="ap-step-num">Step 1: Entity & Severity Extraction</span>',
      '  <p><strong>Input:</strong> ' + incident.id + ' &mdash; ' + incident.title + '</p>',
      '  <div class="ap-card">',
      '    <p><strong>Identified Service:</strong> <code>' + incident.service + '</code></p>',
      '    <p><strong>Assigned Severity:</strong> <span class="tag tag-core">' + incident.severity + '</span></p>',
      '  </div>',
      '</div>',
      '<div class="ap-step">',
      '  <span class="ap-step-num">Step 2: Mitigation Synthesis (Chained from Step 1)</span>',
      '  <div class="ap-card">',
      '    <p><strong>Action:</strong> Scale ' + incident.service + ' workers, drain unhealthy pods, and alert on-call team.</p>',
      '    <p><strong>Estimated TTR:</strong> ' + (incident.severity === 'SEV1' ? '15 minutes' : '45 minutes') + '</p>',
      '  </div>',
      '</div>',
      '<div class="ap-meta">Execution: 2 sequential LLM calls | Latency: ~520ms | Deterministic Pipeline</div>'
    ].join('\n');
  }

  function renderRouting(incident) {
    var route = 'technical';
    var handler = 'TechnicalDiagnosticsHandler';
    if (incident.service === 'billing-db') {
      route = 'database';
      handler = 'DatabaseReliabilityHandler';
    } else if (incident.service === 'relay-service') {
      route = 'networking';
      handler = 'TrafficDeliveryHandler';
    }

    return [
      '<div class="ap-step">',
      '  <span class="ap-step-num">Classifier: Route Evaluation</span>',
      '  <p><strong>Predicted Route:</strong> <code>' + route + '</code> (Confidence: 0.94)</p>',
      '  <p><strong>Target Handler:</strong> <code>' + handler + '</code></p>',
      '</div>',
      '<div class="ap-step">',
      '  <span class="ap-step-num">Dispatched Specialist Execution</span>',
      '  <div class="ap-card">',
      '    <p><strong>Specialist Response:</strong> Handler [' + handler + '] activated diagnostic playbook for ' + incident.id + '. Targeted probe dispatched to ' + incident.service + '.</p>',
      '  </div>',
      '</div>',
      '<div class="ap-meta">Execution: 1 classification call + 1 specialized call | Zero prompt bloat | Single branch</div>'
    ].join('\n');
  }

  function renderParallel(incident) {
    var services = Object.keys(incident.logs);
    var cards = services.map(function (svc) {
      var lines = incident.logs[svc];
      var errCount = 0;
      for (var j = 0; j < lines.length; j += 1) {
        if (lines[j].indexOf('ERROR') !== -1 || lines[j].indexOf('FATAL') !== -1) errCount += 1;
      }
      return [
        '  <div class="ap-worker-card">',
        '    <strong>Worker: ' + svc + '</strong>',
        '    <p>' + errCount + ' errors in ' + lines.length + ' lines</p>',
        '    <span class="hint">' + (errCount > 0 ? 'Fault detected' : 'Healthy') + '</span>',
        '  </div>'
      ].join('\n');
    }).join('\n');

    return [
      '<div class="ap-step">',
      '  <span class="ap-step-num">Fan-Out: Parallel Worker Log Inspectors</span>',
      '  <div class="ap-worker-grid">',
      cards,
      '  </div>',
      '</div>',
      '<div class="ap-step">',
      '  <span class="ap-step-num">Fan-In: Synthesis Aggregator</span>',
      '  <div class="ap-card">',
      '    <p><strong>Primary Suspect:</strong> <code>' + incident.service + '</code></p>',
      '    <p><strong>Aggregated Root Cause:</strong> Fault signature isolated to ' + incident.service + ' while peer services remained within normal thresholds.</p>',
      '  </div>',
      '</div>',
      '<div class="ap-meta">Execution: ' + services.length + ' workers executed in parallel | Aggregator latency: ~280ms</div>'
    ].join('\n');
  }

  function renderEvaluator(incident) {
    return [
      '<div class="ap-step">',
      '  <span class="ap-step-num">Iteration 1: Initial Draft Evaluation</span>',
      '  <div class="ap-card">',
      '    <p><em>"Incident ' + incident.id + ' occurred due to engineer mistake in deployment."</em></p>',
      '    <p><strong>Rubric Score:</strong> 40/100 &mdash; <span class="tag">FAILED</span></p>',
      '    <ul class="hint">',
      '      <li>[Failed] Blameless language required (remove individual blame)</li>',
      '      <li>[Failed] Missing explicit UTC timeline</li>',
      '      <li>[Failed] Missing customer impact statement</li>',
      '    </ul>',
      '  </div>',
      '</div>',
      '<div class="ap-step">',
      '  <span class="ap-step-num">Iteration 2: Optimizer Refinement</span>',
      '  <div class="ap-card">',
      '    <p><strong>Refined Postmortem:</strong> <code>' + incident.title + '</code></p>',
      '    <p><strong>Timeline:</strong> 14:00 UTC Alert &rarr; 14:15 UTC Mitigated.</p>',
      '    <p><strong>Impact:</strong> ' + incident.description + '</p>',
      '    <p><strong>Action Items:</strong> Automated rollback test and health check alerting.</p>',
      '    <p><strong>Rubric Score:</strong> 100/100 &mdash; <span class="tag tag-core">PASSED</span> (Converged)</p>',
      '  </div>',
      '</div>',
      '<div class="ap-meta">Execution: Generator &harr; Evaluator loop | Iterations: 2 | Passed the rubric in this example</div>'
    ].join('\n');
  }

  function update() {
    var incident = getSelectedIncident();
    var pattern = getSelectedPattern();

    if (traceEl) {
      if (pattern === "chaining") {
        traceEl.innerHTML = renderChaining(incident);
      } else if (pattern === "routing") {
        traceEl.innerHTML = renderRouting(incident);
      } else if (pattern === "parallel") {
        traceEl.innerHTML = renderParallel(incident);
      } else if (pattern === "evaluator") {
        traceEl.innerHTML = renderEvaluator(incident);
      }
    }

    if (statusEl) {
      statusEl.textContent = 'Showing ' + pattern + ' pattern on incident ' + incident.id + '.';
    }
  }

  function reset() {
    if (incidentSelect) incidentSelect.selectedIndex = 0;
    for (var i = 0; i < patternRadios.length; i += 1) {
      patternRadios[i].checked = (patternRadios[i].value === "chaining");
    }
    update();
  }

  if (incidentSelect) {
    incidentSelect.addEventListener("change", update);
  }
  for (var i = 0; i < patternRadios.length; i += 1) {
    patternRadios[i].addEventListener("change", update);
  }
  if (resetBtn) {
    resetBtn.addEventListener("click", reset);
  }

  // Initial render
  update();
})();
