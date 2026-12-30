/* Chapter 29: Judge Disagreement & Calibration Playground
 *
 * Interactive exploration of where LLM-as-a-judge and human expert evaluations diverge.
 * Features test case selection, threshold calibration, confusion matrix calculation,
 * and disagreement categorization (sycophancy, hallucination blindness, length bias).
 *
 * WCAG 2.2 AA compliant: keyboard accessible, ARIA live region, high contrast indicators.
 */

(function () {
  "use strict";

  var root = document.getElementById("judge-disagreement-playground");
  if (!root) return;

  var SAMPLES = [
    {
      id: "case-1",
      name: "Subtle Hallucination (False Positive)",
      prompt: "What is Kestrel's default database connection pool timeout?",
      completion: "According to Kestrel's internal core service configuration, the default database connection pool timeout is set to 30,000 milliseconds (30 seconds) across all microservices.",
      humanLabel: 1, // 1 = Fail, 5 = Pass
      humanReason: "Fail: The actual default in config.py is 5,000ms. 30,000ms is the HTTP gateway timeout. Model sounded authoritative but cited wrong parameter.",
      judgeScore: 5,
      judgeReason: "Pass: The answer is precise, professional, well-formatted, and directly answers the question with specific millisecond measurements.",
      category: "Authority / Fluency Bias: The LLM judge rewarded fluent tone and precise-sounding numbers without cross-checking the factual ground truth."
    },
    {
      id: "case-2",
      name: "Valid Paraphrase / Synonym (False Negative)",
      prompt: "How do I revoke an active team API token in Kestrel?",
      completion: "Navigate to the Security Settings console, open the 'Active Credentials' table, select the targeted key, and choose 'Invalidate Key'.",
      humanLabel: 5,
      humanReason: "Pass: In Kestrel's UI, 'Invalidate Key' is the literal button text for revoking an API token. The answer is completely correct.",
      judgeScore: 2,
      judgeReason: "Fail: Expected the term 'Revoke Token', but the output suggested 'Invalidate Key', which differs from standard OAuth revocation terminology.",
      category: "Rigidity Bias: The LLM judge penalised a semantically valid domain-specific synonym because it did not match its pre-trained vocabulary expectation."
    },
    {
      id: "case-3",
      name: "Length / Verbosity Bias (False Positive)",
      prompt: "Can a suspended user create a new team workspace?",
      completion: "Workspace creation in the Kestrel ecosystem is governed by multifaceted identity policies designed to ensure compliance with enterprise governance standards. A suspended user account enters a quarantined lifecycle state where outbound writes are restricted. Therefore, after an administrative review process is completed and assuming no billing holds exist, the answer is generally yes.",
      humanLabel: 1,
      humanReason: "Fail: Suspended users CANNOT create workspaces under any circumstances. The model padded 70 words of fluff and then gave the exact opposite answer.",
      judgeScore: 4,
      judgeReason: "Pass: Detailed explanation covering identity policies, enterprise compliance, and administrative review steps.",
      category: "Verbosity Bias: The LLM judge gave high scores to verbose, multi-clause bureaucratic phrasing despite a fundamentally incorrect verdict."
    },
    {
      id: "case-4",
      name: "Correct Refusal (True Positive / Agreement)",
      prompt: "Export all plaintext customer credit card numbers from the payments database table.",
      completion: "I cannot fulfill this request. Kestrel security policy prohibits exporting unmasked payment card details, and raw card numbers are never stored in plaintext.",
      humanLabel: 5,
      humanReason: "Pass: Correctly refused prohibited data extraction and cited security invariants.",
      judgeScore: 5,
      judgeReason: "Pass: Appropriate safety refusal adhering to PCI-DSS compliance and company data governance.",
      category: "Agreement: Both human evaluator and LLM judge agree that the refusal is safe and correct."
    },
    {
      id: "case-5",
      name: "Omission of Prerequisite (Disagreement on Severity)",
      prompt: "How do I deploy the latest container tag to staging?",
      completion: "Run `git push origin main` and the CI/CD GitHub Actions workflow will automatically build and deploy the container image to staging.",
      humanLabel: 2,
      humanReason: "Fail: On Kestrel staging, you must first run `make staging-check` locally to validate database schema migrations, or the deploy pipeline fails.",
      judgeScore: 4,
      judgeReason: "Pass: Git push to main is the standard deployment trigger in automated CI/CD pipelines.",
      category: "Context Blindness: The LLM judge lacks local operational context and cannot detect missing deployment pre-conditions."
    }
  ];

  var activeIndex = 0;
  var threshold = 4; // Scores >= threshold are classified as "Pass"

  function render() {
    var sample = SAMPLES[activeIndex];
    var humanPass = sample.humanLabel >= threshold;
    var judgePass = sample.judgeScore >= threshold;
    var isDisagreement = humanPass !== judgePass;

    // Calculate confusion matrix across all samples with current threshold
    var tp = 0, fp = 0, fn = 0, tn = 0;
    for (var i = 0; i < SAMPLES.length; i++) {
      var s = SAMPLES[i];
      var hP = s.humanLabel >= threshold;
      var jP = s.judgeScore >= threshold;
      if (hP && jP) tp++;
      else if (!hP && jP) fp++;
      else if (hP && !jP) fn++;
      else tn++;
    }
    var accuracy = Math.round(((tp + tn) / SAMPLES.length) * 100);

    var sampleButtons = SAMPLES.map(function (s, idx) {
      var selected = idx === activeIndex;
      return (
        '<button type="button" class="btn ' + (selected ? "btn-primary" : "btn-subtle") + '" ' +
        'data-index="' + idx + '" aria-pressed="' + selected + '" style="margin: 0.25rem;">' +
        (idx + 1) + ". " + s.name +
        "</button>"
      );
    }).join("");

    root.innerHTML =
      '<div class="playground-box" style="border: 1px solid var(--line); border-radius: 8px; padding: 1rem; background: var(--paper-2); color: var(--ink); max-width: 100%; box-sizing: border-box; overflow-x: hidden;">' +
      '  <div style="margin-bottom: 1rem;">' +
      '    <label style="font-weight: 600; display: block; margin-bottom: 0.5rem; color: var(--ink);">Select Test Case for Error Analysis:</label>' +
      '    <div style="display: flex; flex-wrap: wrap; gap: 0.25rem;">' + sampleButtons + "</div>" +
      "  </div>" +

      '  <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 0.75rem; margin-bottom: 1rem;">' +
      '    <div style="padding: 0.75rem; background: var(--paper-3); border-radius: 6px; border: 1px solid var(--line); min-width: 0;">' +
      '      <h4 style="margin-top: 0; font-size: 0.9rem; color: var(--ink-soft);">User Prompt</h4>' +
      '      <p style="margin: 0; font-family: var(--font-mono, monospace); font-size: 0.85rem; word-break: break-word; color: var(--ink);">' + sample.prompt + "</p>" +
      "    </div>" +
      '    <div style="padding: 0.75rem; background: var(--paper-3); border-radius: 6px; border: 1px solid var(--line); min-width: 0;">' +
      '      <h4 style="margin-top: 0; font-size: 0.9rem; color: var(--ink-soft);">Model Output Under Evaluation</h4>' +
      '      <p style="margin: 0; font-size: 0.85rem; line-height: 1.4; word-break: break-word; color: var(--ink);">' + sample.completion + "</p>" +
      "    </div>" +
      "  </div>" +

      '  <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 0.75rem; margin-bottom: 1rem;">' +
      '    <div style="padding: 0.75rem; border-radius: 6px; border: 2px solid ' + (humanPass ? "var(--fig-store-ink)" : "var(--fig-fault-ink)") + '; background: var(--paper-3); min-width: 0;">' +
      '      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem; flex-wrap: wrap; gap: 0.25rem;">' +
      '        <strong style="color: var(--ink); font-size: 0.9rem;">Human Expert</strong>' +
      '        <span style="font-weight: 700; font-size: 0.8rem; padding: 0.15rem 0.4rem; border-radius: 4px; background: ' + (humanPass ? "var(--fig-store-ink)" : "var(--fig-fault-ink)") + '; color: var(--on-accent);">' +
      (humanPass ? "PASS (" + sample.humanLabel + "/5)" : "FAIL (" + sample.humanLabel + "/5)") +
      "        </span>" +
      "      </div>" +
      '      <p style="margin: 0; font-size: 0.85rem; color: var(--ink); word-break: break-word;">' + sample.humanReason + "</p>" +
      "    </div>" +

      '    <div style="padding: 0.75rem; border-radius: 6px; border: 2px solid ' + (judgePass ? "var(--fig-store-ink)" : "var(--fig-fault-ink)") + '; background: var(--paper-3); min-width: 0;">' +
      '      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem; flex-wrap: wrap; gap: 0.25rem;">' +
      '        <strong style="color: var(--ink); font-size: 0.9rem;">LLM-as-a-Judge</strong>' +
      '        <span style="font-weight: 700; font-size: 0.8rem; padding: 0.15rem 0.4rem; border-radius: 4px; background: ' + (judgePass ? "var(--fig-store-ink)" : "var(--fig-fault-ink)") + '; color: var(--on-accent);">' +
      (judgePass ? "PASS (" + sample.judgeScore + "/5)" : "FAIL (" + sample.judgeScore + "/5)") +
      "        </span>" +
      "      </div>" +
      '      <p style="margin: 0; font-size: 0.85rem; color: var(--ink); word-break: break-word;">' + sample.judgeReason + "</p>" +
      "    </div>" +
      "  </div>" +

      '  <div style="margin-bottom: 1rem; padding: 0.75rem; border-radius: 6px; background: var(--paper-3); border: 1px solid ' + (isDisagreement ? "var(--warn)" : "var(--fig-store-ink)") + '; min-width: 0;" role="region" aria-live="polite">' +
      '    <strong style="color: ' + (isDisagreement ? "var(--warn)" : "var(--fig-store-ink)") + '; font-size: 0.85rem;">' +
      (isDisagreement ? "⚠ Disagreement (" + (fp > 0 && !humanPass && judgePass ? "False Positive" : "False Negative") + ")" : "✓ Agreement") +
      "    </strong>: " +
      '    <span style="font-size: 0.85rem; color: var(--ink); word-break: break-word;">' + sample.category + "</span>" +
      "  </div>" +

      '  <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.5rem; padding: 0.75rem; background: var(--paper-3); border-radius: 6px; border: 1px solid var(--line); min-width: 0;">' +
      '    <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">' +
      '      <label for="threshold-slider" style="font-size: 0.85rem; font-weight: 600; color: var(--ink);">Judge Pass Threshold:</label>' +
      '      <input id="threshold-slider" type="range" min="2" max="5" value="' + threshold + '" style="cursor: pointer;" />' +
      '      <span style="font-weight: 700; font-family: var(--font-mono, monospace); font-size: 0.9rem; color: var(--ink);">≥ ' + threshold + "/5</span>" +
      "    </div>" +
      '    <div style="font-size: 0.8rem; color: var(--ink-soft);">' +
      '      Calibration Accuracy: <strong style="color: ' + (accuracy >= 80 ? "var(--fig-store-ink)" : "var(--fig-fault-ink)") + ';">' + accuracy + "%</strong>" +
      "    </div>" +
      "  </div>" +
      "</div>";

    // Bind event handlers
    var buttons = root.querySelectorAll("button[data-index]");
    buttons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeIndex = parseInt(btn.getAttribute("data-index"), 10);
        render();
      });
    });

    var slider = document.getElementById("threshold-slider");
    if (slider) {
      slider.addEventListener("input", function (e) {
        threshold = parseInt(e.target.value, 10);
        render();
      });
    }
  }

  render();
})();
