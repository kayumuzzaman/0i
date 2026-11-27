/* Chapter 16: Tool Call Round-Trip Playground
 *
 * Interactive step-through of a tool call's complete lifecycle:
 * Prompt -> Model generates Tool Call -> Safe Harness executes -> Result returned -> Model synthesizes.
 *
 * WCAG 2.2 AA compliant: keyboard accessible, ARIA live region, high contrast indicators.
 */

(function () {
  "use strict";

  var root = document.getElementById("tool-call-playground");
  if (!root) return;

  var SCENARIOS = {
    lookup: {
      name: "Single Tool Round-Trip",
      description: "Lookup a customer issue by identifier and return its triage status.",
      steps: [
        {
          step: 0,
          stage: "User Prompt",
          description: "The user submits a question requiring external data lookup.",
          payload: "User: What is the current status of issue KES-ISSUE-001?",
          wireFormat: "role: 'user', content: 'What is the current status of issue KES-ISSUE-001?'",
          status: "Awaiting model response",
        },
        {
          step: 1,
          stage: "Model Generates Tool Call",
          description: "Model analyzes prompt, matches registered tool schema, and emits a structured tool call.",
          payload: 'ToolCall { name: "lookup_issue", arguments: { "issue_id": "KES-ISSUE-001" } }',
          wireFormat: 'role: "assistant", tool_calls: [{ id: "call_01", type: "function", function: { name: "lookup_issue", arguments: "{\\"issue_id\\":\\"KES-ISSUE-001\\"}" } }]',
          status: "Tool call emitted; awaiting execution",
        },
        {
          step: 2,
          stage: "Execution Harness Runs Tool",
          description: "ToolRegistry parses JSON arguments, validates schema parameters, and executes the handler.",
          payload: 'Execution Result: { id: "KES-ISSUE-001", title: "Status filter hides open workspaces", status: "in_progress", priority: "P2" }',
          wireFormat: "EXAMPLE timing — 4ms; the result is returned to the model as a tool-result item",
          status: "Application runs the tool and returns the observation to the model",
        },
        {
          step: 3,
          stage: "Tool Result Returned to Model",
          description: "ToolResult message is appended to the message history with matching callId.",
          payload: 'ToolResult { callId: "call_01", name: "lookup_issue", result: { ... } }',
          wireFormat: 'role: "tool", tool_call_id: "call_01", name: "lookup_issue", content: "{\\"status\\":\\"in_progress\\",\\"priority\\":\\"P2\\"}"',
          status: "History updated; requesting final answer",
        },
        {
          step: 4,
          stage: "Model Produces Final Answer",
          description: "Model reads the tool observation and synthesizes a direct, helpful response.",
          payload: "Assistant: Issue KES-ISSUE-001 ('Status filter hides open workspaces') is currently in progress with priority P2.",
          wireFormat: "role: 'assistant', content: 'Issue KES-ISSUE-001 is in progress...'",
          status: "Round-trip completed successfully",
        },
      ],
    },
    parallel: {
      name: "Parallel Tool Execution",
      description: "Model emits two simultaneous tool calls executed concurrently.",
      steps: [
        {
          step: 0,
          stage: "User Prompt",
          description: "User asks for combined status of two systems.",
          payload: "User: Compare incident INC-101 and issue KES-002.",
          wireFormat: "role: 'user', content: 'Compare incident INC-101 and issue KES-002.'",
          status: "Awaiting model response",
        },
        {
          step: 1,
          stage: "Model Generates Parallel Calls",
          description: "Model emits two tool calls in a single turn.",
          payload: "1. lookup_incident({ id: 'INC-101' })\n2. lookup_issue({ id: 'KES-002' })",
          wireFormat: "tool_calls: [{ id: 'c1', name: 'lookup_incident' }, { id: 'c2', name: 'lookup_issue' }]",
          status: "Two calls emitted",
        },
        {
          step: 2,
          stage: "Harness Executes Concurrently",
          description: "Promise.all executes both tools in parallel with error isolation.",
          payload: "Result 1: Resolved in 45m (SEV-2)\nResult 2: Resolved (P2)",
          wireFormat: "EXAMPLE timings — 12ms concurrent (12ms and 8ms in parallel)",
          status: "Both calls executed concurrently",
        },
        {
          step: 3,
          stage: "Both Results Returned",
          description: "Both tool messages returned in matching order.",
          payload: "Tool Result 1 (c1) + Tool Result 2 (c2)",
          wireFormat: "Two tool messages added to context",
          status: "Context updated",
        },
        {
          step: 4,
          stage: "Final Synthesis",
          description: "Model compares both outputs in one answer.",
          payload: "Assistant: Both incident INC-101 and issue KES-002 have been resolved.",
          wireFormat: "role: 'assistant', content: 'Both incident INC-101...'",
          status: "Parallel execution completed",
        },
      ],
    },
  };

  var currentScenarioKey = "lookup";
  var currentStepIndex = 0;

  function render() {
    var scenario = SCENARIOS[currentScenarioKey];
    var step = scenario.steps[currentStepIndex];

    root.innerHTML =
      '<div class="playground-panel" role="region" aria-label="Tool call round-trip simulator">' +
      '  <div class="playground-header">' +
      '    <div class="scenario-selector">' +
      '      <label for="tc-scenario-select"><strong>Scenario:</strong></label> ' +
      '      <select id="tc-scenario-select" class="pattern-tab" aria-controls="tc-step-content">' +
      '        <option value="lookup"' + (currentScenarioKey === "lookup" ? " selected" : "") + '>Single Tool Round-Trip</option>' +
      '        <option value="parallel"' + (currentScenarioKey === "parallel" ? " selected" : "") + '>Parallel Tool Execution</option>' +
      "      </select>" +
      "    </div>" +
      '    <p class="scenario-desc">' + scenario.description + "</p>" +
      "  </div>" +
      '  <section class="wire-shapes" aria-label="Verified provider wire shapes">' +
      "    <h4>Provider wire shapes <span class=\"example-tag\">EXAMPLE values</span></h4>" +
      "    <p>Field names and nesting below follow the providers' documented shapes; the identifiers and values are invented for this walk-through.</p>" +
      "    <details><summary>Anthropic tool_use</summary><pre><code>" +
      escapeHtml(
        'tool: { name, description, input_schema }\n' +
        'assistant: { stop_reason: "tool_use", content: [{ type: "tool_use", id: "toolu_01", name: "lookup_issue", input: { issue_id: "KES-ISSUE-001" } }] }\n' +
        'return: { type: "tool_result", tool_use_id: "toolu_01", content: "..." }',
      ) +
      "</code></pre></details>" +
      "    <details><summary>OpenAI Responses function_call</summary><pre><code>" +
      escapeHtml(
        'tool: { type: "function", name, description, parameters, strict }\n' +
        'response item: { type: "function_call", call_id: "call_01", name: "lookup_issue", arguments: "{\"issue_id\":\"KES-ISSUE-001\"}" }\n' +
        'return item: { type: "function_call_output", call_id: "call_01", output: "..." }\n' +
        'reasoning items returned alongside the call must be sent back unchanged',
      ) +
      "</code></pre></details>" +
      "  </section>" +
      '  <div class="step-progress" role="progressbar" aria-label="Tool execution progress" aria-valuenow="' + (currentStepIndex + 1) + '" aria-valuemin="1" aria-valuemax="' + scenario.steps.length + '">' +
      "    <span>Step " + (currentStepIndex + 1) + " of " + scenario.steps.length + ": <strong>" + step.stage + "</strong></span>" +
      "  </div>" +
      '  <div id="tc-step-content" class="step-details" aria-live="polite">' +
      '    <p class="step-desc">' + step.description + "</p>" +
      '    <div class="code-box">' +
      '      <div class="code-header"><span>Payload</span></div>' +
      "      <pre><code>" + escapeHtml(step.payload) + "</code></pre>" +
      "    </div>" +
      '    <div class="wire-box">' +
      '      <div class="wire-header"><span>Wire Protocol Representation</span></div>' +
      "      <pre><code>" + escapeHtml(step.wireFormat) + "</code></pre>" +
      "    </div>" +
      '    <div class="step-status"><strong>Status:</strong> ' + step.status + "</div>" +
      "  </div>" +
      '  <div class="playground-controls">' +
      '    <button id="tc-prev" class="btn" ' + (currentStepIndex === 0 ? "disabled" : "") + ">Previous Step</button>" +
      '    <button id="tc-next" class="btn btn-primary" ' + (currentStepIndex === scenario.steps.length - 1 ? "disabled" : "") + ">Next Step</button>" +
      '    <button id="tc-reset" class="btn">Reset</button>' +
      "  </div>" +
      "</div>";

    document.getElementById("tc-scenario-select").addEventListener("change", function (e) {
      currentScenarioKey = e.target.value;
      currentStepIndex = 0;
      render();
    });

    document.getElementById("tc-prev").addEventListener("click", function () {
      if (currentStepIndex > 0) {
        currentStepIndex -= 1;
        render();
      }
    });

    document.getElementById("tc-next").addEventListener("click", function () {
      if (currentStepIndex < scenario.steps.length - 1) {
        currentStepIndex += 1;
        render();
      }
    });

    document.getElementById("tc-reset").addEventListener("click", function () {
      currentStepIndex = 0;
      render();
    });
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  render();
})();
