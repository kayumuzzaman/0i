// Chapter 11's context packer playground.
//
// The same arithmetic the lab's packContext does, in the browser: the system
// section is built first, every source is counted with the shared rule
// ceil(utf8 bytes / 4), and a source is kept when
// tokensUsed + tokens <= budget - reserve. A source that does not fit is
// dropped with a reason: "reserve" when it would have fitted without the
// reserve, "budget" otherwise.
//
// No network, no key, no model. The data comes from assets/data/chapter11-context.js.
(function () {
  "use strict";
  var root = document.getElementById("context-packer");
  var data = window.CH11_CONTEXT;
  if (!root || !data) return;

  var budgetInput = root.querySelector("[data-packer-budget]");
  var reserveInput = root.querySelector("[data-packer-reserve]");
  var orderInput = root.querySelector("[data-packer-order]");
  var list = root.querySelector("[data-packer-list]");
  var summary = root.querySelector("[data-packer-summary]");
  var droppedBox = root.querySelector("[data-packer-dropped]");
  var resetButton = root.querySelector("[data-packer-reset]");

  /** The shared token estimate: ceil(utf8 bytes / 4), 0 for an empty string. */
  function estimateTokens(text) {
    if (!text) return 0;
    var bytes = new TextEncoder().encode(text).length;
    return Math.ceil(bytes / 4);
  }

  /** The system section, in the shared builder's format: ROLE, then TASK. */
  function buildSystem() {
    var text =
      "## ROLE\n" + data.systemRole + "\n\n## TASK\n" + data.systemTask;
    return { text: text, tokens: estimateTokens(text) };
  }

  /** The sources in the order the packer tries them. */
  function orderSources(sources, order) {
    var indexed = sources.map(function (source, index) {
      return { source: source, index: index };
    });
    if (order === "given") {
      indexed.sort(function (a, b) { return a.index - b.index; });
    } else {
      indexed.sort(function (a, b) {
        return b.source.priority - a.source.priority || a.index - b.index;
      });
    }
    return indexed.map(function (row) { return row.source; });
  }

  function update() {
    var budget = Number(budgetInput.value);
    var reserve = Number(reserveInput.value);
    var order = orderInput.value;
    var system = buildSystem();
    var effective = budget - reserve;
    var used = system.tokens;
    var packed = [];
    var dropped = [];

    orderSources(data.sources, order).forEach(function (source) {
      var tokens = estimateTokens(source.text);
      if (used + tokens <= effective) {
        packed.push({ source: source, tokens: tokens });
        used += tokens;
        return;
      }
      var reason =
        used + tokens <= budget && effective < budget ? "reserve" : "budget";
      dropped.push({ source: source, tokens: tokens, reason: reason });
    });

    // The list: every source, in the order the packer tried it, with its fate.
    list.textContent = "";
    orderSources(data.sources, order).forEach(function (source) {
      var kept = packed.filter(function (row) {
        return row.source.id === source.id;
      })[0];
      var miss = dropped.filter(function (row) {
        return row.source.id === source.id;
      })[0];
      var li = document.createElement("li");
      li.className = "packer-row";
      if (kept) li.className += " packer-row-kept";
      if (miss) li.className += " packer-row-dropped";
      var name = document.createElement("span");
      name.className = "packer-name";
      name.textContent = source.label;
      var meta = document.createElement("span");
      meta.className = "packer-meta";
      meta.textContent =
        source.origin +
        " · priority " +
        source.priority +
        " · " +
        (kept ? kept.tokens : miss.tokens) +
        " tokens";
      var fate = document.createElement("span");
      fate.className = "packer-fate";
      fate.textContent = kept
        ? "kept"
        : "dropped: " + miss.reason + " (" + miss.tokens + " tokens)";
      li.append(name, meta, fate);
      list.appendChild(li);
    });

    // The dropped list, one line per source.
    droppedBox.textContent = "";
    if (dropped.length === 0) {
      var none = document.createElement("p");
      none.textContent = "Nothing was dropped.";
      droppedBox.appendChild(none);
    } else {
      dropped.forEach(function (row) {
        var p = document.createElement("p");
        p.className = "packer-drop";
        p.textContent =
          row.source.label + " — dropped: " + row.reason + " (" + row.tokens + " tokens)";
        droppedBox.appendChild(p);
      });
    }

    summary.textContent =
      "System section " +
      system.tokens +
      " tokens, then " +
      packed.length +
      " of " +
      data.sources.length +
      " sources: " +
      used +
      " tokens used of " +
      budget +
      " (" +
      effective +
      " after the reserve). " +
      (dropped.length === 0
        ? "Everything fitted."
        : dropped.length + " dropped.");
  }

  [budgetInput, reserveInput, orderInput].forEach(function (input) {
    input.addEventListener("input", update);
    input.addEventListener("change", update);
  });
  if (resetButton) {
    resetButton.addEventListener("click", function () {
      budgetInput.value = budgetInput.defaultValue;
      reserveInput.value = reserveInput.defaultValue;
      orderInput.value = orderInput.defaultValue;
      update();
    });
  }
  update();
})();
