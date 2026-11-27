/* Chapter 13 HNSW step-through playground.
 *
 * A vector database does not scan every row to answer a query. HNSW — the
 * Hierarchical Navigable Small World graph — keeps a **stack of layers of
 * graphs** and walks it from the sparse top layer down to the dense bottom
 * one, looking only at the documents a link points at.
 *
 * This playground steps through that walk, layer by layer, and shows the set
 * of documents the walk visited on each layer.
 *
 * The walks are not drawn here: they come from assets/data/chapter13-hnsw-walks.js,
 * which tools/precompute/hnsw-index.py generates by running the book's own
 * HNSW code (code/{ts,py}/labs/13/hnsw.ts) over the shipped Kestrel corpus.
 * The graph itself is in assets/data/chapter13-hnsw-graph.js, from the same
 * script. So the page, the lab and the code examples cannot disagree about
 * which documents the walk visits (M5 ruling R32).
 *
 * Everything runs in the browser: no key, no network, no clock, and no
 * model — the vectors are precomputed and shipped as data (R22). */
(function () {
  "use strict";
  var root = document.getElementById("hnsw-search");
  var graph = window.CH13_HNSW_GRAPH;
  var walks = window.CH13_HNSW_WALKS;
  if (!root || !graph || !walks) return;

  var status = root.querySelector("[data-hnsw-status]");
  var queryText = root.querySelector("[data-hnsw-query-text]");
  var picker = root.querySelector("[data-hnsw-picker]");
  var currentLayer = root.querySelector("[data-hnsw-current-layer]");
  var visitedList = root.querySelector("[data-hnsw-visited]");
  var layerList = root.querySelector("[data-hnsw-layers]");
  var resultsList = root.querySelector("[data-hnsw-results]");
  var agrees = root.querySelector("[data-hnsw-agrees]");
  var stepButton = root.querySelector("[data-hnsw-step]");
  var resetButton = root.querySelector("[data-hnsw-reset]");
  var bottomNote = root.querySelector("[data-hnsw-bottom]");

  // --- the data ---

  var titleOf = {};
  graph.documents.forEach(function (document) {
    titleOf[document.id] = document.title;
  });

  // The walk is a list of steps, one per layer, from the top layer down.
  // `position` is how many of them the reader has seen.
  var current = walks.walks[0];
  var position = -1;

  function currentStep() {
    if (position < 0 || position >= current.steps.length) return null;
    return current.steps[position];
  }

  // The layer the walk is standing on.
  //
  // A step records what happened *on* one layer: the documents the walk
  // looked at there, and the layer it was on when it did. The step after
  // the descent is the layer the walk lands on, so the layer on screen is
  // the one below the layer the step describes — except on the bottom
  // layer, where there is nothing below and the walk stays put to collect
  // its results.
  //
  // Before the first step the walk is standing on the top layer with
  // nothing visited yet.
  function currentLayerNumber() {
    var step = currentStep();
    if (!step) return graph.levels - 1;
    return Math.max(step.layer - 1, 0);
  }

  // --- rendering ---

  function renderStatus() {
    status.textContent =
      "An HNSW graph over " +
      graph.documentCount +
      " documents, " +
      graph.levels +
      " layers deep. The walk visits only the documents a link points at.";
  }

  function renderLayers() {
    layerList.textContent = "";
    var currentLevel = currentLayerNumber();
    graph.layers.forEach(function (layer) {
      var row = document.createElement("li");
      row.setAttribute("data-hnsw-layer", String(layer.level));
      row.className = "hnsw-layer";
      if (layer.level === currentLevel) row.className += " is-current";
      var name = document.createElement("span");
      name.className = "hnsw-layer-name";
      name.textContent = "Layer " + layer.level;
      var count = document.createElement("span");
      count.className = "hnsw-layer-count";
      count.textContent =
        layer.count + (layer.count === 1 ? " document" : " documents");
      row.appendChild(name);
      row.appendChild(count);
      layerList.appendChild(row);
    });
  }

  function renderVisited() {
    visitedList.textContent = "";
    var step = currentStep();
    if (!step) return;
    step.visited.forEach(function (id) {
      var item = document.createElement("li");
      item.setAttribute("data-hnsw-visited-id", id);
      item.className = "hnsw-visited-item";
      // The document's title rides along as the item's tooltip, so the
      // text of the item stays exactly the id — the id is the thing a
      // reader copies, and the title is the thing they glance at.
      var title = titleOf[id] || "";
      if (title) item.setAttribute("title", title);
      var code = document.createElement("code");
      code.textContent = id;
      if (title) code.setAttribute("title", title);
      item.appendChild(code);
      if (id === step.best) item.className += " is-best";
      visitedList.appendChild(item);
    });
  }

  function renderResults() {
    resultsList.textContent = "";
    var step = currentStep();
    if (!step || currentLayerNumber() !== 0) return;
    current.hits.forEach(function (hit, index) {
      var item = document.createElement("li");
      item.setAttribute("data-hnsw-hit", hit.id);
      var rank = document.createElement("span");
      rank.className = "hnsw-rank";
      rank.textContent = String(index + 1);
      var code = document.createElement("code");
      code.textContent = hit.id;
      var score = document.createElement("span");
      score.className = "hnsw-score";
      score.setAttribute("data-hnsw-score", String(hit.score));
      score.textContent = hit.score.toFixed(4);
      item.appendChild(rank);
      item.appendChild(code);
      item.appendChild(score);
      resultsList.appendChild(item);
    });
  }

  function renderAgrees() {
    if (!agrees) return;
    if (current.agrees) {
      agrees.textContent =
        "The HNSW search and the exact search agree on the top five.";
    } else {
      agrees.textContent =
        "The HNSW search and the exact search disagree on the top five.";
    }
  }

  function render() {
    queryText.textContent = current.text;
    currentLayer.textContent = String(currentLayerNumber());
    renderLayers();
    renderVisited();
    renderResults();
    renderAgrees();
    // The button's *accessible name* never changes: `aria-label` is set by
    // the page's HTML and this script never touches it. The visible label
    // does change, because a reader should be able to see that the walk has
    // stopped; the end state is also announced in the status line, which is
    // a live region.
    var atBottom = position >= current.steps.length - 1;
    stepButton.disabled = atBottom;
    stepButton.textContent = atBottom
      ? "The walk has reached the bottom layer"
      : "Step down one layer";
    if (bottomNote) {
      bottomNote.textContent = atBottom
        ? "The walk has reached the bottom layer, layer 0. Restart it to walk another query."
        : "";
    }
  }

  // --- the controls ---

  function restart() {
    position = -1;
    render();
  }

  stepButton.addEventListener("click", function () {
    if (position >= current.steps.length - 1) return;
    position += 1;
    render();
  });

  resetButton.addEventListener("click", function () {
    restart();
  });

  picker.addEventListener("change", function () {
    var found = walks.walks.filter(function (walk) {
      return walk.id === picker.value;
    });
    if (!found.length) return;
    current = found[0];
    restart();
  });

  // --- the first render ---

  walks.walks.forEach(function (walk) {
    var option = document.createElement("option");
    option.value = walk.id;
    option.textContent = walk.text;
    picker.appendChild(option);
  });
  picker.value = current.id;

  renderStatus();
  restart();
})();
