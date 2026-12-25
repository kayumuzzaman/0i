/* Chapter 22: Code Interpreter Sandbox Playground
 *
 * Interactive step-through of sandbox isolation, permission gate classification
 * (Auto / Ask / Deny), resource limits, and execution stream capture.
 *
 * WCAG 2.2 AA compliant: keyboard accessible, ARIA live region, high contrast indicators.
 */

(function () {
  "use strict";

  var root = document.getElementById("code-interpreter-playground");
  if (!root) return;

  var SCENARIOS = {
    analysis: {
      name: "Safe Data Analysis",
      command: "python -c 'import json; print(json.dumps({\"p95_latency_ms\": 42.1, \"status\": \"nominal\"}))'",
      permission: "auto",
      reason: "Runs without asking because the sandbox limits it, not because the command is known to be read-only.",
      exitCode: 0,
      stdout: '{"p95_latency_ms": 42.1, "status": "nominal"}',
      stderr: "",
      timedOut: false,
    },
    mutation: {
      name: "Mutating Cloud Action",
      command: "curl -X POST https://api.kestrel.internal/v1/failover -d '{\"target\": \"us-east-1\"}'",
      permission: "ask",
      reason: "Network call with state mutation. Suspended for human approval.",
      exitCode: 0,
      stdout: "Approval granted by operator oncall-01.\nFailover initiated.",
      stderr: "",
      timedOut: false,
    },
    destructive: {
      name: "Privileged / Destructive Command",
      command: "rm -rf /var/lib/postgresql/data",
      permission: "deny",
      reason: "SecurityPolicyViolation: Recursive file deletion intercepted by sandbox boundary.",
      exitCode: 126,
      stdout: "",
      stderr: "PermissionDenied: Command 'rm' is blocked by permission classifier.",
      timedOut: false,
    },
    timeout: {
      name: "Runaway Infinite Loop",
      command: "python -c 'import time; time.sleep(10)'",
      permission: "auto",
      reason: "Runs without asking because the sandbox limits it. Here the time limit stopped it.",
      exitCode: 124,
      stdout: "",
      stderr: "TimeoutError: Execution exceeded 500ms wall-clock ceiling.",
      timedOut: true,
    },
  };

  var currentScenario = "analysis";

  function render() {
    var sc = SCENARIOS[currentScenario];

    var codeEl = root.querySelector("[data-interpreter='code']");
    var permBadge = root.querySelector("[data-interpreter='perm-badge']");
    var reasonEl = root.querySelector("[data-interpreter='reason']");
    var stdoutEl = root.querySelector("[data-interpreter='stdout']");
    var stderrEl = root.querySelector("[data-interpreter='stderr']");
    var exitCodeEl = root.querySelector("[data-interpreter='exit-code']");

    if (codeEl) codeEl.textContent = sc.command;
    if (reasonEl) reasonEl.textContent = sc.reason;
    if (stdoutEl) stdoutEl.textContent = sc.stdout || "(empty stdout)";
    if (stderrEl) stderrEl.textContent = sc.stderr || "(empty stderr)";
    if (exitCodeEl) exitCodeEl.textContent = sc.exitCode;

    if (permBadge) {
      permBadge.textContent = "Mode: " + sc.permission.toUpperCase();
      permBadge.className = "badge";
      if (sc.permission === "auto") {
        permBadge.classList.add("badge-success");
      } else if (sc.permission === "ask") {
        permBadge.classList.add("badge-warning");
      } else {
        permBadge.classList.add("badge-danger");
      }
    }
  }

  root.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-scenario]");
    if (btn) {
      var s = btn.getAttribute("data-scenario");
      if (SCENARIOS[s]) {
        currentScenario = s;
        render();
      }
    }
  });

  render();
})();
