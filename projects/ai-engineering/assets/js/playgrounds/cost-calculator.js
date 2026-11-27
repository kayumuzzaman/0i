/* Chapter 6 cost calculator. Same rules as code/{ts,py}/examples/06/cost:
   - the prompt is the input tokens, cached ones included;
   - a prompt over the model's long-context threshold pays the long-context rates for the whole request
     (documented for Claude Haiku 5.5; the OpenAI page does not say, so that is marked as an assumption);
   - cached input uses the model's own cached-input price; with none confirmed, a cached count is an error;
   - thinking tokens are priced as output tokens (the user supplies the count). */
(function () {
  "use strict";
  var root = document.getElementById("cost-calculator");
  if (!root) return;
  var ALL = window.CHAPTER_06_MODELS || [];
  var MODELS = ALL.filter(function (m) { return m.priceIn !== null && m.priceOut !== null; });
  var DAYS = 30;

  function $(id) { return root.querySelector("#" + id); }
  var el = {
    model: $("cc-model"), input: $("cc-input-tokens"), cached: $("cc-cached-input"), output: $("cc-output-tokens"),
    thinking: $("cc-thinking-tokens"), perDay: $("cc-requests-per-day"),
    breakdown: $("cc-breakdown"), total: $("cc-total"), monthly: $("cc-monthly"), status: $("cc-status")
  };

  MODELS.forEach(function (m) {
    var option = document.createElement("option");
    option.value = m.id;
    option.textContent = m.family;
    el.model.appendChild(option);
  });

  function calculateCost(model, usage) {
    var prompt = usage.inputTokens;
    var rates = { priceIn: model.priceIn, priceOut: model.priceOut, priceCachedIn: model.priceCachedIn };
    var tier = "standard";
    var lc = model.longContext;
    if (lc && prompt > lc.aboveTokens) {
      rates = { priceIn: lc.priceIn, priceOut: lc.priceOut, priceCachedIn: lc.priceCachedIn };
      tier = "long";
    }
    if (usage.cachedInputTokens > 0 && rates.priceCachedIn === null) throw new Error("no cached-input price confirmed for this model");
    var uncached = prompt - usage.cachedInputTokens;
    var out = usage.outputTokens + usage.thinkingTokens;
    var parts = {
      uncachedInput: uncached / 1e6 * rates.priceIn,
      cachedInput: usage.cachedInputTokens / 1e6 * (rates.priceCachedIn || 0),
      output: out / 1e6 * rates.priceOut
    };
    var total = parts.uncachedInput + parts.cachedInput + parts.output;
    return { parts: parts, total: total, tier: tier, rates: rates, uncached: uncached, outputBilled: out };
  }

  function usd(n) {
    if (n >= 1) return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (n === 0) return "$0.00";
    if (n < 0.000001) return "under $0.000001";
    return "$" + n.toFixed(6).replace(/0+$/, "").replace(/(\.\d)$/, "$10");
  }
  function count(n) { return n.toLocaleString("en-US"); }

  function wholeNumber(input) {
    var v = input.value.trim();
    return /^\d{1,12}$/.test(v) ? Number(v) : null;
  }

  function row(label, tokens, rate, cost) {
    var tr = document.createElement("tr");
    [label, tokens, rate, cost].forEach(function (text, i) {
      var c = document.createElement(i === 0 ? "th" : "td");
      if (i === 0) c.scope = "row";
      c.textContent = text;
      tr.appendChild(c);
    });
    return tr;
  }

  function render() {
    var model = MODELS.filter(function (m) { return m.id === el.model.value; })[0];
    var u = {
      inputTokens: wholeNumber(el.input), cachedInputTokens: wholeNumber(el.cached), outputTokens: wholeNumber(el.output),
      thinkingTokens: wholeNumber(el.thinking)
    };
    var perDay = wholeNumber(el.perDay);
    el.breakdown.textContent = "";
    el.total.textContent = "n/a";
    el.monthly.textContent = "n/a";
    if (!model) { el.status.textContent = "No priced models in the catalogue."; return; }
    if (Object.keys(u).some(function (k) { return u[k] === null; }) || perDay === null) {
      el.status.textContent = "Enter whole numbers of zero or more in every field.";
      return;
    }
    if (u.cachedInputTokens > u.inputTokens) {
      el.status.textContent = "Cached tokens are part of the input, so they cannot exceed it.";
      return;
    }
    var result;
    try { result = calculateCost(model, u); } catch (error) {
      el.status.textContent = error.message + ". Set cached tokens to 0 or pick another model.";
      return;
    }
    var r = result.rates;
    el.breakdown.appendChild(row("Uncached input", count(result.uncached), "$" + r.priceIn + " per 1M", usd(result.parts.uncachedInput)));
    if (u.cachedInputTokens > 0) {
      var cached = row("Cached input", count(u.cachedInputTokens), "$" + r.priceCachedIn + " per 1M", usd(result.parts.cachedInput));
      cached.className = "cc-cached";
      el.breakdown.appendChild(cached);
    }
    el.breakdown.appendChild(row("Output and thinking", count(result.outputBilled), "$" + r.priceOut + " per 1M", usd(result.parts.output)));
    el.total.textContent = usd(result.total);
    el.monthly.textContent = usd(result.total * perDay * DAYS);
    var note = result.tier === "long"
      ? "The prompt is over " + count(model.longContext.aboveTokens) + " tokens, so the long-context rates apply." +
        (model.longContext.scope === "unconfirmed" ? " Assumption: the provider does not say whether that covers the whole request." : "")
      : "Standard rates apply.";
    el.status.textContent = "Price of one request. " + note + " Monthly assumes " + DAYS + " days.";
  }

  Object.keys(el).forEach(function (key) {
    if (el[key] && (el[key].tagName === "INPUT" || el[key].tagName === "SELECT")) el[key].addEventListener("input", render);
  });
  root.querySelector("[data-reset-calculator]").addEventListener("click", function () {
    el.model.selectedIndex = 0;
    ["input", "cached", "output", "thinking", "perDay"].forEach(function (k) { el[k].value = el[k].defaultValue; });
    render();
  });
  window.Chapter06Cost = { calculateCost: calculateCost };
  render();
})();
