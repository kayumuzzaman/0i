/* Chapter 6 model chooser: filters the dated catalogue in assets/data/chapter06-models.js.
   A value the provider page did not confirm is null in the data; a filter on that value hides the model
   rather than guessing, and the status line says how many catalogue models have no confirmed value
   for the limit the reader set. That count is about the whole catalogue, so it does not move when an
   unrelated filter changes. */
(function () {
  "use strict";
  var root = document.getElementById("model-chooser");
  if (!root) return;
  var MODELS = window.CHAPTER_06_MODELS || [];
  var PROVIDERS = window.CHAPTER_06_PROVIDERS || [];
  var LICENCES = window.CHAPTER_06_LICENCES || {};
  var ROLE_LABELS = { "high-volume": "High volume", everyday: "Everyday", hardest: "Hardest tasks" };

  function $(id) { return root.querySelector("#" + id); }
  var controls = {
    task: $("mc-task"), maxOut: $("mc-max-price-out"), minContext: $("mc-min-context"),
    licence: $("mc-licence"), provider: $("mc-provider"), modality: $("mc-modality"), sort: $("mc-sort")
  };
  var tbody = $("mc-results");
  var count = $("mc-count");

  PROVIDERS.forEach(function (p) {
    var option = document.createElement("option");
    option.value = p.id;
    option.textContent = p.name;
    controls.provider.appendChild(option);
  });

  function readNumber(input) {
    if (input.value.trim() === "") return { ok: true, value: null };
    var n = Number(input.value);
    return n >= 0 && isFinite(n) ? { ok: true, value: n } : { ok: false, value: null };
  }

  function format(n, kind) {
    if (n === null || n === undefined) return "not confirmed";
    if (kind === "tokens") return n.toLocaleString("en-US") + " tokens";
    return "$" + n.toFixed(3).replace(/0$/, "");
  }

  function filter(state) {
    var kept = MODELS.filter(function (m) {
      if (state.task !== "any" && m.roles.indexOf(state.task) === -1) return false;
      if (state.provider !== "any" && m.provider !== state.provider) return false;
      if (state.licence === "weights" && m.openWeights !== true) return false;
      if (state.licence === "permissive" && !(LICENCES[m.licence] && LICENCES[m.licence].commercial === true)) return false;
      if (state.modality !== "any" && m.modalities.indexOf(state.modality) === -1) return false;
      if (state.maxOut !== null) {
        if (m.priceOut === null) return false;
        if (m.priceOut > state.maxOut) return false;
      }
      if (state.minContext !== null) {
        if (m.contextWindow === null) return false;
        if (m.contextWindow < state.minContext) return false;
      }
      return true;
    });
    return { models: kept };
  }

  /* The count of models whose value the provider never confirmed is a fact about
     the catalogue, not about the filtered subset: it must not change when an
     unrelated filter (role, provider, licence, modality) is set. Counted over
     every model, for each value filter the reader has actually set. */
  function unconfirmed(state) {
    var ids = {};
    if (state.maxOut !== null) {
      MODELS.forEach(function (m) { if (m.priceOut === null) ids[m.id] = true; });
    }
    if (state.minContext !== null) {
      MODELS.forEach(function (m) { if (m.contextWindow === null) ids[m.id] = true; });
    }
    return Object.keys(ids).length;
  }

  function unconfirmedLabel(state) {
    if (state.maxOut !== null && state.minContext !== null) return "output price or context window";
    if (state.maxOut !== null) return "output price";
    return "context window";
  }

  function sorted(models, key) {
    var out = models.slice();
    function nullsLast(get, dir) {
      return function (a, b) {
        var x = get(a), y = get(b);
        if (x === null && y === null) return a.id < b.id ? -1 : 1;
        if (x === null) return 1;
        if (y === null) return -1;
        return x === y ? (a.id < b.id ? -1 : 1) : dir * (x - y);
      };
    }
    if (key === "price") out.sort(nullsLast(function (m) { return m.priceOut; }, 1));
    else if (key === "context") out.sort(nullsLast(function (m) { return m.contextWindow; }, -1));
    else if (key === "provider") out.sort(function (a, b) { return a.provider === b.provider ? (a.id < b.id ? -1 : 1) : a.provider < b.provider ? -1 : 1; });
    else out.sort(nullsLast(function (m) { return m.qualityScore; }, -1));
    return out;
  }

  function cell(text) {
    var td = document.createElement("td");
    td.textContent = text;
    return td;
  }

  function render() {
    var min = readNumber(controls.minContext), max = readNumber(controls.maxOut);
    var status = count;
    if (!min.ok || !max.ok) {
      status.textContent = "Enter a number of zero or more in the price and context limits, or leave them empty.";
      tbody.textContent = "";
      return;
    }
    var state = {
      task: controls.task.value, maxOut: max.value, minContext: min.value, licence: controls.licence.value,
      provider: controls.provider.value, modality: controls.modality.value
    };
    var result = filter(state);
    var hidden = unconfirmed(state);
    var rows = sorted(result.models, controls.sort.value);
    tbody.textContent = "";
    rows.forEach(function (m) {
      var tr = document.createElement("tr");
      tr.setAttribute("data-model-id", m.id);
      var th = document.createElement("th");
      th.scope = "row";
      th.textContent = m.family;
      var id = document.createElement("code");
      id.textContent = m.id;
      th.appendChild(document.createElement("br"));
      th.appendChild(id);
      tr.appendChild(th);
      tr.appendChild(cell(m.roles.length ? m.roles.map(function (r) { return ROLE_LABELS[r]; }).join(", ") : "none stated"));
      tr.appendChild(cell(format(m.priceIn)));
      tr.appendChild(cell(format(m.priceOut)));
      tr.appendChild(cell(format(m.contextWindow, "tokens")));
      tr.appendChild(cell(m.modalities.length ? m.modalities.join(", ") : "not confirmed"));
      tr.appendChild(cell((LICENCES[m.licence] || { label: m.licence }).label));
      tr.appendChild(cell(m.qualityScore === null ? "not listed" : String(m.qualityScore)));
      tbody.appendChild(tr);
    });
    var text = rows.length + " of the " + MODELS.length + " models in the catalogue match your filters.";
    if (hidden) {
      text += " " + hidden + " of the " + MODELS.length + " models in the catalogue have no confirmed " +
        unconfirmedLabel(state) + ", so the limit you set excludes them.";
    }
    if (rows.length === 0) text += " Loosen a filter.";
    status.textContent = text;
  }

  Object.keys(controls).forEach(function (key) {
    controls[key].addEventListener("input", render);
  });
  root.querySelector("[data-reset-chooser]").addEventListener("click", function () {
    controls.task.value = "any";
    controls.maxOut.value = "";
    controls.minContext.value = "";
    controls.licence.value = "all";
    controls.provider.value = "any";
    controls.modality.value = "any";
    controls.sort.value = "quality";
    render();
  });
  render();
})();
