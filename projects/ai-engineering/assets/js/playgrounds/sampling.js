(function () {
  "use strict";
  var root = document.getElementById("sampling-explorer");
  var data = window.CHAPTER05_SAMPLING;
  if (!root || !data) return;
  var temperature = root.querySelector("#sampling-temperature");
  var k = root.querySelector("#sampling-k");
  var p = root.querySelector("#sampling-p");
  var rows = root.querySelector("tbody");
  var status = root.querySelector("[data-sampling-status]");
  var result = root.querySelector("[data-sampling-draw]");
  var probabilities = [];

  data.tokens.forEach(function (token) {
    var row = document.createElement("tr");
    var heading = document.createElement("th");
    heading.scope = "row";
    heading.textContent = token;
    row.appendChild(heading);
    for (var i = 0; i < 3; i++) row.appendChild(document.createElement("td"));
    var bar = document.createElement("span");
    bar.className = "probability-bar";
    bar.setAttribute("aria-hidden", "true");
    row.lastChild.appendChild(bar);
    rows.appendChild(row);
  });

  function update() {
    if (!k.checkValidity()) {
      status.textContent = "Top-k must be an integer from 0 to 5.";
      result.textContent = "Enter valid controls before drawing a token.";
      probabilities = [];
      Array.prototype.forEach.call(rows.children, function (row) {
        row.children[1].textContent = "—";
        row.children[2].textContent = "—";
        row.children[3].firstChild.style.width = "0%";
      });
      return;
    }
    var t = Number(temperature.value);
    var count = Number(k.value);
    var threshold = Number(p.value);
    root.querySelector("[data-temperature-value]").textContent = t.toFixed(2);
    root.querySelector("[data-p-value]").textContent = threshold.toFixed(2);
    var top = Math.max.apply(null, data.scores);
    var weights = data.scores.map(function (score, i) {
      return t === 0 ? Number(i === data.scores.indexOf(top)) : Math.exp((score - top) / t);
    });
    var total = weights.reduce(function (a, b) { return a + b; }, 0);
    var before = weights.map(function (weight) { return weight / total; });
    var ranked = before.map(function (probability, index) {
      return { probability: probability, index: index };
    }).sort(function (a, b) { return b.probability - a.probability || a.index - b.index; });
    var candidates = count === 0 ? ranked : ranked.slice(0, count);
    var mass = candidates.reduce(function (sum, item) { return sum + item.probability; }, 0);
    var kept = [];
    var cumulative = 0;
    for (var i = 0; i < candidates.length; i++) {
      kept.push(candidates[i]);
      cumulative += candidates[i].probability / mass;
      if (cumulative >= threshold) break;
    }
    var keptMass = kept.reduce(function (sum, item) { return sum + item.probability; }, 0);
    probabilities = before.map(function () { return 0; });
    kept.forEach(function (item) { probabilities[item.index] = item.probability / keptMass; });
    Array.prototype.forEach.call(rows.children, function (row, index) {
      row.children[1].textContent = (before[index] * 100).toFixed(2) + "%";
      row.children[2].textContent = (probabilities[index] * 100).toFixed(2) + "%";
      row.children[3].firstChild.style.width = (probabilities[index] * 100) + "%";
    });
    status.textContent = probabilities.filter(function (value) { return value > 0; }).length +
      " of 5 tokens have nonzero probability after filtering. Rounded percentages may not sum to 100.";
    result.textContent = "Draw a token from the final distribution.";
  }

  [temperature, k, p].forEach(function (input) { input.addEventListener("input", update); });
  root.querySelector("[data-draw-token]").addEventListener("click", function () {
    if (!probabilities.length) return;
    var u = Math.random();
    var cumulative = 0;
    var chosen = 0;
    for (var i = 0; i < probabilities.length; i++) {
      if (probabilities[i] > 0) chosen = i;
      cumulative += probabilities[i];
      if (u < cumulative) break;
    }
    result.textContent = "u = " + u.toFixed(4) + "; selected “" + data.tokens[chosen] + "”.";
  });
  root.querySelector("[data-reset-sampling]").addEventListener("click", function () {
    temperature.value = "1";
    k.value = "0";
    p.value = "0.9";
    update();
  });
  update();
})();
