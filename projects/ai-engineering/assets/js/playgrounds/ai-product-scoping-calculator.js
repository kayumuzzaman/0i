/**
 * Chapter 36 Playground: AI Product Scoping & Confidence-Gated Human Handover Calculator
 *
 * Demonstrates:
 * - Real-time ROI and unit economics projections (human cost vs token + infra cost, payback period).
 * - Interactive design-doc criteria validator.
 * - Live human handover simulation: a request for a person, or confidence below the gate.
 */

(function () {
  const container = document.getElementById("ai-product-scoping-calculator");
  if (!container) return;

  // The same phrases as code/ts/examples/36/product_scoping.ts: change both together.
  // A request for a person is a phrase. A bare "agent" also matches "user agent".
  // "need an operator" is left out: it may be a Kubernetes one.
  const PERSON = String.raw`(?:(?:a|an|the|your) )?(?:(?:real|live|actual|human) )?(?:human|person|agent|representative|operator|someone|somebody)\b`;
  const HUMAN_REQUEST = [
    String.raw`\b(?:talk|speak|chat)(?:ing)? (?:to|with) ${PERSON}`,
    String.raw`\b(?:transfer|connect|escalate|put) me (?:to|with|through to) ${PERSON}`,
    String.raw`\bget me (?:a|an) (?:(?:real|live|actual) )?(?:human|person|agent|representative|operator)\b`,
    String.raw`\b(?:want|need) (?:a |an )?(?:(?:real|live|actual) )?(?:human|person|representative)\b`,
    String.raw`\b(?:real|live|actual) (?:person|human)\b|\b(?:human|live) agent\b`,
    String.raw`^\W*(?:human|agent|representative|operator)(?:,? please)?\W*$`,
  ].map((pattern) => new RegExp(pattern, "i"));

  const dollars = (amount) =>
    `${amount < 0 ? "-" : ""}$${Math.abs(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  container.innerHTML = `
    <div class="playground-card" style="border: 1px solid var(--color-border); border-radius: 8px; padding: 1rem; background: var(--color-surface); margin: 1.5rem 0; box-sizing: border-box; max-width: 100%;">
      <h3 style="margin-top: 0; margin-bottom: 0.75rem;">Interactive AI Product Scoping &amp; Handover Calculator</h3>
      <p style="font-size: 0.95rem; color: var(--color-text-muted); margin-bottom: 1.25rem;">
        Model unit economics, calculate annualized ROI and payback periods, and test the confidence-gated human handover router.
      </p>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap: 0.75rem; margin-bottom: 1.25rem;">
        <div>
          <label for="scoping-queries-input" style="display: block; font-weight: 600; font-size: 0.85rem; margin-bottom: 0.25rem;">
            Monthly Queries: <span id="queries-val" style="font-family: var(--font-mono, monospace);">10,000</span>
          </label>
          <input type="range" id="scoping-queries-input" min="100" max="50000" step="100" value="10000" style="width: 100%;">
        </div>

        <div>
          <label for="scoping-handling-mins" style="display: block; font-weight: 600; font-size: 0.85rem; margin-bottom: 0.25rem;">
            Handling Time: <span id="handling-val" style="font-family: var(--font-mono, monospace);">12 min</span>
          </label>
          <input type="range" id="scoping-handling-mins" min="2" max="60" step="1" value="12" style="width: 100%;">
        </div>

        <div>
          <label for="scoping-hourly-rate" style="display: block; font-weight: 600; font-size: 0.85rem; margin-bottom: 0.25rem;">
            Hourly Rate: <span id="rate-val" style="font-family: var(--font-mono, monospace);">$45/hr</span>
          </label>
          <input type="range" id="scoping-hourly-rate" min="20" max="150" step="5" value="45" style="width: 100%;">
        </div>

        <div>
          <label for="scoping-confidence-slider" style="display: block; font-weight: 600; font-size: 0.85rem; margin-bottom: 0.25rem;">
            Gate Threshold: <span id="conf-val" style="font-family: var(--font-mono, monospace);">0.75</span>
          </label>
          <input type="range" id="scoping-confidence-slider" min="0.50" max="0.95" step="0.05" value="0.75" style="width: 100%;">
        </div>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 1rem; margin-bottom: 1.25rem;">
        <div style="border: 1px solid var(--color-border); border-radius: 6px; padding: 0.75rem; background: var(--color-bg); box-sizing: border-box; overflow-x: auto;">
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.85rem; text-transform: uppercase; color: var(--color-text-muted);">Projected Economics &amp; ROI</h4>
          <div id="economics-display" style="font-family: var(--font-mono, monospace); font-size: 0.85rem; line-height: 1.6;">
            Calculating economics...
          </div>
        </div>

        <div style="border: 1px solid var(--color-border); border-radius: 6px; padding: 0.75rem; background: var(--color-bg); box-sizing: border-box;">
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.85rem; text-transform: uppercase; color: var(--color-text-muted);">Handover Dispatch Simulator</h4>
          <div style="margin-bottom: 0.5rem;">
            <label for="handover-test-message" style="display: block; font-size: 0.8rem; font-weight: 600; margin-bottom: 0.2rem;">Test User Query</label>
            <input type="text" id="handover-test-message" aria-label="Test User Query" value="Can you connect me with a human operator?" style="width: 100%; padding: 0.4rem; border: 1px solid var(--color-border); border-radius: 4px; background: var(--color-surface); color: var(--color-text); font-size: 0.85rem; box-sizing: border-box;">
          </div>
          <div style="display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; margin-bottom: 0.5rem;">
            <label for="simulated-conf-input" style="font-size: 0.8rem; font-weight: 600;">Confidence:</label>
            <input type="number" id="simulated-conf-input" aria-label="Simulated Model Confidence" min="0" max="1" step="0.05" value="0.60" style="width: 65px; padding: 0.2rem 0.4rem; border: 1px solid var(--color-border); border-radius: 4px; background: var(--color-surface); color: var(--color-text); font-family: var(--font-mono, monospace); font-size: 0.85rem; box-sizing: border-box;">
            <button type="button" id="btn-test-handoff" class="btn" style="padding: 0.35rem 0.75rem; background: var(--color-primary, var(--link)); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-size: 0.85rem; font-weight: 600;">
              Evaluate
            </button>
          </div>
          <div id="handover-result-display" style="font-family: var(--font-mono, monospace); font-size: 0.85rem; padding: 0.5rem; border-radius: 4px; background: var(--color-surface); min-height: 50px; box-sizing: border-box;">
            Click "Evaluate" to test routing...
          </div>
        </div>
      </div>
    </div>
  `;

  const queriesInput = document.getElementById("scoping-queries-input");
  const handlingInput = document.getElementById("scoping-handling-mins");
  const rateInput = document.getElementById("scoping-hourly-rate");
  const confSlider = document.getElementById("scoping-confidence-slider");

  const queriesVal = document.getElementById("queries-val");
  const handlingVal = document.getElementById("handling-val");
  const rateVal = document.getElementById("rate-val");
  const confVal = document.getElementById("conf-val");

  const ecoDisplay = document.getElementById("economics-display");
  const msgInput = document.getElementById("handover-test-message");
  const simConfInput = document.getElementById("simulated-conf-input");
  const btnTestHandoff = document.getElementById("btn-test-handoff");
  const handoffDisplay = document.getElementById("handover-result-display");

  function updateEconomics() {
    const queries = parseInt(queriesInput.value, 10);
    const handlingMins = parseFloat(handlingInput.value);
    const hourlyRate = parseFloat(rateInput.value);
    const confThreshold = parseFloat(confSlider.value);

    queriesVal.textContent = queries.toLocaleString();
    handlingVal.textContent = `${handlingMins}m`;
    rateVal.textContent = `$${hourlyRate}/h`;
    confVal.textContent = confThreshold.toFixed(2);

    const humanHours = (queries * handlingMins) / 60;
    const monthlyHumanCost = humanHours * hourlyRate;

    const avgInTokens = 1200;
    const avgOutTokens = 350;
    const inPricePerM = 2.5;
    const outPricePerM = 10.0;
    const tokenCost = (queries * avgInTokens * inPricePerM) / 1000000 + (queries * avgOutTokens * outPricePerM) / 1000000;
    const monthlyAiCost = tokenCost + 250; // $250 infra/DB

    // Negative when the feature costs more than the work it replaces.
    const monthlySavings = monthlyHumanCost - monthlyAiCost;
    const annualSavings = monthlySavings * 12;
    const implCost = 15000;
    const roiPercentage = implCost > 0 ? (annualSavings / implCost) * 100 : 0;
    const paybackMonths = monthlySavings > 0 ? implCost / monthlySavings : Infinity;
    const payback = Number.isFinite(paybackMonths) ? `${paybackMonths.toFixed(1)} months` : "never";
    const savingsColour = monthlySavings > 0 ? "var(--fig-store-ink)" : "var(--warn)";

    ecoDisplay.innerHTML = `
      <div><strong>Human Baseline:</strong> ${dollars(monthlyHumanCost)}/mo</div>
      <div><strong>AI Cost:</strong> ${dollars(monthlyAiCost)}/mo (Tokens: ${dollars(tokenCost)})</div>
      <div style="color: ${savingsColour}; font-weight: 600;"><strong>Net Monthly Savings:</strong> ${dollars(monthlySavings)}/mo</div>
      <div><strong>ROI:</strong> ${Math.round(roiPercentage) || 0}%</div>
      <div><strong>Payback:</strong> ${payback}</div>
    `;
  }

  function evaluateHandoff() {
    const message = msgInput.value.trim();
    const simConf = parseFloat(simConfInput.value) || 0;
    const threshold = parseFloat(confSlider.value);

    const isExplicit = HUMAN_REQUEST.some((pattern) => pattern.test(message));

    if (isExplicit) {
      handoffDisplay.innerHTML = `
        <span style="color: var(--fig-sig); font-weight: 700;">HANDOVER TRIGGERED</span><br>
        <strong>Reason:</strong> EXPLICIT_USER_REQUEST<br>
        <strong>Route:</strong> Human Dispatch Queue<br>
        <strong>Action:</strong> Operator paged with turn context.
      `;
      return;
    }

    if (simConf < threshold) {
      handoffDisplay.innerHTML = `
        <span style="color: var(--warn); font-weight: 700;">HANDOVER TRIGGERED</span><br>
        <strong>Reason:</strong> LOW_CONFIDENCE (${simConf.toFixed(2)} &lt; ${threshold.toFixed(2)})<br>
        <strong>Route:</strong> Tier-2 Specialist Escalation<br>
        <strong>Action:</strong> Draft held back; routed to human.
      `;
      return;
    }

    handoffDisplay.innerHTML = `
      <span style="color: var(--fig-store-ink); font-weight: 700;">AI RESOLUTION APPROVED</span><br>
      <strong>Confidence:</strong> ${simConf.toFixed(2)} &gt;= ${threshold.toFixed(2)}<br>
      <strong>Route:</strong> Direct Model Stream to User<br>
      <strong>Action:</strong> Automated response delivered safely.
    `;
  }

  queriesInput.addEventListener("input", updateEconomics);
  handlingInput.addEventListener("input", updateEconomics);
  rateInput.addEventListener("input", updateEconomics);
  confSlider.addEventListener("input", () => {
    updateEconomics();
    evaluateHandoff();
  });

  btnTestHandoff.addEventListener("click", evaluateHandoff);

  updateEconomics();
  evaluateHandoff();
})();
