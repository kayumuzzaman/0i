/* Chapter 15 reranker playground.
 *
 * Picks one of the 100 labelled Kestrel questions and shows the plain vector
 * search's ranking next to the lexical IDF stand-in (EXAMPLE) ranking, for
 * the same ten candidates. Both rankings come from
 * assets/data/chapter15-rerank.js, the same recorded numbers the lab and the
 * chapter's worked example use, so the page and the code cannot disagree.
 *
 * Everything runs in the browser: no key, no network, no clock, and no model
 * runs here -- the scores are recorded lookups, exactly as the chapter says. */
(function () {
  "use strict";
  var root = document.getElementById("reranker-playground");
  var data = window.CH15_RERANK;
  if (!root || !data) return;

  var select = root.querySelector("#reranker-question");
  var topKInput = root.querySelector("#reranker-topk");
  var topKLabel = root.querySelector("[data-rr-topk-value]");
  var beforeBody = root.querySelector("[data-rr-before]");
  var afterBody = root.querySelector("[data-rr-after]");
  var status = root.querySelector("[data-rr-status]");

  var titleById = {};
  data.documents.forEach(function (doc) {
    titleById[doc.id] = doc.title;
  });

  var questionById = {};
  data.questions.forEach(function (question) {
    questionById[question.id] = question;
  });

  function populateSelect() {
    select.textContent = "";
    data.questions.forEach(function (question) {
      var option = document.createElement("option");
      option.value = question.id;
      option.textContent = question.text + " (" + question.split + ")";
      select.appendChild(option);
    });
  }

  function renderRow(entry, relevant, rankChange) {
    var tr = document.createElement("tr");
    var rankTd = document.createElement("td");
    rankTd.textContent = String(rankChange.rank);
    var titleTd = document.createElement("td");
    titleTd.textContent = titleById[entry.id] || entry.id;
    var scoreTd = document.createElement("td");
    scoreTd.textContent = entry.score.toFixed(4);
    var moveTd = document.createElement("td");
    moveTd.textContent = rankChange.text;
    tr.append(rankTd, titleTd, scoreTd, moveTd);
    if (relevant) tr.className = "rr-relevant";
    return tr;
  }

  function update() {
    var question = questionById[select.value];
    if (!question) return;
    var topK = Number(topKInput.value);
    topKLabel.textContent = String(topK);

    var relevant = {};
    question.relevantDocIds.forEach(function (id) {
      relevant[id] = true;
    });

    beforeBody.textContent = "";
    question.before.slice(0, topK).forEach(function (entry, index) {
      beforeBody.appendChild(
        renderRow(entry, !!relevant[entry.id], { rank: index + 1, text: "" }),
      );
    });

    afterBody.textContent = "";
    var movedCount = 0;
    question.after.slice(0, topK).forEach(function (entry, index) {
      var delta = entry.originalRank - index;
      var text = delta === 0 ? "unchanged" : delta > 0 ? "up " + delta : "down " + -delta;
      if (delta !== 0) movedCount += 1;
      afterBody.appendChild(
        renderRow(entry, !!relevant[entry.id], { rank: index + 1, text: text }),
      );
    });

    var beforeIds = question.before.slice(0, topK).map(function (e) { return e.id; });
    var afterIds = question.after.slice(0, topK).map(function (e) { return e.id; });
    var beforeFirstRelevant = -1;
    var afterFirstRelevant = -1;
    beforeIds.forEach(function (id, index) {
      if (relevant[id] && beforeFirstRelevant === -1) beforeFirstRelevant = index + 1;
    });
    afterIds.forEach(function (id, index) {
      if (relevant[id] && afterFirstRelevant === -1) afterFirstRelevant = index + 1;
    });

    var summary;
    if (beforeFirstRelevant === -1 && afterFirstRelevant === -1) {
      summary = "No relevant document is in the top " + topK + ", before or after reranking.";
    } else {
      var beforeText = beforeFirstRelevant === -1 ? "not in the top " + topK : "rank " + beforeFirstRelevant;
      var afterText = afterFirstRelevant === -1 ? "not in the top " + topK : "rank " + afterFirstRelevant;
      summary =
        movedCount + " of " + topK + " documents changed rank. The first relevant document was at " +
        beforeText + " before reranking and " + afterText + " after.";
    }
    status.textContent = summary;
  }

  populateSelect();
  select.addEventListener("change", update);
  topKInput.addEventListener("input", update);
  var reset = root.querySelector("[data-rr-reset]");
  if (reset) {
    reset.addEventListener("click", function () {
      select.selectedIndex = 0;
      topKInput.value = topKInput.defaultValue;
      update();
    });
  }

  window.Chapter15Reranker = { questionById: questionById };
  update();
})();
