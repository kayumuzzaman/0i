/* Chapter 8 playground: reasoning effort against accuracy, cost and delay.
 * Reads the EXAMPLE data files (authored, not measured) and runs offline. */
(function () {
  "use strict";
  var root = document.getElementById("effort-playground");
  var accuracy = window.CHAPTER_08_EFFORT_ACCURACY;
  var cost = window.CHAPTER_08_EFFORT_COST;
  var latency = window.CHAPTER_08_EFFORT_LATENCY;
  if (!root || !accuracy || !cost || !latency) return;

  var LEVELS = ["none", "low", "medium", "high"];
  var LABELS = { none: "Thinking off", low: "Low effort", medium: "Medium effort", high: "High effort" };
  var MODELS = { "example-large": "Example model L", "example-small": "Example model S" };
  var DEFAULTS = { model: "example-large", effort: "medium", volume: "10000" };
  var MAX_VOLUME = 10000000;

  var model = root.querySelector("#effort-model");
  var effort = root.querySelector("#effort-level");
  var volume = root.querySelector("#effort-volume");
  var body = root.querySelector("tbody");
  var status = root.querySelector("[data-effort-status]");
  var whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
  var money = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /* The message lives in the status paragraph, so the field points at it with
     aria-describedby and carries aria-invalid while the value is out of range.
     Both are removed as soon as the value becomes valid again. */
  var statusId = status ? status.id : "";
  function setVolumeState(valid) {
    if (valid) {
      volume.removeAttribute("aria-invalid");
      volume.removeAttribute("aria-describedby");
      return;
    }
    volume.setAttribute("aria-invalid", "true");
    if (statusId) volume.setAttribute("aria-describedby", statusId);
  }

  LEVELS.forEach(function (level) {
    var row = document.createElement("tr");
    var heading = document.createElement("th");
    heading.scope = "row";
    heading.textContent = LABELS[level];
    row.appendChild(heading);
    for (var i = 0; i < 4; i++) row.appendChild(document.createElement("td"));
    var bar = document.createElement("span");
    bar.className = "probability-bar";
    bar.setAttribute("aria-hidden", "true");
    row.lastChild.appendChild(bar);
    body.appendChild(row);
  });

  function percent(value) { return (value * 100).toFixed(1) + "%"; }
  function per1000(value) { return "$" + money.format(value * 1000); }
  function seconds(ms) { return (ms / 1000).toFixed(2) + " s"; }
  function ratio(a, b) { return (a / b).toFixed(1) + "×"; }

  function read(table, name, level) {
    var value = table[name] && table[name][level];
    return typeof value === "number" && isFinite(value) ? value : null;
  }

  function isVolumeValid() {
    var n = Number(volume.value);
    return volume.value.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= MAX_VOLUME;
  }

  function update() {
    var name = model.value;
    var chosen = effort.value;
    var maxCost = 0;
    LEVELS.forEach(function (level) {
      var c = read(cost, name, level);
      if (c !== null && c > maxCost) maxCost = c;
    });
    LEVELS.forEach(function (level, index) {
      var row = body.children[index];
      var a = read(accuracy, name, level);
      var c = read(cost, name, level);
      var l = read(latency, name, level);
      row.children[1].textContent = a === null ? "—" : percent(a);
      row.children[2].textContent = c === null ? "—" : per1000(c);
      row.children[3].textContent = l === null ? "—" : seconds(l);
      row.children[4].firstChild.style.width = c === null || maxCost === 0 ? "0%" : (100 * c / maxCost).toFixed(1) + "%";
      var selected = level === chosen;
      if (selected) row.setAttribute("aria-current", "true"); else row.removeAttribute("aria-current");
      row.style.fontWeight = selected ? "700" : "";
      row.style.background = selected ? "var(--paper-3)" : "";
    });

    var a = read(accuracy, name, chosen);
    var c = read(cost, name, chosen);
    var l = read(latency, name, chosen);
    var a0 = read(accuracy, name, "none");
    var c0 = read(cost, name, "none");
    var l0 = read(latency, name, "none");
    if (a === null || c === null || l === null) {
      status.textContent = "No EXAMPLE data for this model and effort.";
      setVolumeState(isVolumeValid());
      return;
    }
    var text = LABELS[chosen] + ", " + MODELS[name] + ": " + percent(a) + " accuracy, " +
      per1000(c) + " per 1,000 requests, " + seconds(l) + " mean delay. ";
    if (chosen === "none" || a0 === null || c0 === null || l0 === null || c0 === 0 || l0 === 0) {
      text += "This is the baseline. ";
    } else {
      var points = (a - a0) * 100;
      text += "Compared with thinking off: " + (points >= 0 ? "+" : "−") + Math.abs(points).toFixed(1) +
        " points, " + ratio(c, c0) + " the cost, " + ratio(l, l0) + " the delay. ";
    }
    var n = Number(volume.value);
    if (!isVolumeValid()) {
      text += "Requests a day must be a whole number from 0 to 10,000,000.";
      setVolumeState(false);
    } else {
      text += "At " + whole.format(n) + " requests a day: $" + money.format(c * n) + " a day.";
      setVolumeState(true);
    }
    status.textContent = text;
  }

  function reset() {
    model.value = DEFAULTS.model;
    effort.value = DEFAULTS.effort;
    volume.value = DEFAULTS.volume;
    update();
  }

  [model, effort].forEach(function (control) { control.addEventListener("change", update); });
  volume.addEventListener("input", update);
  root.querySelector("[data-effort-reset]").addEventListener("click", reset);
  update();
})();
