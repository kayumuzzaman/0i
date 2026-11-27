// Chapter 4 tokenizer playground: the teaching byte-level BPE from assets/data/chapter04-vocab.js,
// computed live in the browser (no network). It mirrors code/ts/examples/04/tokenizer.ts.
(function () {
  "use strict";
  var root = document.getElementById("tokenizer-playground");
  var vocab = window.CHAPTER04_VOCAB;
  var extra = window.CHAPTER04_PLAYGROUNDS;
  if (!root || !vocab) return;
  var input = root.querySelector("#tokenizer-input");
  var status = root.querySelector("[data-token-count]");
  var pieces = root.querySelector("[data-token-pieces]");
  var note = root.querySelector("[data-token-pieces-note]");
  var outputTokens = root.querySelector("#tokenizer-output-tokens");
  var cost = root.querySelector("[data-token-cost]");
  var SHOWN = 400;
  var SAMPLES = {
    english: "Count the tokens before you send a request, and the cost is easy to estimate.",
    japanese: "リクエストを送る前にトークンを数えれば、コストは簡単に見積もれます。",
    emoji: "Shipped it 🚀🎉 thanks team 🙌",
    code: "for (const part of parts) total += count(part.text);"
  };

  var ranks = new Map();
  vocab.merges.forEach(function (pair, rank) { ranks.set(pair[0] + "," + pair[1], rank); });
  var pattern = new RegExp(vocab.pattern, "gu");
  var encoder = new TextEncoder();
  var strict = new TextDecoder("utf-8", { fatal: true });
  var chunkCache = new Map();
  var pieceCache = new Map();

  function encodeChunk(ids) {
    while (ids.length > 1) {
      var rank = Infinity;
      for (var i = 0; i + 1 < ids.length; i++) {
        var r = ranks.get(ids[i] + "," + ids[i + 1]);
        if (r !== undefined && r < rank) rank = r;
      }
      if (rank === Infinity) break;
      var merged = [];
      for (var j = 0; j < ids.length; j++) {
        if (j + 1 < ids.length && ranks.get(ids[j] + "," + ids[j + 1]) === rank) {
          merged.push(256 + rank);
          j++;
        } else {
          merged.push(ids[j]);
        }
      }
      ids = merged;
    }
    return ids;
  }

  function encode(text) {
    var ids = [];
    pattern.lastIndex = 0;
    var match;
    while ((match = pattern.exec(text)) !== null) {
      var chunk = match[0];
      var cached = chunkCache.get(chunk);
      if (!cached) {
        cached = encodeChunk(Array.prototype.slice.call(encoder.encode(chunk)));
        chunkCache.set(chunk, cached);
      }
      for (var k = 0; k < cached.length; k++) ids.push(cached[k]);
    }
    return ids;
  }

  function bytesOf(token) {
    if (token < 256) return [token];
    var pair = vocab.merges[token - 256];
    return bytesOf(pair[0]).concat(bytesOf(pair[1]));
  }

  function pieceOf(token) {
    var cached = pieceCache.get(token);
    if (cached) return cached;
    var raw = bytesOf(token);
    var label;
    try {
      label = strict.decode(new Uint8Array(raw)).replace(/ /g, "·").replace(/\n/g, "↵").replace(/\t/g, "⇥");
    } catch (error) {
      label = "<" + raw.map(function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join(" ") + ">";
    }
    pieceCache.set(token, label);
    return label;
  }

  function format(n) { return n.toLocaleString("en-US"); }

  var tokensIn = 0;

  function update() {
    var text = input.value;
    var ids = encode(text);
    tokensIn = ids.length;
    var characters = 0;
    for (var unused of text) characters++; // code points, not UTF-16 units
    status.textContent = format(ids.length) + (ids.length === 1 ? " token" : " tokens") + " · " +
      format(characters) + (characters === 1 ? " character" : " characters") + " · " +
      format(encoder.encode(text).length) + " UTF-8 bytes";
    var fragment = document.createDocumentFragment();
    var shown = Math.min(ids.length, SHOWN);
    for (var i = 0; i < shown; i++) {
      var span = document.createElement("span");
      span.className = "token-piece";
      span.setAttribute("data-token", String(ids[i]));
      span.title = "id " + ids[i];
      span.textContent = pieceOf(ids[i]);
      fragment.appendChild(span);
    }
    pieces.replaceChildren(fragment);
    note.textContent = ids.length > SHOWN
      ? "Showing the first " + format(SHOWN) + " of " + format(ids.length) + " tokens."
      : ids.length ? "Each box is one token. Hex like <e6> is one byte of a character the vocabulary never merged." : "Type or paste some text.";
    updateCost();
  }

  function updateCost() {
    if (!cost || !extra) return;
    var out = Number(outputTokens.value);
    if (outputTokens.value === "" || !Number.isSafeInteger(out) || out < 0 || out > 1000000) {
      cost.textContent = "Output tokens must be a whole number from 0 to 1,000,000.";
      return;
    }
    var lines = extra.prices.map(function (price) {
      var usd = (tokensIn * price.inputPerMTok + out * price.outputPerMTok) / 1000000;
      return price.label + " $" + usd.toFixed(6);
    });
    var checked = new Date(extra.prices[0].checked + "T00:00:00Z").toLocaleDateString("en-GB", {
      day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
    });
    cost.textContent = "EXAMPLE estimate for one request with " + format(tokensIn) + " input and " + format(out) +
      " output tokens (teaching-tokenizer counts; list prices checked " + checked + "): " + lines.join(" · ") + ".";
  }

  input.addEventListener("input", update);
  if (outputTokens) outputTokens.addEventListener("input", updateCost);
  Array.prototype.forEach.call(root.querySelectorAll("[data-sample]"), function (button) {
    button.addEventListener("click", function () {
      input.value = SAMPLES[button.getAttribute("data-sample")] || "";
      update();
    });
  });
  update();
})();
