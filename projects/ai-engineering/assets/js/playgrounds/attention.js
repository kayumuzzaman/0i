// Chapter 4 attention viewer: scaled dot-product attention weights over EXAMPLE 2-D vectors,
// computed live, with an optional causal mask. Mirrors code/ts/examples/04/attention.ts.
(function () {
  "use strict";
  var root = document.getElementById("attention-viewer");
  var data = window.CHAPTER04_PLAYGROUNDS && window.CHAPTER04_PLAYGROUNDS.attention;
  if (!root || !data) return;
  var query = root.querySelector("#attention-query");
  var causal = root.querySelector("#attention-causal");
  var head = root.querySelector("thead tr");
  var body = root.querySelector("tbody");
  var status = root.querySelector("[data-attention-status]");
  var n = data.tokens.length;

  function label(token) { return token.replace(/ /g, "·"); }

  data.tokens.forEach(function (token, i) {
    var th = document.createElement("th");
    th.scope = "col";
    th.textContent = label(token);
    head.appendChild(th);
    var option = document.createElement("option");
    option.value = String(i);
    option.textContent = (i + 1) + ". " + label(token);
    query.appendChild(option);
    var row = document.createElement("tr");
    var rowHead = document.createElement("th");
    rowHead.scope = "row";
    rowHead.textContent = label(token);
    row.appendChild(rowHead);
    for (var j = 0; j < n; j++) {
      var cell = document.createElement("td");
      var text = document.createElement("span");
      var bar = document.createElement("span");
      bar.className = "probability-bar";
      bar.setAttribute("aria-hidden", "true");
      cell.appendChild(text);
      cell.appendChild(bar);
      row.appendChild(cell);
    }
    body.appendChild(row);
  });
  query.value = String(n - 1);

  function weightsFor(i, masked) {
    var q = data.queries[i];
    var scale = Math.sqrt(q.length);
    var limit = masked ? i + 1 : n;
    var scores = [];
    for (var j = 0; j < limit; j++) {
      scores.push((q[0] * data.keys[j][0] + q[1] * data.keys[j][1]) / scale);
    }
    var top = Math.max.apply(null, scores);
    var exps = scores.map(function (s) { return Math.exp(s - top); });
    var total = exps.reduce(function (a, b) { return a + b; }, 0);
    var weights = [];
    for (var k = 0; k < n; k++) weights.push(k < limit ? exps[k] / total : null);
    return weights;
  }

  function update() {
    var masked = causal.checked;
    var selected = Number(query.value);
    Array.prototype.forEach.call(body.children, function (row, i) {
      var weights = weightsFor(i, masked);
      row.classList.toggle("is-selected", i === selected);
      weights.forEach(function (w, j) {
        var cell = row.children[j + 1];
        cell.firstChild.textContent = w === null ? "—" : (w * 100).toFixed(1) + "%";
        cell.lastChild.style.width = w === null ? "0%" : (w * 100) + "%";
      });
    });
    var mine = weightsFor(selected, masked);
    var best = 0;
    mine.forEach(function (w, j) { if (w !== null && w > mine[best]) best = j; });
    status.textContent = "“" + data.tokens[selected].trim() + "” (position " + (selected + 1) + ") attends most to “" +
      data.tokens[best].trim() + "” (" + (mine[best] * 100).toFixed(1) + "%)" +
      (masked ? ". Later positions are masked." : ". With no mask it can see the future, which a decoder must not.");
  }

  query.addEventListener("change", update);
  causal.addEventListener("change", update);
  update();
})();
