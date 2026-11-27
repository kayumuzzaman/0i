/**
 * Chapter 27 Playground: Dataset Distillation & Loss Explorer
 *
 * Interactive visualizer for teacher-student knowledge distillation:
 * - Dynamic temperature (T) softening of logits into probability distributions.
 * - Loss decomposition: Task Cross-Entropy, KL Divergence, and combined Loss.
 * - Live bars comparing hard predictions vs soft dark knowledge.
 *
 * Conforms to WCAG 2.2 AA accessibility guidelines.
 */
(function () {
  "use strict";

  const root = document.getElementById("dataset-distillation-loss");
  if (!root) return;

  const inputTemp = root.querySelector("#slider-temperature");
  const valTemp = root.querySelector("#val-temperature");
  const inputAlpha = root.querySelector("#slider-alpha");
  const valAlpha = root.querySelector("#val-alpha");
  const selectSample = root.querySelector("#select-distill-sample");
  const lossSummary = root.querySelector("#distill-loss-summary");
  const chartContainer = root.querySelector("#distill-prob-chart");

  if (!inputTemp || !inputAlpha || !lossSummary || !chartContainer) return;

  const SAMPLES = {
    medical: {
      name: "Medical Diagnostic Triage (4 Classes)",
      labels: ["Normal", "Mild", "Moderate", "Severe"],
      targetIndex: 2, // Moderate
      studentLogits: [0.5, 1.8, 2.4, 0.2],
      teacherLogits: [0.1, 2.0, 3.8, 1.2],
    },
    intent: {
      name: "Customer Intent Classification (4 Classes)",
      labels: ["Billing", "Tech Support", "Cancel Sub", "Sales"],
      targetIndex: 0, // Billing
      studentLogits: [2.5, 1.0, 0.4, 0.1],
      teacherLogits: [3.6, 1.2, 0.1, 0.05],
    },
    code: {
      name: "Code Vulnerability Severity (4 Classes)",
      labels: ["Info", "Low", "Medium", "High"],
      targetIndex: 3, // High
      studentLogits: [0.1, 0.5, 1.9, 2.2],
      teacherLogits: [0.0, 0.2, 2.1, 3.9],
    },
  };

  let currentSampleKey = "medical";

  function softmax(logits, temp) {
    const scaled = logits.map((l) => l / temp);
    const maxVal = Math.max(...scaled);
    const exps = scaled.map((l) => Math.exp(l - maxVal));
    const sum = exps.reduce((a, b) => a + b, 0);
    return exps.map((e) => e / sum);
  }

  function computeLosses(studentLogits, teacherLogits, targetIndex, temp, alpha) {
    const pStudentStd = softmax(studentLogits, 1.0);
    const ceLoss = -Math.log(Math.max(pStudentStd[targetIndex], 1e-12));

    const pStudentSoft = softmax(studentLogits, temp);
    const pTeacherSoft = softmax(teacherLogits, temp);

    let kl = 0;
    for (let i = 0; i < pTeacherSoft.length; i++) {
      const pt = Math.max(pTeacherSoft[i], 1e-12);
      const ps = Math.max(pStudentSoft[i], 1e-12);
      kl += pt * (Math.log(pt) - Math.log(ps));
    }
    const kdLoss = kl * (temp * temp);
    const totalLoss = (1 - alpha) * ceLoss + alpha * kdLoss;

    return {
      ceLoss,
      kdLoss,
      totalLoss,
      pStudentStd,
      pStudentSoft,
      pTeacherSoft,
    };
  }

  function render() {
    const temp = parseFloat(inputTemp.value);
    const alpha = parseFloat(inputAlpha.value);
    if (valTemp) valTemp.textContent = temp.toFixed(1);
    if (valAlpha) valAlpha.textContent = alpha.toFixed(2);

    const sample = SAMPLES[currentSampleKey];
    const metrics = computeLosses(
      sample.studentLogits,
      sample.teacherLogits,
      sample.targetIndex,
      temp,
      alpha,
    );

    lossSummary.innerHTML = `
      <div class="metrics-grid">
        <div class="metric-card">
          <span class="metric-label">Total Distillation Loss</span>
          <span class="metric-value font-mono" id="loss-total">${metrics.totalLoss.toFixed(4)}</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Task Cross-Entropy (L_CE)</span>
          <span class="metric-value font-mono" id="loss-ce">${metrics.ceLoss.toFixed(4)}</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Soft KL Divergence (L_KD)</span>
          <span class="metric-value font-mono" id="loss-kd">${metrics.kdLoss.toFixed(4)}</span>
        </div>
        <div class="metric-card">
          <span class="metric-label">Teacher KL weight &alpha; (hard-label CE weight 1&minus;&alpha;)</span>
          <span class="metric-value font-mono">&alpha; = ${alpha.toFixed(2)} on T&sup2;-scaled KD, (1&minus;&alpha;) = ${(1 - alpha).toFixed(2)} on CE</span>
        </div>
      </div>
    `;

    let chartHtml = `
      <div class="distribution-comparison" role="region" aria-label="Softened Probability Distributions">
        <div class="chart-header">
          <span>Class Label</span>
          <span>Teacher P_T (T=${temp.toFixed(1)})</span>
          <span>Student P_S (T=${temp.toFixed(1)})</span>
        </div>
    `;

    for (let i = 0; i < sample.labels.length; i++) {
      const label = sample.labels[i];
      const isTarget = i === sample.targetIndex;
      const ptPct = (metrics.pTeacherSoft[i] * 100).toFixed(1);
      const psPct = (metrics.pStudentSoft[i] * 100).toFixed(1);

      chartHtml += `
        <div class="chart-row ${isTarget ? "is-target" : ""}">
          <span class="label-name">${label} ${isTarget ? "★ (Target)" : ""}</span>
          <div class="bar-container">
            <div class="bar-fill bar-teacher" style="width: ${ptPct}%;" title="Teacher: ${ptPct}%"></div>
            <span class="bar-text">${ptPct}%</span>
          </div>
          <div class="bar-container">
            <div class="bar-fill bar-student" style="width: ${psPct}%;" title="Student: ${psPct}%"></div>
            <span class="bar-text">${psPct}%</span>
          </div>
        </div>
      `;
    }

    chartHtml += "</div>";
    chartContainer.innerHTML = chartHtml;
  }

  inputTemp.addEventListener("input", render);
  inputAlpha.addEventListener("input", render);

  if (selectSample) {
    selectSample.addEventListener("change", function (e) {
      currentSampleKey = e.target.value;
      render();
    });
  }

  // Initial render
  render();
})();
