/* Chapter 21: Long-Running Task Replay Playground
 *
 * Interactive step-through of a durable task lifecycle:
 * Plan -> Step Execution -> Progress Journal Checkpoint -> Simulated Crash -> Resume with Idempotency Deduplication.
 *
 * WCAG 2.2 AA compliant: keyboard accessible, ARIA live region, high contrast indicators.
 */

(function () {
  "use strict";

  var root = document.getElementById("long-task-playground");
  if (!root) return;

  var STEPS = [
    {
      index: 0,
      title: "Task Initialized",
      action: "init",
      description: "Ambient agent receives overnight triage assignment. Progress ledger initialized.",
      journal: { taskId: "task_inc_901", completedKeys: [], status: "in_progress" },
      deduped: false,
      log: "Task task_inc_901 initialized. 0 checkpoints recorded.",
    },
    {
      index: 1,
      title: "Step 1: Fetch Incident Telemetry",
      action: "fetch_telemetry",
      idempotencyKey: "idem_inc_901_fetch",
      description: "Agent calls telemetry API. Output saved to checkpoint journal.",
      journal: { taskId: "task_inc_901", completedKeys: ["idem_inc_901_fetch"], status: "in_progress" },
      deduped: false,
      log: "EXECUTED: fetch_telemetry (key: idem_inc_901_fetch) -> 42 error traces captured. Checkpoint 1 committed.",
    },
    {
      index: 2,
      title: "Step 2: Generate Triage Plan",
      action: "generate_plan",
      idempotencyKey: "idem_inc_901_plan",
      description: "Model analyzes logs and formulates remediation proposal. Checkpoint updated.",
      journal: { taskId: "task_inc_901", completedKeys: ["idem_inc_901_fetch", "idem_inc_901_plan"], status: "in_progress" },
      deduped: false,
      log: "EXECUTED: generate_plan (key: idem_inc_901_plan) -> Identified root cause: connection pool exhaustion. Checkpoint 2 committed.",
    },
    {
      index: 3,
      title: "Interruption: Worker Killed",
      action: "crash",
      description: "Spot instance reclaimed or worker pod terminated. Process memory cleared.",
      journal: { taskId: "task_inc_901", completedKeys: ["idem_inc_901_fetch", "idem_inc_901_plan"], status: "interrupted" },
      deduped: false,
      log: "SIGNAL: SIGTERM received. Worker shut down abruptly. Journal safely persisted to durable storage.",
    },
    {
      index: 4,
      title: "Resume: Step 1 & 2 Skipped",
      action: "resume_dedupe",
      description: "New worker starts. Reads journal. Drops duplicate calls to fetch and plan.",
      journal: { taskId: "task_inc_901", completedKeys: ["idem_inc_901_fetch", "idem_inc_901_plan"], status: "resumed" },
      deduped: true,
      log: "RESUMED from journal: Keys idem_inc_901_fetch and idem_inc_901_plan match! Side-effects skipped (0 duplicate calls).",
    },
    {
      index: 5,
      title: "Step 3: Deposit in Approval Inbox",
      action: "deposit_inbox",
      idempotencyKey: "idem_inc_901_inbox",
      description: "Agent deposits triage draft in human approval inbox. Task completes.",
      journal: { taskId: "task_inc_901", completedKeys: ["idem_inc_901_fetch", "idem_inc_901_plan", "idem_inc_901_inbox"], status: "completed" },
      deduped: false,
      log: "EXECUTED: deposit_inbox (key: idem_inc_901_inbox) -> Draft ready in human approval queue. Task completed cleanly.",
    },
  ];

  var currentStep = 0;

  function render() {
    var stepData = STEPS[currentStep];

    var stepNumEl = root.querySelector("[data-replay='step-num']");
    var titleEl = root.querySelector("[data-replay='title']");
    var descEl = root.querySelector("[data-replay='desc']");
    var journalEl = root.querySelector("[data-replay='journal']");
    var logEl = root.querySelector("[data-replay='log']");
    var dedupeBadge = root.querySelector("[data-replay='dedupe-badge']");

    if (stepNumEl) stepNumEl.textContent = "Step " + (currentStep + 1) + " of " + STEPS.length;
    if (titleEl) titleEl.textContent = stepData.title;
    if (descEl) descEl.textContent = stepData.description;
    if (journalEl) journalEl.textContent = JSON.stringify(stepData.journal, null, 2);
    if (logEl) logEl.textContent = stepData.log;

    if (dedupeBadge) {
      if (stepData.deduped) {
        dedupeBadge.style.display = "inline-block";
        dedupeBadge.textContent = "Idempotency Filter: Duplicate Suppressed";
      } else {
        dedupeBadge.style.display = "none";
      }
    }

    var prevBtn = root.querySelector("[data-action='prev-step']");
    var nextBtn = root.querySelector("[data-action='next-step']");
    if (prevBtn) prevBtn.disabled = currentStep === 0;
    if (nextBtn) nextBtn.disabled = currentStep === STEPS.length - 1;
  }

  root.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-action]");
    if (!btn) return;

    var action = btn.getAttribute("data-action");
    if (action === "next-step" && currentStep < STEPS.length - 1) {
      currentStep++;
      render();
    } else if (action === "prev-step" && currentStep > 0) {
      currentStep--;
      render();
    } else if (action === "reset") {
      currentStep = 0;
      render();
    } else if (action === "simulate-crash") {
      currentStep = 3;
      render();
    } else if (action === "resume") {
      currentStep = 4;
      render();
    }
  });

  render();
})();
