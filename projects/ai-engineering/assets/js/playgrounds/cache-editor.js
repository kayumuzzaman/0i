(function () {
  "use strict";
  var root = document.getElementById("cache-editor");
  var data = window.CH7_API;
  if (!root || !data) return;
  var segments = data.segments;
  var cache = data.cache;
  var rows = root.querySelector("tbody");
  var status = root.querySelector("[data-cache-status]");
  var cost = root.querySelector("[data-cache-cost]");
  var boxes = root.querySelectorAll("input[type=checkbox]");
  var fmt = function (n) { return n.toLocaleString("en-US"); };
  var money = function (n) { return "$" + n.toFixed(2); };

  function indexOf(id) {
    for (var i = 0; i < segments.length; i += 1) if (segments[i].id === id) return i;
    return -1;
  }

  // The last segment with a breakpoint after it: everything up to here is cacheable.
  var last = -1;
  segments.forEach(function (s, i) { if (s.breakpointAfter) last = i; });

  function update() {
    // The first changed segment breaks the prefix; an expired cache breaks it at the start.
    var firstChanged = segments.length;
    Array.prototype.forEach.call(boxes, function (box) {
      if (!box.checked) return;
      var edit = data.edits.filter(function (e) { return e.id === box.value; })[0];
      var at = edit.segment === null ? 0 : indexOf(edit.segment);
      firstChanged = Math.min(firstChanged, at);
    });
    // A hit needs a cache entry that ends at a breakpoint before the first change.
    var hitEnd = -1;
    var running = 0;
    segments.forEach(function (s, i) {
      running += s.tokens;
      if (s.breakpointAfter && i < firstChanged && running >= cache.minimumTokens) hitEnd = i;
    });
    var read = 0, written = 0, uncached = 0;
    rows.textContent = "";
    segments.forEach(function (s, i) {
      var state = i <= hitEnd ? "read" : i <= last ? "written" : "uncached";
      if (state === "read") read += s.tokens;
      else if (state === "written") written += s.tokens;
      else uncached += s.tokens;
      var tr = document.createElement("tr");
      var th = document.createElement("th");
      th.scope = "row";
      th.textContent = s.label;
      var tokens = document.createElement("td");
      tokens.textContent = fmt(s.tokens);
      var td = document.createElement("td");
      td.textContent = state;
      tr.append(th, tokens, td);
      rows.append(tr);
    });
    var kind = written === 0 ? "Cache hit" : read > 0 ? "Partial hit" : "Cache miss";
    status.textContent = kind + ": " + fmt(read) + " tokens read, " + fmt(written) +
      " written, " + fmt(uncached) + " uncached.";
    var base = cache.basePerMTok;
    var per = function (r, w, u) {
      return (r * base * cache.readMultiplier + w * base * cache.writeMultiplier + u * base) / 1e6 * 1000;
    };
    var withCache = per(read, written, uncached);
    var without = per(0, 0, read + written + uncached);
    cost.textContent = money(withCache) + " per 1,000 requests (without caching: " + money(without) + ")";
  }

  Array.prototype.forEach.call(boxes, function (box) { box.addEventListener("change", update); });
  root.querySelector("[data-reset-cache]").addEventListener("click", function () {
    Array.prototype.forEach.call(boxes, function (box) { box.checked = false; });
    update();
  });
  update();
})();
