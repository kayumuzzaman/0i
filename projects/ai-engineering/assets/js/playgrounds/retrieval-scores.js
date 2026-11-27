/* Chapter 14 retrieval-scores playground.
 *
 * One held-out question and the ranked list the retrieval returned for it.
 * The reader ticks the documents a person wrote down as the ones that answer
 * the question, and recall@k, MRR and nDCG move as they tick.
 *
 * The arithmetic is the shared measurement layer's rule
 * (code/{ts,py}/shared/metrics/), copied here so the page needs no build
 * step:
 *
 *   recall@k = |relevant ∩ first k of ranked| / |relevant|
 *   RR       = 1 / (the 1-based position of the first relevant id), else 0
 *   DCG      = sum over the ranked ids of 1 / log2(i + 1), i 1-based
 *   nDCG     = DCG / IDCG, the DCG of the ideal ranking
 *
 * The ranking comes from assets/data/chapter14-corpus.js, the same file the
 * lab reads, so the page and the code cannot disagree about it.
 *
 * Everything runs in the browser: no key, no network, no clock. */
(function () {
  "use strict";
  var root = document.getElementById("retrieval-scores-playground");
  var data = window.CH14_CORPUS;
  if (!root || !data || !data.query || !data.ranked) return;

  var query = data.query;
  var ranked = data.ranked;

  var status = root.querySelector("[data-rs-status]");
  var metrics = root.querySelector("[data-rs-metrics]");
  var list = root.querySelector("[data-rs-list]");
  var kInput = root.querySelector("#rs-k");

  // --- the shared measurement layer's rules, copied here ---

  function countOccurrences(haystack, needle) {
    if (!needle) return 0;
    return haystack.split(needle).length - 1;
  }

  function recallAtK(rankedIds, relevantIds, k) {
    if (!relevantIds.length) return 0;
    var relevant = {};
    relevantIds.forEach(function (id) { relevant[id] = true; });
    var seen = {};
    var found = 0;
    rankedIds.slice(0, k).forEach(function (id) {
      if (seen[id]) return;
      seen[id] = true;
      if (relevant[id]) found += 1;
    });
    return found / relevantIds.length;
  }

  function reciprocalRank(rankedIds, relevantIds) {
    if (!relevantIds.length) return 0;
    var relevant = {};
    relevantIds.forEach(function (id) { relevant[id] = true; });
    for (var index = 0; index < rankedIds.length; index += 1) {
      if (relevant[rankedIds[index]]) return 1 / (index + 1);
    }
    return 0;
  }

  function ndcg(rankedIds, relevantIds) {
    if (!relevantIds.length) return 0;
    var relevant = {};
    relevantIds.forEach(function (id) { relevant[id] = true; });
    var dcg = 0;
    var seen = {};
    rankedIds.forEach(function (id, index) {
      if (seen[id]) return;
      seen[id] = true;
      if (!relevant[id]) return;
      dcg += 1 / Math.log2(index + 2);
    });
    if (dcg === 0) return 0;
    var idealCount = Math.min(relevantIds.length, rankedIds.length);
    var idcg = 0;
    for (var i = 0; i < idealCount; i += 1) idcg += 1 / Math.log2(i + 2);
    if (idcg === 0) return 0;
    return dcg / idcg;
  }

  function percent(value) {
    return (value * 100).toFixed(1) + "%";
  }

  function decimals(value) {
    return value.toFixed(4);
  }

  // --- the marked set, and the metrics it produces ---

  function markedIds() {
    var ids = [];
    var boxes = list.querySelectorAll('input[type="checkbox"]');
    for (var index = 0; index < boxes.length; index += 1) {
      if (boxes[index].checked) ids.push(boxes[index].value);
    }
    return ids;
  }

  function renderList() {
    list.textContent = "";
    ranked.forEach(function (entry) {
      var item = document.createElement("li");
      item.className = "rs-item";
      var label = document.createElement("label");
      label.className = "rs-label";
      var box = document.createElement("input");
      box.type = "checkbox";
      box.value = entry.id;
      box.id = "rs-relevant-" + entry.id;
      var text = document.createElement("span");
      text.className = "rs-text";
      text.innerHTML =
        "<strong>" + entry.id + "</strong> " + entry.title +
        " <span class=\"rs-score\">score " + entry.score.toFixed(6) + "</span>";
      label.appendChild(box);
      label.appendChild(text);
      item.appendChild(label);
      list.appendChild(item);
    });
    return list;
  }

  function renderMetrics(relevantIds) {
    var rankedIds = ranked.map(function (entry) { return entry.id; });
    var k = Number(kInput.value) || ranked.length;
    var recall = recallAtK(rankedIds, relevantIds, k);
    var rr = reciprocalRank(rankedIds, relevantIds);
    var gain = ndcg(rankedIds, relevantIds);
    metrics.textContent = "";
    var rows = [
      ["recall@k", percent(recall)],
      ["MRR", decimals(rr)],
      ["nDCG", decimals(gain)]
    ];
    rows.forEach(function (pair, index) {
      var cell = document.createElement("span");
      cell.className = "rs-metric";
      var name = document.createElement("span");
      name.className = "rs-metric-name";
      name.textContent = pair[0];
      var value = document.createElement("span");
      value.className = "rs-metric-value";
      value.textContent = pair[1];
      // The space keeps the card's text readable to a screen reader and to
      // anyone reading the DOM's text content: without it the name and the
      // value run together as "recall@k0.0%".
      cell.appendChild(name);
      cell.appendChild(document.createTextNode(" "));
      cell.appendChild(value);
      metrics.appendChild(cell);
      // A space between the cards, so the group's text content reads as
      // "recall@k 0.0% MRR 0.0000 nDCG 0.0000" rather than running the cards
      // together. The cards are laid out with flex, so the space only shows
      // up in the text a screen reader reads out.
      if (index < rows.length - 1) {
        metrics.appendChild(document.createTextNode(" "));
      }
    });
    return { recall: recall, reciprocalRank: rr, ndcg: gain, k: k };
  }

  function update() {
    var relevantIds = markedIds();
    var result = renderMetrics(relevantIds);
    var count = relevantIds.length;
    if (count === 0) {
      status.textContent =
        "No document marked relevant yet, so every metric is zero. Tick the " +
        "document that answers the question and watch all three move.";
    } else {
      var positions = relevantIds.map(function (id) {
        var index = ranked.map(function (entry) { return entry.id; }).indexOf(id);
        return index === -1 ? "not in the ranking" : "at position " + (index + 1);
      });
      status.textContent =
        count + (count === 1 ? " document" : " documents") + " marked relevant (" +
        relevantIds.join(", ") + "), " + positions.join("; ") +
        "). recall@" + result.k + " " + percent(result.recall) +
        ", MRR " + decimals(result.reciprocalRank) +
        ", nDCG " + decimals(result.ndcg) + ".";
    }
    return result;
  }

  renderList();
  list.addEventListener("change", update);
  kInput.addEventListener("input", update);
  var reset = root.querySelector("[data-rs-reset]");
  if (reset) {
    reset.addEventListener("click", function () {
      var boxes = list.querySelectorAll('input[type="checkbox"]');
      for (var index = 0; index < boxes.length; index += 1) boxes[index].checked = false;
      update();
    });
  }

  window.Chapter14RetrievalScores = {
    recallAtK: recallAtK,
    reciprocalRank: reciprocalRank,
    ndcg: ndcg,
    countOccurrences: countOccurrences
  };
  update();
})();
