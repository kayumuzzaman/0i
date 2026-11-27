/* Chapter 14 chunking playground.
 *
 * The shipped demo passage, cut into chunks by the chunk size and the overlap
 * the reader chooses. Move the chunk size and the passage is re-cut: the
 * chunks get shorter, there are more of them, and the sentence that straddles
 * a boundary is still whole in at least one of them.
 *
 * The cut is the shared chunker's rule (code/{ts,py}/shared/retrieval/),
 * copied here so the page needs no build step: a sliding window of
 * `chunkSize` characters that advances by `chunkSize - overlap`, so two
 * neighbouring chunks share `overlap` characters. The text comes from
 * assets/data/chapter14-corpus.js, the same file the lab reads, so the page
 * and the code cannot disagree.
 *
 * Everything runs in the browser: no key, no network, no clock. */
(function () {
  "use strict";
  var root = document.getElementById("chunking-playground");
  var data = window.CH14_CORPUS;
  if (!root || !data || !data.chunkDocument) return;

  var doc = data.chunkDocument;

  var status = root.querySelector("[data-chunk-status]");
  var list = root.querySelector("[data-chunk-list]");
  var sizeInput = root.querySelector("#chunk-size");
  var overlapInput = root.querySelector("#chunk-overlap");
  var sizeValue = root.querySelector("[data-chunk-size-value]");
  var overlapValue = root.querySelector("[data-chunk-overlap-value]");

  // --- the shared chunker's rule, copied here ---

  /**
   * The fixed-strategy sliding window: a window of `chunkSize` characters
   * that advances by `chunkSize - overlap`. The last window stops at the end
   * of the text, so it is usually shorter than the others.
   */
  function fixedChunks(text, chunkSize, overlap) {
    var pieces = [];
    if (!text) return pieces;
    var step = chunkSize - overlap;
    var start = 0;
    while (start < text.length) {
      var end = Math.min(start + chunkSize, text.length);
      pieces.push({ text: text.slice(start, end), start: start, end: end });
      if (end === text.length) break;
      start += step;
    }
    return pieces;
  }

  function chunkDocument(text, chunkSize, overlap) {
    return fixedChunks(text, chunkSize, overlap).map(function (piece, index) {
      return {
        index: index,
        id: doc.id + "-" + index,
        text: piece.text,
        start: piece.start,
        end: piece.end,
        chars: piece.end - piece.start
      };
    });
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function render(chunks) {
    list.textContent = "";
    chunks.forEach(function (chunk) {
      var item = document.createElement("li");
      item.className = "chunk-item";
      var head = document.createElement("p");
      head.className = "chunk-head";
      head.innerHTML =
        "<strong>" + escapeHtml(chunk.id) + "</strong>" +
        " <span class=\"chunk-meta\">chars " + chunk.chars + "</span>" +
        " <span class=\"chunk-meta\">offset " + chunk.start + "–" + chunk.end + "</span>";
      var body = document.createElement("pre");
      body.className = "chunk-text";
      // The chunk text scrolls when it is wider than the box, so it needs to be
      // focusable: a scrollable region a keyboard cannot reach is a region a
      // keyboard user cannot read.
      body.tabIndex = 0;
      body.textContent = chunk.text;
      item.appendChild(head);
      item.appendChild(body);
      list.appendChild(item);
    });
    return chunks;
  }

  function readNumber(input, fallback) {
    var value = Number(input.value);
    return isFinite(value) && value > 0 ? Math.floor(value) : fallback;
  }

  function update() {
    var chunkSize = readNumber(sizeInput, doc.chunkSize);
    var overlap = readNumber(overlapInput, doc.overlap);
    // The shared chunker refuses an overlap at or above the chunk size: the
    // window would never advance. The page refuses it the same way.
    if (overlap >= chunkSize) {
      overlap = Math.max(0, chunkSize - 1);
      overlapInput.value = String(overlap);
    }
    sizeValue.textContent = String(chunkSize);
    overlapValue.textContent = String(overlap);
    sizeInput.setAttribute("aria-valuetext", chunkSize + " characters");
    overlapInput.setAttribute("aria-valuetext", overlap + " characters");

    var chunks = render(chunkDocument(doc.text, chunkSize, overlap));
    var shared = overlap > 0 && chunks.length > 1
      ? " Neighbouring chunks share " + overlap + " characters, so a sentence " +
        "that straddles a boundary is still whole in at least one of them."
      : " With no overlap, a sentence that straddles a boundary is cut in half.";
    status.textContent =
      "Chunk size " + chunkSize + ", overlap " + overlap + ": the passage is cut into " +
      chunks.length + " chunks." + shared;
    return chunks;
  }

  sizeInput.addEventListener("input", update);
  overlapInput.addEventListener("input", update);
  var reset = root.querySelector("[data-chunk-reset]");
  if (reset) {
    reset.addEventListener("click", function () {
      sizeInput.value = String(doc.chunkSize);
      overlapInput.value = String(doc.overlap);
      update();
    });
  }

  window.Chapter14Chunking = {
    fixedChunks: fixedChunks,
    chunkDocument: chunkDocument
  };
  update();
})();
