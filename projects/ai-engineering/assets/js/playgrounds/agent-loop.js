/* Chapter 18: Agent Loop Playground
 *
 * Interactive step-through of the autonomous agent loop:
 * Perception -> Thought -> Action -> Observation -> Reflection -> Final Answer.
 * Displays iteration counter, token/cost estimation, and stopping criteria.
 *
 * WCAG 2.2 AA compliant: keyboard-accessible, ARIA live region for screen readers,
 * high-contrast indicators, reduced motion support.
 */

(function () {
  "use strict";

  var root = document.getElementById("agent-loop-playground");
  if (!root) return;

  var SCENARIOS = {
    normal: {
      name: "Standard ReAct Loop (Success)",
      description: "Order refund calculation resolving in 4 turns with tool use.",
      steps: [
        {
          step: 0,
          phase: "Perception / User Input",
          thought: "Received request: 'Check order #1042 and apply a 15% refund on $200.'",
          action: null,
          observation: null,
          reflection: "Goal identified: Verify order #1042, calculate 15% discount, formulate response.",
          tokens: 45,
          cost: 0.00014,
          stopping: "Running: Step 0 of 5",
        },
        {
          step: 1,
          phase: "Thought & Action (Step 1)",
          thought: "I need to verify that order #1042 exists and is eligible for a refund.",
          action: 'lookup_order({"orderId":"1042"})',
          observation: '{"orderId":"1042","status":"delivered","subtotal":200}',
          reflection: "Order is confirmed delivered with subtotal $200. Eligible for 15% refund.",
          tokens: 110,
          cost: 0.00035,
          stopping: "Running: Step 1 of 5",
        },
        {
          step: 2,
          phase: "Thought & Action (Step 2)",
          thought: "Now calculate 15% of $200 using the calculation tool.",
          action: 'calculate({"amount":200,"rate":0.15})',
          observation: '{"discount":30,"net":170}',
          reflection: "Discount calculated as $30; net remaining is $170. All facts acquired.",
          tokens: 185,
          cost: 0.00058,
          stopping: "Running: Step 2 of 5",
        },
        {
          step: 3,
          phase: "Final Answer (Completed)",
          thought: "All necessary details are verified and computed. Formulating final response.",
          action: null,
          observation: null,
          reflection: "Stopping condition met: final answer formulated with all evidence cited.",
          finalAnswer: "Order #1042 is confirmed delivered. A 15% refund of $30 has been calculated, resulting in a net total of $170.",
          tokens: 240,
          cost: 0.00076,
          stopping: "Completed: Goal Achieved",
        },
      ],
    },
    cycle: {
      name: "Cycle Detection (Loop Prevention)",
      description: "Agent gets stuck in a repetitive loop; cycle detector halts execution.",
      steps: [
        {
          step: 0,
          phase: "Perception / User Input",
          thought: "Received request: 'Check status of remote worker node-9.'",
          action: null,
          observation: null,
          reflection: "Goal: Query node-9 status.",
          tokens: 30,
          cost: 0.00009,
          stopping: "Running: Step 0 of 5",
        },
        {
          step: 1,
          phase: "Thought & Action (Step 1)",
          thought: "Querying remote status for node-9.",
          action: 'get_node_status({"node":"node-9"})',
          observation: '{"node":"node-9","state":"syncing"}',
          reflection: "Node is syncing. Querying again to check if it finished.",
          tokens: 85,
          cost: 0.00027,
          stopping: "Running: Step 1 of 5",
        },
        {
          step: 2,
          phase: "Cycle Warning (Step 2)",
          thought: "Checking node-9 again with identical parameters.",
          action: 'get_node_status({"node":"node-9"})',
          observation: '{"node":"node-9","state":"syncing"}',
          reflection: "Duplicate tool call detected. Evaluating repetition threshold.",
          tokens: 140,
          cost: 0.00045,
          stopping: "Warning: Consecutive duplicate call",
        },
        {
          step: 3,
          phase: "Cycle Detector Intercept (Halt)",
          thought: "Detected periodic repetition: get_node_status('node-9') called consecutively.",
          action: null,
          observation: null,
          reflection: "Cycle detector triggered: loop aborted to prevent infinite token consumption.",
          finalAnswer: "Execution halted: duplicate tool cycle detected on get_node_status(node-9). Node remains in 'syncing' state.",
          tokens: 185,
          cost: 0.00059,
          stopping: "Stopped: Cycle Detected",
        },
      ],
    },
    budget: {
      name: "Budget Guardrail (Step Limit)",
      description: "Agent exhausts allocated step limit and provides graceful fallback.",
      steps: [
        {
          step: 0,
          phase: "Perception / User Input",
          thought: "Received task: 'Search all partition logs for anomaly signatures.'",
          action: null,
          observation: null,
          reflection: "Large exploratory task with hard limit of 3 steps.",
          tokens: 40,
          cost: 0.00012,
          stopping: "Running: Step 0 of 3",
        },
        {
          step: 1,
          phase: "Step 1 of 3",
          thought: "Searching partition /var/log/app.log.",
          action: 'scan_logs({"path":"/var/log/app.log"})',
          observation: '{"matches":4,"sample":"Connection reset by peer"}',
          reflection: "Found 4 matches in app.log. Next inspecting auth.log.",
          tokens: 120,
          cost: 0.00038,
          stopping: "Running: Step 1 of 3",
        },
        {
          step: 2,
          phase: "Step 2 of 3",
          thought: "Scanning /var/log/auth.log for related timestamps.",
          action: 'scan_logs({"path":"/var/log/auth.log"})',
          observation: '{"matches":12,"sample":"Failed password for invalid user"}',
          reflection: "Found 12 authentication anomalies. Inspecting kern.log.",
          tokens: 210,
          cost: 0.00067,
          stopping: "Running: Step 2 of 3",
        },
        {
          step: 3,
          phase: "Budget Limit Reached (Step 3/3)",
          thought: "Step budget exhausted (3/3 steps reached). Preparing graceful summary.",
          action: null,
          observation: null,
          reflection: "Hard budget guardrail active. Synthesizing partial results.",
          finalAnswer: "Execution stopped early: step budget (3) reached. Partial findings: 4 connection errors in app.log, 12 authentication failures in auth.log.",
          tokens: 290,
          cost: 0.00092,
          stopping: "Stopped: Budget Exceeded (3/3)",
        },
      ],
    },
  };

  var scenarioSelect = root.querySelector("#al-scenario-select");
  var prevBtn = root.querySelector("[data-action='prev']");
  var nextBtn = root.querySelector("[data-action='next']");
  var resetBtn = root.querySelector("[data-action='reset']");
  var playBtn = root.querySelector("[data-action='play']");

  var statusEl = root.querySelector("[data-al-status]");
  var stepEl = root.querySelector("[data-al-step]");
  var phaseEl = root.querySelector("[data-al-phase]");
  var tokensEl = root.querySelector("[data-al-tokens]");
  var costEl = root.querySelector("[data-al-cost]");
  var stoppingEl = root.querySelector("[data-al-stopping]");
  var traceEl = root.querySelector("[data-al-trace]");

  var currentScenarioKey = "normal";
  var currentStepIndex = 0;
  var timer = null;

  function getScenario() {
    return SCENARIOS[currentScenarioKey] || SCENARIOS.normal;
  }

  function render() {
    var scenario = getScenario();
    var stepData = scenario.steps[currentStepIndex];
    var totalSteps = scenario.steps.length - 1;

    if (stepEl) {
      stepEl.textContent = "Turn " + stepData.step + " of " + totalSteps;
    }
    if (phaseEl) {
      phaseEl.textContent = stepData.phase;
    }
    if (tokensEl) {
      tokensEl.textContent = stepData.tokens + " tokens";
    }
    if (costEl) {
      costEl.textContent = "$" + stepData.cost.toFixed(5);
    }
    if (stoppingEl) {
      stoppingEl.textContent = stepData.stopping;
    }

    if (prevBtn) {
      prevBtn.disabled = currentStepIndex <= 0;
    }
    if (nextBtn) {
      nextBtn.disabled = currentStepIndex >= scenario.steps.length - 1;
    }

    // Render trace card
    if (traceEl) {
      var html = '<div class="al-card">';
      html += '<p><strong>Phase:</strong> ' + escapeHtml(stepData.phase) + "</p>";
      if (stepData.thought) {
        html += '<p><strong>Thought (Reason & Plan):</strong> ' + escapeHtml(stepData.thought) + "</p>";
      }
      if (stepData.action) {
        html += '<p><strong>Action (Tool Invocation):</strong> <code>' + escapeHtml(stepData.action) + "</code></p>";
      }
      if (stepData.observation) {
        html += '<p><strong>Observation:</strong> <code>' + escapeHtml(stepData.observation) + "</code></p>";
      }
      if (stepData.reflection) {
        html += '<p><strong>Reflection:</strong> ' + escapeHtml(stepData.reflection) + "</p>";
      }
      if (stepData.finalAnswer) {
        html += '<p class="al-final-answer"><strong>Final Answer:</strong> ' + escapeHtml(stepData.finalAnswer) + "</p>";
      }
      html += "</div>";
      traceEl.innerHTML = html;
    }

    if (statusEl) {
      statusEl.textContent =
        scenario.name +
        ": Turn " +
        stepData.step +
        " (" +
        stepData.phase +
        "). " +
        stepData.stopping;
    }
  }

  function escapeHtml(str) {
    if (!str) return "";
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function nextStep() {
    var scenario = getScenario();
    if (currentStepIndex < scenario.steps.length - 1) {
      currentStepIndex += 1;
      render();
    } else {
      pause();
    }
  }

  function prevStep() {
    if (currentStepIndex > 0) {
      currentStepIndex -= 1;
      render();
    }
  }

  function reset() {
    pause();
    currentStepIndex = 0;
    render();
  }

  function togglePlay() {
    if (timer) {
      pause();
    } else {
      play();
    }
  }

  function play() {
    if (timer) return;
    var scenario = getScenario();
    if (currentStepIndex >= scenario.steps.length - 1) {
      currentStepIndex = 0;
    }
    if (playBtn) playBtn.textContent = "Pause";
    timer = setInterval(function () {
      if (currentStepIndex < scenario.steps.length - 1) {
        nextStep();
      } else {
        pause();
      }
    }, 1500);
  }

  function pause() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (playBtn) playBtn.textContent = "Autoplay";
  }

  if (scenarioSelect) {
    scenarioSelect.addEventListener("change", function () {
      currentScenarioKey = scenarioSelect.value;
      reset();
    });
  }

  if (prevBtn) prevBtn.addEventListener("click", prevStep);
  if (nextBtn) nextBtn.addEventListener("click", nextStep);
  if (resetBtn) resetBtn.addEventListener("click", reset);
  if (playBtn) playBtn.addEventListener("click", togglePlay);

  // Initialize
  render();
})();
