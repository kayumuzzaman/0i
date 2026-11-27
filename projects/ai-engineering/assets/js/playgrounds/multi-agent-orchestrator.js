/**
 * Chapter 20 Playground: Multi-Agent Orchestrator
 *
 * Demonstrates supervisor routing, blackboard context sharing,
 * worker specialization, and consensus voting.
 * Follows WCAG 2.2 AA standards: explicit labels, keyboard operable, accessible status announcements.
 */
(function () {
  "use strict";

  const root = document.getElementById("multi-agent-orchestrator");
  if (!root) return;

  const taskSelect = root.querySelector("#select-task");
  const patternSelect = root.querySelector("#select-pattern");
  const btnRun = root.querySelector("#btn-run-orchestrator");
  const btnInjectFault = root.querySelector("#btn-inject-fault");
  const btnReset = root.querySelector("#btn-reset-orchestrator");
  const panel = root.querySelector("#orchestrator-status-panel");
  const blackboardView = root.querySelector("#blackboard-view");

  if (!btnRun || !panel) return;

  let blackboard = {};
  let logs = [];

  function appendLog(agent, msg) {
    const timestamp = new Date().toISOString().substring(11, 19);
    logs.push(`[${timestamp}] [${agent}] ${msg}`);
  }

  function render(statusTitle, statusClass) {
    const logHtml = logs.map(function (line) {
      return `<div class="log-line">${line}</div>`;
    }).join("");

    const bbEntries = Object.keys(blackboard).length === 0
      ? "<em>Blackboard is empty.</em>"
      : Object.entries(blackboard)
          .map(function ([k, v]) {
            return `<div><strong>${k}:</strong> <code>${v}</code></div>`;
          })
          .join("");

    panel.innerHTML = `
      <div class="status-badge ${statusClass || "status-info"}">${statusTitle}</div>
      <div class="orchestrator-logs" aria-live="polite">${logHtml}</div>
    `;

    if (blackboardView) {
      blackboardView.innerHTML = bbEntries;
    }
  }

  function runWorkflow() {
    logs = [];
    blackboard = {};
    const task = taskSelect ? taskSelect.value : "Implement cache warming pipeline";
    const pattern = patternSelect ? patternSelect.value : "supervisor";

    appendLog("SUPERVISOR", `Received incoming objective: "${task}"`);
    appendLog("SUPERVISOR", `Orchestration strategy: ${pattern.toUpperCase()}`);

    if (pattern === "supervisor") {
      appendLog("SUPERVISOR", "Step 1: Routing to RESEARCHER for technical specifications");
      blackboard["research_spec"] = `Spec: Architecture requirements for ${task}`;
      appendLog("RESEARCHER", `Generated spec -> committed to blackboard: "${blackboard['research_spec']}"`);

      appendLog("SUPERVISOR", "Step 2: Routing to CODER with shared context [research_spec]");
      blackboard["code_implementation"] = `Implementation: Clean module written for ${task}`;
      appendLog("CODER", `Consolidated spec and produced code -> committed to blackboard`);

      appendLog("SUPERVISOR", "Step 3: Routing to REVIEWER for lint, security, and verification");
      blackboard["review_decision"] = "APPROVED (100% test pass, 0 security findings)";
      appendLog("REVIEWER", `Audited code against policy -> ${blackboard['review_decision']}`);

      appendLog("SUPERVISOR", "Workflow completed successfully. Final synthesis compiled.");
      render("WORKFLOW COMPLETED: ALL AGENTS FINISHED", "status-success");
    } else if (pattern === "parallel") {
      appendLog("SUPERVISOR", "Broadcasting task concurrently to specialist panel [Security, Performance, Reliability]");
      blackboard["security_vote"] = "APPROVE (no PII leakage or credential exposure)";
      blackboard["perf_vote"] = "APPROVE (p99 latency bounded under 15ms)";
      blackboard["reliability_vote"] = "APPROVE (circuit breaker installed)";
      appendLog("SECURITY_AGENT", blackboard["security_vote"]);
      appendLog("PERFORMANCE_AGENT", blackboard["perf_vote"]);
      appendLog("RELIABILITY_AGENT", blackboard["reliability_vote"]);
      appendLog("CONSENSUS_AGGREGATOR", "Consensus: 3/3 APPROVE (100% unanimity) -> Action authorized");
      render("CONSENSUS REACHED: UNANIMOUS APPROVAL", "status-success");
    } else {
      appendLog("AGENT_A", `Initial analysis on ${task}`);
      appendLog("AGENT_B", "Refining output from Agent A");
      blackboard["final_output"] = `Delivered pipeline for ${task}`;
      render("PIPELINE COMPLETED", "status-success");
    }
  }

  function injectFault() {
    logs = [];
    appendLog("SUPERVISOR", "FAULT SIMULATION: Worker [CODER] timed out after 30s");
    appendLog("SUPERVISOR", "Supervisor supervisor circuit breaker active -> rescheduling with retry policy");
    appendLog("SUPERVISOR", "Fallback worker [CODER_BACKUP] engaged with context snapshot");
    blackboard["code_implementation"] = "Fallback implementation recovered from scratchpad checkpoint";
    appendLog("CODER_BACKUP", "State restored from checkpoint. Generation succeeded.");
    appendLog("SUPERVISOR", "Workflow recovered without pipeline failure.");
    render("FAULT INJECTED & RECOVERED BY SUPERVISOR", "status-warning");
  }

  function resetAll() {
    logs = [];
    blackboard = {};
    render("Orchestrator Idle. Ready to dispatch.", "status-info");
  }

  btnRun.addEventListener("click", runWorkflow);
  if (btnInjectFault) btnInjectFault.addEventListener("click", injectFault);
  if (btnReset) btnReset.addEventListener("click", resetAll);

  // Initial state
  resetAll();
})();
