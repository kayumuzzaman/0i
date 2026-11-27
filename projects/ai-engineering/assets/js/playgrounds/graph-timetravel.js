/* Chapter 19: LangGraph Time Travel & Checkpoint Playground
 *
 * Interactive step-through of a StateGraph execution with checkpoints,
 * interrupt handling, and time travel (forking execution from past checkpoints).
 *
 * WCAG 2.2 AA compliant: keyboard accessible, ARIA live updates, high-contrast states.
 */

(function () {
  "use strict";

  var root = document.getElementById("graph-timetravel-playground");
  if (!root) return;

  var INITIAL_CHECKPOINTS = [
    {
      id: "cp-1",
      node: "evaluateRisk",
      state: {
        orderId: "ORD-902",
        amount: 85.0,
        riskScore: 0.85,
        status: "evaluating",
        approved: null,
        trace: ["evaluateRisk"],
      },
      description: "Initial evaluation computes risk score 0.85 (high risk).",
    },
    {
      id: "cp-2",
      node: "approvalGate",
      state: {
        orderId: "ORD-902",
        amount: 85.0,
        riskScore: 0.85,
        status: "interrupted",
        approved: null,
        trace: ["evaluateRisk", "approvalGate"],
      },
      description: "Interrupt triggered: Amount > $50 requires human supervisor signoff.",
    },
    {
      id: "cp-3a",
      node: "executeRefund",
      branch: "approved",
      state: {
        orderId: "ORD-902",
        amount: 85.0,
        riskScore: 0.85,
        status: "completed",
        approved: true,
        refundReceiptId: "REF-ORD-902-85",
        trace: ["evaluateRisk", "approvalGate", "executeRefund"],
      },
      description: "Supervisor approved refund. Transaction posted.",
    },
    {
      id: "cp-3b",
      node: "rejectRefund",
      branch: "rejected",
      state: {
        orderId: "ORD-902",
        amount: 85.0,
        riskScore: 0.85,
        status: "rejected",
        approved: false,
        refundReceiptId: null,
        trace: ["evaluateRisk", "approvalGate", "rejectRefund"],
      },
      description: "Supervisor rejected refund. Escalated to fraud desk.",
    },
  ];

  var currentCheckpointIndex = 1; // Default to the interrupt state
  var activeBranch = "approved";

  function getActiveCheckpoints() {
    return [
      INITIAL_CHECKPOINTS[0],
      INITIAL_CHECKPOINTS[1],
      activeBranch === "approved" ? INITIAL_CHECKPOINTS[2] : INITIAL_CHECKPOINTS[3],
    ];
  }

  function render() {
    var checkpoints = getActiveCheckpoints();
    var cp = checkpoints[currentCheckpointIndex];

    root.innerHTML =
      '<div class="playground-panel" role="region" aria-label="LangGraph time travel simulator">' +
      '  <div class="playground-header">' +
      "    <h4>Graph State &amp; Time Travel Simulator</h4>" +
      '    <p class="playground-desc">Inspect checkpoints, handle interrupts, and fork execution from earlier state snapshots.</p>' +
      "  </div>" +
      '  <div class="graph-visual">' +
      '    <div class="node-pill ' + (cp.node === "evaluateRisk" ? "active" : "") + '">1. evaluateRisk</div>' +
      '    <div class="graph-edge">➔</div>' +
      '    <div class="node-pill ' + (cp.node === "approvalGate" ? "active" : "") + '">2. approvalGate (interrupt)</div>' +
      '    <div class="graph-edge">➔</div>' +
      '    <div class="node-pill ' + (cp.node === "executeRefund" || cp.node === "rejectRefund" ? "active" : "") + '">' +
      (activeBranch === "approved" ? "3. executeRefund" : "3. rejectRefund") +
      "    </div>" +
      "  </div>" +
      '  <div class="timeline-bar" role="tablist" aria-label="Checkpoint timeline">' +
      checkpoints
        .map(function (item, idx) {
          return (
            '<button type="button" role="tab" aria-selected="' +
            (idx === currentCheckpointIndex ? "true" : "false") +
            '" class="btn timeline-tab ' +
            (idx === currentCheckpointIndex ? "btn-primary active" : "") +
            '" data-idx="' +
            idx +
            '">' +
            item.id +
            " (" +
            item.node +
            ")" +
            "</button>"
          );
        })
        .join(" ") +
      "  </div>" +
      '  <div class="checkpoint-body" aria-live="polite">' +
      '    <p><strong>Checkpoint Description:</strong> ' + cp.description + "</p>" +
      '    <div class="code-box">' +
      '      <div class="code-header"><span>State Snapshot (' + cp.id + ")</span></div>" +
      "      <pre><code>" + JSON.stringify(cp.state, null, 2) + "</code></pre>" +
      "    </div>" +
      "  </div>" +
      '  <div class="timetravel-controls">' +
      '    <strong>Time Travel Fork:</strong> ' +
      '    <button type="button" id="tt-fork-approve" class="btn ' + (activeBranch === "approved" ? "btn-primary" : "") + '">Branch: Supervisor Approves</button>' +
      '    <button type="button" id="tt-fork-reject" class="btn ' + (activeBranch === "rejected" ? "btn-primary" : "") + '">Branch: Supervisor Rejects</button>' +
      "  </div>" +
      "</div>";

    var tabs = root.querySelectorAll(".timeline-tab");
    tabs.forEach(function (tab) {
      tab.addEventListener("click", function (e) {
        currentCheckpointIndex = parseInt(e.currentTarget.getAttribute("data-idx"), 10);
        render();
      });
    });

    var approveBtn = document.getElementById("tt-fork-approve");
    if (approveBtn) {
      approveBtn.addEventListener("click", function () {
        activeBranch = "approved";
        currentCheckpointIndex = 2;
        render();
      });
    }

    var rejectBtn = document.getElementById("tt-fork-reject");
    if (rejectBtn) {
      rejectBtn.addEventListener("click", function () {
        activeBranch = "rejected";
        currentCheckpointIndex = 2;
        render();
      });
    }
  }

  render();
})();
