// Chapter 12's 2D embedding map playground.
//
// Draws the Kestrel document corpus as a 2D map, and moves the nearest
// documents when the reader asks a question.
//
// The projection is PCA over the shipped 384-dimensional vectors, computed
// once when the vectors were generated. It is NOT t-SNE and NOT UMAP, and the
// page says so: a picture of a projection is not the space the retrieval
// happens in.
//
// The ranking is computed from the full 384-dimensional vectors, so the list
// under the map is the real ranking and not a ranking of the picture.
//
// A question that is not one of the Kestrel questions has no MiniLM vector,
// because the browser runs no model. It gets the same treatment the shared
// retrieval layer gives it: `embed` hashes the text with the function that
// made every stored vector (a 64-dimensional FNV-1a bag of words). The map
// computes that same hashed vector here and ranks the documents against the
// shared corpus's own hashed document vectors, which is the ranking
// `retrieve(embed(text))` gives in both language tracks. The status line says
// which space a ranking came from, so the reader is never shown a ranking
// without being told how it was produced.
//
// No network, no key, no model. The data comes from
// assets/data/chapter12-embedding-map.js,
// assets/data/chapter12-embedding-vectors.js and
// assets/data/chapter12-corpus-vectors.js.
(function () {
  "use strict";
  var root = document.getElementById("embedding-map");
  var data = window.CH12_EMBEDDING_MAP;
  var vectors = window.CH12_EMBEDDING_VECTORS;
  var corpus = window.CH12_CORPUS_VECTORS;
  if (!root || !data || !vectors) return;

  var queryInput = root.querySelector("[data-map-query]");
  var picker = root.querySelector("[data-map-picker]");
  var list = root.querySelector("[data-map-results]");
  var status = root.querySelector("[data-map-status]");
  var svg = root.querySelector("[data-map-svg]");
  var clearButton = root.querySelector("[data-map-clear]");
  if (!queryInput || !list || !status || !svg) return;

  // The map's own coordinate system: a 720 by 440 viewBox with a margin.
  var WIDTH = 720;
  var HEIGHT = 440;
  var MARGIN = 46;

  var documents = data.documents || [];
  var queries = data.queries || [];

  /** The full 384-dimensional vector of every document, keyed by id. */
  var documentVectors = vectors.documents || {};

  /** The full 384-dimensional vector of every question, keyed by id. */
  var questionVectors = vectors.queries || {};

  /** The shared corpus's own hashed vectors, for a text with no MiniLM vector. */
  var corpusEntries = (corpus && corpus.entries) || [];

  /** The hashed documents the shared layer would score: quarantined ones are skipped. */
  var hashedDocuments = corpusEntries.filter(function (entry) {
    return entry.kind === "document" && entry.retrievable !== false;
  });

  /** Every document's title, keyed by id. */
  var titles = {};
  documents.forEach(function (doc) {
    titles[doc.id] = doc.title;
  });

  /** The cosine similarity of two unit vectors. */
  function cosine(a, b) {
    var dot = 0;
    var n = Math.min(a.length, b.length);
    for (var i = 0; i < n; i += 1) dot += a[i] * b[i];
    return dot;
  }

  /**
   * The score as the list shows it: truncated to two decimals.
   *
   * Truncated, not rounded, and the chapter says so. A cosine of 0.4353 is
   * shown as 0.43, so a number on this list always reads as a **lower bound**
   * on the real score: a 0.43 here means "at least 0.43", never "less than
   * 0.44". Rounding would let the list overstate a score, and a score you
   * might later threshold on deserves the pessimistic direction.
   */
  function truncate2(value) {
    return Math.floor(value * 100) / 100;
  }

  /** The bounds of the projected points, so the map always fits its frame. */
  function bounds() {
    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;
    documents.forEach(function (doc) {
      if (doc.x < minX) minX = doc.x;
      if (doc.x > maxX) maxX = doc.x;
      if (doc.y < minY) minY = doc.y;
      if (doc.y > maxY) maxY = doc.y;
    });
    // A corpus of one point would make a zero-width box; give it a range.
    if (maxX - minX < 1e-9) {
      minX -= 0.5;
      maxX += 0.5;
    }
    if (maxY - minY < 1e-9) {
      minY -= 0.5;
      maxY += 0.5;
    }
    return { minX: minX, maxX: maxX, minY: minY, maxY: maxY };
  }

  var extent = bounds();

  /** Where a document's point goes on the map. */
  function screenX(doc) {
    var t = (doc.x - extent.minX) / (extent.maxX - extent.minX);
    return MARGIN + t * (WIDTH - 2 * MARGIN);
  }

  function screenY(doc) {
    var t = (doc.y - extent.minY) / (extent.maxY - extent.minY);
    // The SVG's y axis points down, the data's points up.
    return HEIGHT - MARGIN - t * (HEIGHT - 2 * MARGIN);
  }

  /**
   * The query's vector, and the space it lives in.
   *
   * A question that is one of the Kestrel questions has its own 384-dimensional
   * MiniLM vector, so the ranking below it is the real model's ranking.
   *
   * A free-text question that is NOT one of the Kestrel questions gets the
   * shared layer's documented treatment: `embed` returns the text's own
   * **hashed vector**. The map computes that vector here with the same
   * digest, buckets and signs, so the browser and the two language tracks
   * give the same vector and the same ranking. That ranking lives in the
   * 64-dimensional hashed space, not the MiniLM one, and the status line
   * says so: the two kinds of score are not comparable.
   */
  function vectorForQuestion(question) {
    var trimmed = question.trim();
    for (var i = 0; i < queries.length; i += 1) {
      if (queries[i].question === trimmed) {
        return { vector: questionVectors[queries[i].id] || null, space: "minilm" };
      }
    }
    if (hashedDocuments.length === 0) return { vector: null, space: "hashed" };
    return { vector: hashVector(trimmed), space: "hashed" };
  }

  /* ---------------------------------------------------------------------
   * The shared layer's hashed vector, reproduced in the browser.
   *
   * Every vector in `code/shared/retrieval/corpus.json` is exactly this
   * function of its own text, and `embed` applies it to any text the corpus
   * does not hold. The port below is the same tokenizer, the same 64-bit
   * FNV-1a digest, the same bucket and the same sign, so the browser and
   * `shared/retrieval` produce the same vector for the same text.
   * ------------------------------------------------------------------- */

  var HASH_DIMENSIONS = 64;
  var FNV_OFFSET = 0xcbf29ce484222325n;
  var FNV_PRIME = 0x100000001b3n;
  var FNV_MASK = 0xffffffffffffffffn;

  /** The lowercased word tokens of a text: runs of letters and digits. */
  function tokenize(text) {
    return text.toLowerCase().match(/[a-z0-9]+/g) || [];
  }

  /** The 64-bit FNV-1a digest of a UTF-8 string. */
  function fnv1a64(text) {
    var bytes = new TextEncoder().encode(text);
    var hash = FNV_OFFSET;
    for (var i = 0; i < bytes.length; i += 1) {
      hash = (hash ^ BigInt(bytes[i])) & FNV_MASK;
      hash = (hash * FNV_PRIME) & FNV_MASK;
    }
    return hash;
  }

  /** The hashed vector of a text: the shared layer's stand-in for an embedding. */
  function hashVector(text) {
    var vector = new Array(HASH_DIMENSIONS).fill(0);
    var tokens = tokenize(text);
    for (var i = 0; i < tokens.length; i += 1) {
      var hash = fnv1a64(tokens[i]);
      var bucket = Number(hash % BigInt(HASH_DIMENSIONS));
      var negative = (hash >> 63n) & 1n;
      vector[bucket] = vector[bucket] + (negative === 0n ? 1 : -1);
    }
    var norm = 0;
    for (var j = 0; j < vector.length; j += 1) norm += vector[j] * vector[j];
    norm = Math.sqrt(norm);
    if (norm === 0) return vector;
    return vector.map(function (value) {
      return value / norm;
    });
  }

  /** Is every entry of a vector zero? A text with no letters or digits hashes to one. */
  function isZero(vector) {
    for (var i = 0; i < vector.length; i += 1) if (vector[i] !== 0) return false;
    return true;
  }

  /** The documents ranked against a query vector, in the query's own space. */
  function rankDocuments(vector, space) {
    var scored;
    if (space === "hashed") {
      scored = hashedDocuments.map(function (entry) {
        return { id: entry.id, title: titles[entry.id] || entry.id, score: cosine(vector, entry.vector) };
      });
    } else {
      scored = documents.map(function (doc) {
        return { id: doc.id, title: doc.title, score: cosine(vector, documentVectors[doc.id] || []) };
      });
    }
    return scored
      .sort(function (a, b) {
        return b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      })
      .slice(0, 5);
  }

  function clearResults() {
    list.textContent = "";
    root.querySelectorAll("[data-map-point]").forEach(function (node) {
      node.classList.remove("is-nearest");
      node.classList.remove("is-hit");
      node.setAttribute("data-map-rank", "");
    });
  }

  /** Draw the map, with the given ranked ids marked. */
  function draw(ranked) {
    var ranks = {};
    ranked.forEach(function (entry, index) {
      ranks[entry.id] = index + 1;
    });
    // Remove only the drawn points. The <title> and <desc> children carry the
    // accessible name that aria-labelledby points at, so wiping the whole
    // subtree would leave the map with no name at all.
    svg.querySelectorAll("[data-map-point]").forEach(function (node) {
      node.remove();
    });
    documents.forEach(function (doc) {
      var group = document.createElementNS("http://www.w3.org/2000/svg", "g");
      group.setAttribute("class", "map-point-group");
      group.setAttribute("data-map-point", doc.id);
      group.setAttribute("data-map-rank", ranks[doc.id] ? String(ranks[doc.id]) : "");
      if (ranks[doc.id]) group.classList.add("is-hit");
      if (ranks[doc.id] === 1) group.classList.add("is-nearest");

      var circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", screenX(doc).toFixed(2));
      circle.setAttribute("cy", screenY(doc).toFixed(2));
      circle.setAttribute("r", "6");
      group.appendChild(circle);

      var title = document.createElementNS("http://www.w3.org/2000/svg", "title");
      title.textContent = doc.id + " — " + doc.title;
      group.appendChild(title);

      svg.appendChild(group);
    });
  }

  /** The ranked list under the map. */
  function drawResults(ranked, query) {
    list.textContent = "";
    ranked.forEach(function (entry) {
      var li = document.createElement("li");
      li.className = "map-result";
      li.setAttribute("data-map-result", entry.id);

      var name = document.createElement("span");
      name.className = "map-result-name";
      name.textContent = entry.id;

      var title = document.createElement("span");
      title.className = "map-result-title";
      title.textContent = entry.title;

      var score = document.createElement("span");
      score.className = "map-result-score";
      score.setAttribute("data-map-score", entry.id);
      score.textContent = truncate2(entry.score).toFixed(2);

      li.append(name, title, score);
      list.appendChild(li);
    });
    void query;
  }

  function run() {
    var question = queryInput.value.trim();
    if (!question) {
      clearResults();
      draw([]);
      status.textContent =
        "The map holds " +
        documents.length +
        " documents, projected by PCA onto their first two principal components (" +
        Math.round(data.explainedVariance * 100) +
        "% of the variance). Ask a question to see the nearest documents.";
      return;
    }

    var found = vectorForQuestion(question);
    var vector = found.vector;
    if (!vector) {
      clearResults();
      draw([]);
      status.textContent =
        "That question is not one of the " +
        queries.length +
        " Kestrel questions, and the hashed corpus vectors did not load, so it has no vector here. Pick one from the list above to see a real ranking.";
      return;
    }
    if (isZero(vector)) {
      clearResults();
      draw([]);
      status.textContent =
        "That text has no letters or digits, so its hashed vector is all zeros and it scores 0 against every document. Type a question to see a ranking.";
      return;
    }

    var ranked = rankDocuments(vector, found.space);

    draw(ranked);
    drawResults(ranked, question);

    var top = ranked[0];
    var nearest =
      "The nearest document to that question is " +
      top.id +
      " (" +
      top.title +
      ") at " +
      truncate2(top.score).toFixed(2) +
      ".";
    if (found.space === "hashed") {
      nearest +=
        " That question is not one of the " +
        queries.length +
        " Kestrel questions, so it has no MiniLM vector: your browser hashed it with the shared layer's own function, the 64-dimensional bag of words `embed` uses for any text the corpus does not hold, and ranked the documents in that space. Those scores count shared words; they are not comparable with the MiniLM scores a Kestrel question shows.";
    }
    status.textContent = nearest + " The map holds " + documents.length + " documents, projected by PCA.";
  }

  /**
   * Fill the picker with the Kestrel questions.
   *
   * The reader picks a question and the map answers it with the real
   * retrieval ranking. The options are the questions themselves, so the
   * reader can read what they are about before they pick one.
   */
  function fillPicker() {
    if (!picker) return;
    queries.forEach(function (query) {
      var option = document.createElement("option");
      option.value = query.id;
      option.textContent = query.question;
      picker.appendChild(option);
    });
  }

  queryInput.addEventListener("input", run);
  if (picker) {
    picker.addEventListener("change", function () {
      var chosen = queries.filter(function (query) {
        return query.id === picker.value;
      })[0];
      if (!chosen) return;
      queryInput.value = chosen.question;
      run();
    });
  }
  if (clearButton) {
    clearButton.addEventListener("click", function () {
      queryInput.value = "";
      if (picker) picker.selectedIndex = -1;
      run();
      queryInput.focus();
    });
  }

  fillPicker();
  draw([]);
  run();
})();
