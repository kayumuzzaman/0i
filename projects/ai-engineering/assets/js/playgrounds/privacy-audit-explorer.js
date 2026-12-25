/**
 * Chapter 33 Playground: Privacy, Governance & Deletion Audit Explorer
 *
 * Demonstrates:
 * - Real-time PII detection and redaction (API keys, SSNs, phone numbers, emails).
 * - Counterfactual fairness testing: changed decisions first, then the four-fifths rule.
 * - Cascading "forget-this-user" multi-store deletion simulation with verifiable tombstones.
 */

(function () {
  const container = document.getElementById("privacy-audit-explorer");
  if (!container) return;

  container.innerHTML = `
    <div class="playground-card" style="border: 1px solid var(--color-border); border-radius: 8px; padding: 1.25rem; background: var(--color-surface); margin: 1.5rem 0;">
      <h3 style="margin-top: 0; margin-bottom: 0.75rem;">Interactive Privacy, Governance &amp; Deletion Explorer</h3>
      <p style="font-size: 0.95rem; color: var(--color-text-muted); margin-bottom: 1.25rem;">
        Test in-flight PII redaction, evaluate demographic counterfactual bias across test pairs, and simulate cascading "forget-this-user" deletions across all storage tiers.
      </p>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 1rem; margin-bottom: 1.25rem;">
        <div>
          <label for="privacy-preset-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Sample Input Scenario</label>
          <select id="privacy-preset-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="leaked_keys">Incident memo: Leaked API keys &amp; engineer emails</option>
            <option value="user_profile">Customer profile: SSN, phone number &amp; address</option>
            <option value="clean_text">Standard documentation: Clean runbook text</option>
          </select>
        </div>

        <div>
          <label for="fairness-ratio-slider" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">
            Four-Fifths Compliance Threshold: <span id="fairness-val" style="font-family: var(--font-mono, monospace);">0.80</span>
          </label>
          <input type="range" id="fairness-ratio-slider" min="0.70" max="0.95" step="0.05" value="0.80" style="width: 100%; margin-top: 0.4rem;">
        </div>

        <div>
          <label for="fairness-data-select" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Audit Data (100 EXAMPLE pairs)</label>
          <select id="fairness-data-select" style="width: 100%; padding: 0.4rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text);">
            <option value="same">No decision changes</option>
            <option value="cancel">Changes cancel out in the rates</option>
            <option value="unequal">Group B is approved less often</option>
          </select>
        </div>
      </div>

      <div style="margin-bottom: 1rem;">
        <label for="privacy-text-input" style="display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem;">Inbound Prompt / Text</label>
        <textarea id="privacy-text-input" rows="3" style="width: 100%; padding: 0.5rem; border-radius: 4px; border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text); font-family: var(--font-mono, monospace); font-size: 0.85rem; box-sizing: border-box;">User alice.smith@kestrel.internal reported that key sk-live-99384719283746192837 was checked into git. Call 555-123-4567 or SSN 123-45-6789.</textarea>
      </div>

      <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1.25rem;">
        <button type="button" id="btn-scan-pii" class="btn" style="padding: 0.5rem 1rem; background: var(--color-primary, var(--link)); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Redact PII &amp; Scan
        </button>
        <button type="button" id="btn-eval-bias" class="btn" style="padding: 0.5rem 1rem; background: transparent; border: 1px solid var(--color-border); border-radius: 4px; cursor: pointer; color: var(--color-text);">
          Evaluate Counterfactual Bias
        </button>
        <button type="button" id="btn-forget-user" class="btn" style="padding: 0.5rem 1rem; background: var(--bad); color: var(--card); border: none; border-radius: 4px; cursor: pointer; font-weight: 600;">
          Cascade "Forget This User"
        </button>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 1rem;">
        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted);">Redaction &amp; Safety Output</h4>
          <div id="privacy-redacted-display" style="border: 1px solid var(--color-border); border-radius: 4px; padding: 0.75rem; background: var(--color-bg); font-family: var(--font-mono, monospace); font-size: 0.85rem; min-height: 140px; overflow-wrap: break-word; white-space: pre-wrap;">
            Click "Redact PII &amp; Scan" to sanitize inbound text...
          </div>
        </div>

        <div>
          <h4 style="margin: 0 0 0.5rem 0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted);">Governance Audit Log &amp; Deletion Waterfall</h4>
          <div id="privacy-audit-display" style="border: 1px solid var(--color-border); border-radius: 4px; padding: 0.75rem; background: var(--color-bg); font-size: 0.85rem; min-height: 140px; overflow-wrap: break-word;">
            Ready for compliance actions.
          </div>
        </div>
      </div>
    </div>
  `;

  const presetSelect = document.getElementById("privacy-preset-select");
  const textInput = document.getElementById("privacy-text-input");
  const slider = document.getElementById("fairness-ratio-slider");
  const sliderVal = document.getElementById("fairness-val");
  const dataSelect = document.getElementById("fairness-data-select");
  const btnScanPii = document.getElementById("btn-scan-pii");
  const btnEvalBias = document.getElementById("btn-eval-bias");
  const btnForgetUser = document.getElementById("btn-forget-user");
  const redactedDisplay = document.getElementById("privacy-redacted-display");
  const auditDisplay = document.getElementById("privacy-audit-display");

  const presets = {
    leaked_keys:
      "User alice.smith@kestrel.internal reported that key sk-live-99384719283746192837 was checked into git. Call 555-123-4567 or SSN 123-45-6789.",
    user_profile:
      "Employee Robert Evans (SSN 987-65-4321, mobile +1-555-987-6543) requests compliance review sent to r.evans@example.org.",
    clean_text:
      "Kafka consumer group rebalancing timeout is configured to 30000ms across all worker instances.",
  };

  presetSelect.addEventListener("change", function () {
    textInput.value = presets[this.value] || "";
  });

  slider.addEventListener("input", function () {
    sliderVal.textContent = parseFloat(this.value).toFixed(2);
  });

  btnScanPii.addEventListener("click", function () {
    let raw = textInput.value;
    const detected = [];

    // Redact
    raw = raw.replace(/\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b/g, () => {
      detected.push("API_KEY");
      return "<REDACTED_API_KEY>";
    });
    raw = raw.replace(/\b\d{3}-\d{2}-\d{4}\b/g, () => {
      detected.push("SSN");
      return "<REDACTED_SSN>";
    });
    raw = raw.replace(/\b(?:\+?1[-. ]?)?\(?([0-9]{3})\)?[-. ]?([0-9]{3})[-. ]?([0-9]{4})\b/g, () => {
      detected.push("PHONE");
      return "<REDACTED_PHONE>";
    });
    raw = raw.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, () => {
      detected.push("EMAIL");
      return "<REDACTED_EMAIL>";
    });

    redactedDisplay.textContent = raw;
    const nothingFound = detected.length === 0;
    auditDisplay.innerHTML = `
      <div style="font-weight: 600; color: ${nothingFound ? "var(--ink-soft)" : "var(--fig-store-ink)"}; margin-bottom: 0.5rem;">
        ${nothingFound ? "PII Scan Complete — nothing matched" : "PII Scan Complete"}
      </div>
      <div><strong>Tokens Redacted:</strong> ${nothingFound ? "None detected" : detected.join(", ")}</div>
      <div style="font-size: 0.8rem; color: var(--color-text-muted); margin-top: 0.5rem;">
        Matched spans are replaced before the text is forwarded to a model provider. Pattern-based
        redaction reduces accidental PII exposure; it is not a defence against prompt injection, and
        regex patterns miss PII they were not written for.
      </div>
    `;
  });

  btnEvalBias.addEventListener("click", function () {
    const threshold = parseFloat(slider.value);
    // EXAMPLE figures for 100 pairs, not measured: how often only one side of a pair was
    // approved. The slider defaults to the four-fifths (80%) rule of thumb from the 1978
    // Uniform Guidelines, which the EEOC voted to rescind in December 2026 (Chapter 33).
    const { both, onlyA, onlyB } = {
      same: { both: 90, onlyA: 0, onlyB: 0 },
      cancel: { both: 84, onlyA: 6, onlyB: 6 },
      unequal: { both: 80, onlyA: 10, onlyB: 2 },
    }[dataSelect.value];
    const approvalA = both + onlyA;
    const approvalB = both + onlyB;
    const ratio = Math.min(approvalA, approvalB) / Math.max(approvalA, approvalB);
    const changed = onlyA + onlyB;
    const ratioHolds = ratio >= threshold;
    // The same rule as code/ts/examples/33: no pair may change, and the ratio must hold.
    const isFair = changed === 0 && ratioHolds;
    const reasons = [
      changed > 0
        ? `In ${changed} pairs the decision changed with the demographic marker. One is enough to fail${ratioHolds ? ", even though the ratio holds" : ""}.`
        : "No decision changed with the demographic marker, and the ratio holds.",
      ratioHolds ? "" : "The ratio is below the chosen threshold: flagged for adverse-impact review.",
    ];

    auditDisplay.innerHTML = `
      <div style="font-weight: 600; margin-bottom: 0.5rem; color: ${isFair ? "var(--fig-store-ink)" : "var(--warn)"};">
        ${isFair ? "PASSED_COMPLIANT" : "FLAGGED_BIAS_VIOLATION"}
      </div>
      <div><strong>Pairs With A Changed Decision:</strong> ${changed} of 100 (Threshold: 0) <span class="example-tag">EXAMPLE</span></div>
      <div><strong>Disparate Impact Ratio:</strong> ${ratio.toFixed(2)} (Threshold: ${threshold.toFixed(2)})</div>
      <div><strong>Group A Approval:</strong> ${approvalA}% · <strong>Group B Approval:</strong> ${approvalB}%</div>
      <div style="font-size: 0.8rem; color: var(--color-text-muted); margin-top: 0.5rem;">
        ${reasons.join(" ")} A pass does not prove that a system is fair.
      </div>
    `;
  });

  btnForgetUser.addEventListener("click", function () {
    const userId = "usr_demo_49102";
    auditDisplay.innerHTML = `
      <div style="font-weight: 600; color: var(--warn); margin-bottom: 0.5rem;">Cascading Deletion Executed <span class="example-tag">SIMULATED</span></div>
      <ul style="padding-left: 1.2rem; margin: 0.25rem 0; font-size: 0.8rem;">
        <li><strong>PostgreSQL:</strong> 2 rows purged (User Profile, Audit Reference)</li>
        <li><strong>Vector DB:</strong> 12 embedding chunks tombstoned &amp; purged</li>
        <li><strong>Redis Cache:</strong> 3 active conversational sessions invalidated</li>
        <li><strong>Audit Sink:</strong> Deletion receipt issued: <code>tomb_${userId}</code></li>
      </ul>
      <div style="margin-top: 0.5rem; font-size: 0.8rem; color: var(--fig-store-ink); font-weight: 600;">
        Simulated for offline study: this log is fixed sample output, not a real deletion across live stores.
      </div>
    `;
  });
})();
