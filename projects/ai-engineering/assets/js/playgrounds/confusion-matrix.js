/* Chapter 10 confusion matrix playground.
 *
 * The matrix the recorded tickets produce, and a decision threshold the reader
 * can move: at what score does a ticket count as a bug?
 *
 * The scores come from assets/data/chapter10-tickets.js, the same file the lab
 * replays, so the page and the code cannot disagree. The arithmetic is the
 * shared measurement layer's rule (code/{ts,py}/shared/metrics/), copied here
 * so the page needs no build step: a ticket counts as positive when its score
 * is greater than or equal to the threshold, and a ratio with a zero
 * denominator is 0, never NaN.
 *
 * Everything runs in the browser: no key, no network, no clock. */
(function () {
  "use strict";
  var root = document.getElementById("confusion-matrix");
  var data = window.CH10_TICKETS;
  if (!root || !data) return;

  var POSITIVE = data.positiveClass;
  var CLASSES = data.classes;

  var status = root.querySelector("[data-cm-status]");
  var matrixBody = root.querySelector("[data-cm-matrix]");
  var thresholdLabel = root.querySelector("[data-cm-threshold-value]");
  var slider = root.querySelector("#cm-threshold");
  var metrics = root.querySelector("[data-cm-metrics]");
  var sweepBody = root.querySelector("[data-cm-sweep]");

  // --- the shared measurement layer's rules, copied here ---

  function countsFor(pairs, positiveClass) {
    var tp = 0, fp = 0, fn = 0, tn = 0;
    pairs.forEach(function (pair) {
      var positive = pair.actual === positiveClass;
      var predicted = pair.predicted === positiveClass;
      if (positive && predicted) tp += 1;
      else if (!positive && predicted) fp += 1;
      else if (positive) fn += 1;
      else tn += 1;
    });
    return { tp: tp, fp: fp, fn: fn, tn: tn };
  }

  function ratio(numerator, denominator) {
    return denominator === 0 ? 0 : numerator / denominator;
  }

  function f1Of(counts) {
    return ratio(2 * counts.tp, 2 * counts.tp + counts.fp + counts.fn);
  }

  function percent(value) {
    return (value * 100).toFixed(1) + "%";
  }

  // --- the matrix, from the recorded labels ---

  var pairs = data.tickets.map(function (ticket) {
    return { actual: ticket.label, predicted: ticket.reply.label };
  });

  function renderMatrix() {
    var counts = CLASSES.map(function () { return CLASSES.map(function () { return 0; }); });
    pairs.forEach(function (pair) {
      var row = CLASSES.indexOf(pair.actual);
      var column = CLASSES.indexOf(pair.predicted);
      if (row === -1 || column === -1) return;
      counts[row][column] += 1;
    });
    matrixBody.textContent = "";
    var head = document.createElement("tr");
    var corner = document.createElement("th");
    corner.scope = "col";
    corner.textContent = "actual \\ predicted";
    head.appendChild(corner);
    CLASSES.forEach(function (name) {
      var th = document.createElement("th");
      th.scope = "col";
      th.textContent = name;
      head.appendChild(th);
    });
    matrixBody.appendChild(head);
    counts.forEach(function (row, index) {
      var tr = document.createElement("tr");
      var th = document.createElement("th");
      th.scope = "row";
      th.textContent = CLASSES[index];
      tr.appendChild(th);
      row.forEach(function (cell, column) {
        var td = document.createElement("td");
        td.textContent = String(cell);
        if (cell > 0 && index === column) {
          // The diagonal: the correct answers.
          td.className = "cm-diagonal";
        }
        tr.appendChild(td);
      });
      matrixBody.appendChild(tr);
    });
    return counts;
  }

  // --- the threshold sweep ---

  var scored = data.tickets.map(function (ticket) {
    return { score: ticket.bugScore, actual: ticket.label };
  });

  function atThreshold(threshold) {
    var tp = 0, fp = 0, fn = 0, tn = 0;
    scored.forEach(function (item) {
      var positive = item.actual === POSITIVE;
      var predicted = item.score >= threshold;
      if (positive && predicted) tp += 1;
      else if (!positive && predicted) fp += 1;
      else if (positive) fn += 1;
      else tn += 1;
    });
    var counts = { tp: tp, fp: fp, fn: fn, tn: tn };
    return {
      counts: counts,
      accuracy: ratio(tp + tn, scored.length),
      precision: ratio(tp, tp + fp),
      recall: ratio(tp, tp + fn),
      f1: f1Of(counts),
      predictedPositive: tp + fp
    };
  }

  function renderMetrics(threshold) {
    var result = atThreshold(threshold);
    metrics.textContent = "";
    [
      ["True positives", result.counts.tp],
      ["False positives", result.counts.fp],
      ["False negatives", result.counts.fn],
      ["True negatives", result.counts.tn],
      ["Called a bug", result.predictedPositive],
      ["Really a bug", result.counts.tp + result.counts.fn]
    ].forEach(function (pair) {
      var tr = document.createElement("tr");
      var th = document.createElement("th");
      th.scope = "row";
      th.textContent = pair[0];
      var td = document.createElement("td");
      td.textContent = String(pair[1]);
      tr.append(th, td);
      metrics.appendChild(tr);
    });
    [
      ["Accuracy", result.accuracy],
      ["Precision (bug)", result.precision],
      ["Recall (bug)", result.recall],
      ["F1 (bug)", result.f1]
    ].forEach(function (pair) {
      var tr = document.createElement("tr");
      var th = document.createElement("th");
      th.scope = "row";
      th.textContent = pair[0];
      var td = document.createElement("td");
      td.textContent = percent(pair[1]);
      tr.append(th, td);
      metrics.appendChild(tr);
    });
    return result;
  }

  function renderSweep() {
    sweepBody.textContent = "";
    var rows = [];
    // One row per hundredth, so every position the slider can reach has a row.
    for (var step = 0; step <= 100; step += 1) {
      var threshold = step / 100;
      var result = atThreshold(threshold);
      rows.push({ threshold: threshold, result: result });
    }
    rows.forEach(function (row) {
      var tr = document.createElement("tr");
      var th = document.createElement("th");
      th.scope = "row";
      th.textContent = row.threshold.toFixed(2);
      tr.appendChild(th);
      [row.result.precision, row.result.recall, row.result.f1].forEach(function (value) {
        var td = document.createElement("td");
        td.textContent = percent(value);
        tr.appendChild(td);
      });
      sweepBody.appendChild(tr);
    });
    return rows;
  }

  var sweep = renderSweep();

  function update() {
    // The slider's own range is 0 to 1 in steps of 0.01, so the value a screen reader
    // announces is the threshold the page shows. The value text says the same thing for the
    // engines that read it, and the readout sits outside the label, so the accessible name is
    // always "Bug threshold" however the slider moves.
    var threshold = Number(slider.value);
    thresholdLabel.textContent = threshold.toFixed(2);
    slider.setAttribute("aria-valuetext", threshold.toFixed(2));
    var result = renderMetrics(threshold);
    // Mark the sweep row the slider is on.
    var rows = sweepBody.querySelectorAll("tr");
    rows.forEach(function (tr) {
      tr.classList.remove("cm-current");
    });
    var index = Math.round(threshold * 100);
    if (rows[index]) rows[index].classList.add("cm-current");
    status.textContent =
      "At a threshold of " + threshold.toFixed(2) + ", " + result.predictedPositive +
      " of " + scored.length + " tickets are called a bug. Precision " +
      percent(result.precision) + ", Recall " + percent(result.recall) +
      ", F1 " + percent(result.f1) + ".";
  }

  renderMatrix();
  slider.addEventListener("input", update);
  var reset = root.querySelector("[data-cm-reset]");
  if (reset) {
    reset.addEventListener("click", function () {
      slider.value = slider.defaultValue;
      update();
    });
  }

  window.Chapter10ConfusionMatrix = {
    atThreshold: atThreshold,
    countsFor: countsFor,
    f1Of: f1Of
  };
  update();
})();
