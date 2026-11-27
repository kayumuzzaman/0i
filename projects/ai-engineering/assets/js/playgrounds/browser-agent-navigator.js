/**
 * Chapter 23 Playground: Browser Agent Navigator
 *
 * Demonstrates a recorded browser-agent run, step-by-step accessibility tree
 * traversal, action execution, and human-in-the-loop approval.
 * Follows WCAG 2.2 AA standards: keyboard operable, explicit labels, screen-reader status announcements.
 */
(function () {
  "use strict";

  const root = document.getElementById("browser-agent-navigator");
  if (!root) return;

  const stepForwardBtn = root.querySelector("#btn-step-forward");
  const stepBackwardBtn = root.querySelector("#btn-step-backward");
  const resetBtn = root.querySelector("#btn-reset-browser");
  const approveBtn = root.querySelector("#btn-approve-action");
  const rejectBtn = root.querySelector("#btn-reject-action");
  const actionPanel = root.querySelector("#browser-action-panel");
  const viewportPanel = root.querySelector("#browser-viewport");
  const viewModeSelect = root.querySelector("#select-view-mode");

  if (!stepForwardBtn || !actionPanel) return;

  const STEPS = [
    {
      step: 1,
      title: "Step 1: Navigate to Billing Portal",
      url: "https://kestrel.internal/checkout",
      action: "navigate",
      target: "window",
      detail: "Page loaded. Parsed 4 accessibility nodes.",
      a11yTree: [
        '[heading] "Checkout Cart" (level 1)',
        '[textbox] "Billing Email" (value: "")',
        '[button] "Apply Coupon" (enabled)',
        '[button] "Submit Order" (enabled)'
      ],
      domVisual: '<div class="browser-mock-card"><h3>Checkout Cart</h3><p><label for="mock-email">Billing Email:</label> <input id="mock-email" type="text" readonly value=""></p><p><button type="button" class="btn btn-secondary">Apply Coupon</button> <button type="button" class="btn btn-primary">Submit Order</button></p></div>',
      requiresApproval: false
    },
    {
      step: 2,
      title: "Step 2: Fill Billing Email",
      url: "https://kestrel.internal/checkout",
      action: "fill",
      target: 'textbox "Billing Email"',
      detail: 'Typed "agent-runner@kestrel.internal" into email input.',
      a11yTree: [
        '[heading] "Checkout Cart" (level 1)',
        '[textbox] "Billing Email" (value: "agent-runner@kestrel.internal")',
        '[button] "Apply Coupon" (enabled)',
        '[button] "Submit Order" (enabled)'
      ],
      domVisual: '<div class="browser-mock-card"><h3>Checkout Cart</h3><p><label for="mock-email">Billing Email:</label> <input id="mock-email" type="text" readonly class="highlight-field" value="agent-runner@kestrel.internal"></p><p><button type="button" class="btn btn-secondary">Apply Coupon</button> <button type="button" class="btn btn-primary">Submit Order</button></p></div>',
      requiresApproval: false
    },
    {
      step: 3,
      title: "Step 3: Click Apply Coupon",
      url: "https://kestrel.internal/checkout",
      action: "click",
      target: 'button "Apply Coupon"',
      detail: 'Dispatched click on [button "Apply Coupon"]. Promo discount 20% applied.',
      a11yTree: [
        '[heading] "Checkout Cart" (level 1)',
        '[textbox] "Billing Email" (value: "agent-runner@kestrel.internal")',
        '[button] "Apply Coupon" (applied: 20% off)',
        '[button] "Submit Order" (enabled)'
      ],
      domVisual: '<div class="browser-mock-card"><h3>Checkout Cart</h3><p><label for="mock-email">Billing Email:</label> <input id="mock-email" type="text" readonly value="agent-runner@kestrel.internal"></p><p><span class="badge badge-success">Promo Applied (-20%)</span></p><p><button type="button" class="btn btn-secondary">Apply Coupon</button> <button type="button" class="btn btn-primary">Submit Order</button></p></div>',
      requiresApproval: false
    },
    {
      step: 4,
      title: "Step 4: Submit Order (Gated Action)",
      url: "https://kestrel.internal/checkout",
      action: "submit",
      target: 'button "Submit Order"',
      detail: 'SENSITIVE ACTION DETECTED. Form submission charges credit card. Waiting for human approval...',
      a11yTree: [
        '[heading] "Checkout Cart" (level 1)',
        '[textbox] "Billing Email" (value: "agent-runner@kestrel.internal")',
        '[button] "Apply Coupon" (applied)',
        '[button] "Submit Order" (BLOCKED BY APPROVAL GATE)'
      ],
      domVisual: '<div class="browser-mock-card"><h3>Checkout Cart</h3><p><label for="mock-email">Billing Email:</label> <input id="mock-email" type="text" readonly value="agent-runner@kestrel.internal"></p><p><button type="button" class="btn btn-secondary">Apply Coupon</button> <button type="button" class="btn btn-danger highlight-pulse">Submit Order (Pending Approval)</button></p></div>',
      requiresApproval: true
    },
    {
      step: 5,
      title: "Step 5: Order Confirmed",
      url: "https://kestrel.internal/order/ORD-99120",
      action: "complete",
      target: 'window',
      detail: 'Action authorized by operator. Received HTTP 200 OK. Order confirmation ORD-99120 issued.',
      a11yTree: [
        '[heading] "Order Confirmed!" (level 1)',
        '[status] "Confirmation ID: ORD-99120"',
        '[button] "Return to Dashboard"'
      ],
      domVisual: '<div class="browser-mock-card"><h3>Order Confirmed!</h3><p>Confirmation ID: <code>ORD-99120</code></p><p class="badge badge-success">Payment Processed Successfully</p></div>',
      requiresApproval: false
    }
  ];

  let currentStepIdx = 0;
  let isApproved = false;

  function render() {
    const cur = STEPS[currentStepIdx];
    const isA11y = viewModeSelect && viewModeSelect.value === "a11y";

    // Viewport render
    if (viewportPanel) {
      if (isA11y) {
        viewportPanel.innerHTML = `
          <div class="a11y-tree-display">
            <div class="a11y-tree-header">Accessibility Tree Snapshot (Role + Accessible Name)</div>
            <pre tabindex="0"><code>${cur.a11yTree.join("\n")}</code></pre>
          </div>
        `;
      } else {
        viewportPanel.innerHTML = cur.domVisual;
      }
    }

    // Action panel render
    let statusBadge = `<span class="status-badge status-info">Step ${cur.step} of ${STEPS.length}</span>`;
    if (cur.requiresApproval && !isApproved) {
      statusBadge = `<span class="status-badge status-warning">APPROVAL REQUIRED</span>`;
    } else if (cur.step === 5) {
      statusBadge = `<span class="status-badge status-success">COMPLETED</span>`;
    }

    actionPanel.innerHTML = `
      ${statusBadge}
      <h4>${cur.title}</h4>
      <div class="action-meta">
        <div><strong>URL:</strong> <code>${cur.url}</code></div>
        <div><strong>Action:</strong> <code>${cur.action}</code> &rarr; <em>${cur.target}</em></div>
        <div><strong>Log:</strong> ${cur.detail}</div>
      </div>
    `;

    // Approval buttons visibility
    if (cur.requiresApproval && !isApproved) {
      if (approveBtn) approveBtn.style.display = "inline-block";
      if (rejectBtn) rejectBtn.style.display = "inline-block";
      if (stepForwardBtn) stepForwardBtn.disabled = true;
    } else {
      if (approveBtn) approveBtn.style.display = "none";
      if (rejectBtn) rejectBtn.style.display = "none";
      if (stepForwardBtn) stepForwardBtn.disabled = (currentStepIdx >= STEPS.length - 1);
    }

    if (stepBackwardBtn) {
      stepBackwardBtn.disabled = (currentStepIdx <= 0);
    }
  }

  stepForwardBtn.addEventListener("click", function () {
    if (currentStepIdx < STEPS.length - 1) {
      currentStepIdx++;
      render();
    }
  });

  if (stepBackwardBtn) {
    stepBackwardBtn.addEventListener("click", function () {
      if (currentStepIdx > 0) {
        currentStepIdx--;
        isApproved = false;
        render();
      }
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener("click", function () {
      currentStepIdx = 0;
      isApproved = false;
      render();
    });
  }

  if (approveBtn) {
    approveBtn.addEventListener("click", function () {
      isApproved = true;
      currentStepIdx = 4; // Advance to confirmed
      render();
    });
  }

  if (rejectBtn) {
    rejectBtn.addEventListener("click", function () {
      isApproved = false;
      actionPanel.innerHTML += `<div class="status-badge status-danger">ACTION REJECTED BY OPERATOR. Execution halted.</div>`;
    });
  }

  if (viewModeSelect) {
    viewModeSelect.addEventListener("change", render);
  }

  // Initial render
  render();
})();
