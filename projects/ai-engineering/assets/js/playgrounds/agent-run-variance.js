/* Chapter 30: Agent Run Variance & pass@k vs pass^k Playground
 *
 * Interactive exploration of stochastic agent reliability across multiple trials.
 * Demonstrates the divergence between pass@k (at least one success) and pass^k (consistent success).
 *
 * WCAG 2.2 AA compliant: keyboard accessible, ARIA live region, high contrast indicators.
 */

(function () {
  "use strict";

  var root = document.getElementById("agent-variance-playground");
  if (!root) return;

  var stepSuccessRate = 85; // % success per turn
  var trialCount = 5;       // k trials
  var maxTurns = 4;         // turns per task

  function computeMetrics() {
    var pStep = stepSuccessRate / 100.0;
    // Task success = all turns succeed
    var pRun = Math.pow(pStep, maxTurns);

    // pass@k: 1 - (1 - pRun)^k
    var passAtK = 1.0 - Math.pow(1.0 - pRun, trialCount);

    // pass^k: pRun^k
    var passPowerK = Math.pow(pRun, trialCount);

    return {
      pRun: Math.round(pRun * 100),
      passAtK: Math.round(passAtK * 100),
      passPowerK: Math.round(passPowerK * 100),
    };
  }

  function render() {
    var metrics = computeMetrics();

    // Generate deterministic pseudo-random visual trial matrix based on seed
    var trials = [];
    for (var i = 1; i <= trialCount; i++) {
      var passed = (i * 37 + stepSuccessRate) % 100 < metrics.pRun;
      var failedTurn = passed ? maxTurns : Math.max(1, (i * 17) % maxTurns);
      trials.push({
        trialNum: i,
        passed: passed,
        turnsCompleted: passed ? maxTurns : failedTurn,
        status: passed ? "Completed" : "Failed at Turn " + failedTurn,
      });
    }

    var trialRows = trials.map(function (t) {
      return (
        '<div style="display: flex; justify-content: space-between; align-items: center; padding: 0.4rem 0.6rem; margin-bottom: 0.25rem; background: var(--paper-3); border-radius: 4px; font-size: 0.85rem; border: 1px solid var(--line);">' +
        '  <span><strong>Trial #' + t.trialNum + '</strong> (' + t.turnsCompleted + '/' + maxTurns + ' turns)</span>' +
        '  <span style="font-weight: 700; color: ' + (t.passed ? "var(--fig-store-ink)" : "var(--fig-sig)") + ';">' +
        (t.passed ? "✓ SUCCESS" : "✗ " + t.status) +
        "  </span>" +
        "</div>"
      );
    }).join("");

    root.innerHTML =
      '<div class="playground-box" style="border: 1px solid var(--line); border-radius: 8px; padding: 1rem; background: var(--paper-2); color: var(--ink); max-width: 100%; box-sizing: border-box; overflow-x: hidden;">' +
      '  <h3 style="margin-top: 0; font-size: 1.05rem; color: var(--ink);">Agent Reliability Simulator: pass@k vs pass^k</h3>' +
      '  <p style="font-size: 0.85rem; color: var(--ink-soft); margin-bottom: 1rem;">' +
      "    Adjust turn fidelity and trial count to observe how single-step errors compound across multi-turn agent runs." +
      "  </p>" +

      '  <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 0.75rem; margin-bottom: 1rem;">' +
      '    <div style="padding: 0.6rem; background: var(--paper-3); border-radius: 6px; border: 1px solid var(--line);">' +
      '      <label for="step-fidelity-slider" style="display: block; font-size: 0.8rem; font-weight: 600; margin-bottom: 0.3rem; color: var(--ink);">Step Success Rate (p):</label>' +
      '      <input id="step-fidelity-slider" type="range" min="60" max="98" value="' + stepSuccessRate + '" style="width: 100%; cursor: pointer;" />' +
      '      <div style="font-family: var(--font-mono, monospace); font-size: 0.85rem; font-weight: 700; text-align: right; color: var(--ink);">' + stepSuccessRate + "%</div>" +
      "    </div>" +

      '    <div style="padding: 0.6rem; background: var(--paper-3); border-radius: 6px; border: 1px solid var(--line);">' +
      '      <label for="turns-slider" style="display: block; font-size: 0.8rem; font-weight: 600; margin-bottom: 0.3rem; color: var(--ink);">Turns per Task:</label>' +
      '      <input id="turns-slider" type="range" min="1" max="6" value="' + maxTurns + '" style="width: 100%; cursor: pointer;" />' +
      '      <div style="font-family: var(--font-mono, monospace); font-size: 0.85rem; font-weight: 700; text-align: right; color: var(--ink);">' + maxTurns + " turns</div>" +
      "    </div>" +

      '    <div style="padding: 0.6rem; background: var(--paper-3); border-radius: 6px; border: 1px solid var(--line);">' +
      '      <label for="trials-slider" style="display: block; font-size: 0.8rem; font-weight: 600; margin-bottom: 0.3rem; color: var(--ink);">Evaluated Trials (k):</label>' +
      '      <input id="trials-slider" type="range" min="2" max="10" value="' + trialCount + '" style="width: 100%; cursor: pointer;" />' +
      '      <div style="font-family: var(--font-mono, monospace); font-size: 0.85rem; font-weight: 700; text-align: right; color: var(--ink);">k = ' + trialCount + "</div>" +
      "    </div>" +
      "  </div>" +

      '  <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 0.75rem; margin-bottom: 1rem;">' +
      '    <div style="padding: 0.75rem; border-radius: 6px; border: 2px solid var(--fig-sig); background: var(--paper-3);">' +
      '      <div style="font-weight: 700; color: var(--fig-sig); font-size: 0.9rem;">pass@' + trialCount + " (At least one success)</div>" +
      '      <div style="font-size: 1.5rem; font-weight: 800; color: var(--fig-sig); margin: 0.25rem 0;">' + metrics.passAtK + "%</div>" +
      '      <p style="margin: 0; font-size: 0.75rem; color: var(--ink-soft);">Measures best-of-k capability. Deceptive for production workflows where users experience every single run.</p>' +
      "    </div>" +

      '    <div style="padding: 0.75rem; border-radius: 6px; border: 2px solid ' + (metrics.passPowerK >= 70 ? "var(--fig-store-ink)" : "var(--fig-sig)") + '; background: var(--paper-3);">' +
      '      <div style="font-weight: 700; color: ' + (metrics.passPowerK >= 70 ? "var(--fig-store-ink)" : "var(--fig-sig)") + '; font-size: 0.9rem;">pass^' + trialCount + " (Consistent reliability)</div>" +
      '      <div style="font-size: 1.5rem; font-weight: 800; color: ' + (metrics.passPowerK >= 70 ? "var(--fig-store-ink)" : "var(--fig-sig)") + '; margin: 0.25rem 0;">' + metrics.passPowerK + "%</div>" +
      '      <p style="margin: 0; font-size: 0.75rem; color: var(--ink-soft);">Measures deterministic consistency: probability that an autonomous agent succeeds across all k consecutive tasks without human intervention.</p>' +
      "    </div>" +
      "  </div>" +

      '  <div style="margin-top: 1rem;">' +
      '    <h4 style="margin: 0 0 0.5rem; font-size: 0.85rem; color: var(--ink-soft);">Simulated Execution Sample (k = ' + trialCount + "):</h4>" +
      '    <div style="max-height: 140px; overflow-y: auto;" role="region" aria-label="Simulated execution sample log" tabindex="0" aria-live="polite">' + trialRows + "</div>" +
      "  </div>" +
      "</div>";

    // Bind slider listeners
    var stepSlider = document.getElementById("step-fidelity-slider");
    if (stepSlider) {
      stepSlider.addEventListener("input", function (e) {
        stepSuccessRate = parseInt(e.target.value, 10);
        render();
      });
    }

    var turnsSlider = document.getElementById("turns-slider");
    if (turnsSlider) {
      turnsSlider.addEventListener("input", function (e) {
        maxTurns = parseInt(e.target.value, 10);
        render();
      });
    }

    var trialsSlider = document.getElementById("trials-slider");
    if (trialsSlider) {
      trialsSlider.addEventListener("input", function (e) {
        trialCount = parseInt(e.target.value, 10);
        render();
      });
    }
  }

  render();
})();
