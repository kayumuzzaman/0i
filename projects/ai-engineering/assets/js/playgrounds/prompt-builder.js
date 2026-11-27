/* Chapter 10 prompt builder playground.
 *
 * The parts of a prompt, the token count of each part and what the whole
 * prompt costs to send.
 *
 * The token count is the shared builder's rule (ceil of the UTF-8 byte length
 * over four), the same rule code/{ts,py}/shared/prompts/ uses, so the
 * playground, the TypeScript track and the Python track quote one number for
 * the same prompt. The price is the one in assets/data/chapter10-prompt-builder.js.
 *
 * Everything runs in the browser: no key, no network, no clock. */
(function () {
  "use strict";
  var root = document.getElementById("prompt-builder");
  var data = window.CH10_PROMPT_BUILDER;
  if (!root || !data) return;

  var parts = data.parts;
  var PRICE = data.pricePerMillionTokens;

  var status = root.querySelector("[data-pb-status]");
  var total = root.querySelector("[data-pb-tokens]");
  var cost = root.querySelector("[data-pb-cost]");
  var rows = root.querySelector("[data-pb-sections]");
  var preview = root.querySelector("[data-pb-preview]");
  var fields = {
    role: root.querySelector("#pb-role"),
    task: root.querySelector("#pb-task"),
    context: root.querySelector("#pb-context"),
    examples: root.querySelector("#pb-examples"),
    constraints: root.querySelector("#pb-constraints"),
    outputFormat: root.querySelector("#pb-output-format")
  };

  // --- the shared rule, copied here so the page needs no build step ---

  function utf8ByteLength(text) {
    var bytes = 0;
    for (var i = 0; i < text.length; i += 1) {
      var code = text.codePointAt(i);
      if (code > 0xffff) i += 1; // a surrogate pair is one code point
      if (code <= 0x7f) bytes += 1;
      else if (code <= 0x7ff) bytes += 2;
      else if (code <= 0xffff) bytes += 3;
      else bytes += 4;
    }
    return bytes;
  }

  function estimateTokens(text) {
    if (typeof text !== "string") throw new TypeError("text must be a string");
    if (text.length === 0) return 0;
    return Math.ceil(utf8ByteLength(text) / 4);
  }

  // --- the sections, in the order the shared builder puts them in ---

  var ORDER = ["ROLE", "TASK", "CONTEXT", "EXAMPLES", "CONSTRAINTS", "OUTPUT FORMAT"];

  function currentParts() {
    var constraints = fields.constraints.value
      .split("\n")
      .map(function (line) { return line.trim(); })
      .filter(function (line) { return line.length > 0; });
    var examples = fields.examples.value
      .split("\n")
      .map(function (line) { return line.trim(); })
      .filter(function (line) { return line.length > 0; })
      .map(function (line) {
        var at = line.indexOf(" -> ");
        if (at === -1) return { input: line, output: "" };
        return { input: line.slice(0, at), output: line.slice(at + 4) };
      });
    return {
      role: fields.role.value,
      task: fields.task.value,
      context: fields.context.value,
      examples: examples,
      constraints: constraints,
      outputFormat: fields.outputFormat.value
    };
  }

  function sectionText(name, p) {
    if (name === "ROLE") return p.role.trim();
    if (name === "TASK") return p.task.trim();
    if (name === "CONTEXT") return p.context.trim();
    if (name === "EXAMPLES") {
      return p.examples
        .map(function (e) {
          var note = e.note ? " (" + e.note + ")" : "";
          return "Input: " + e.input + "\nOutput: " + e.output + note;
        })
        .join("\n\n");
    }
    if (name === "CONSTRAINTS") {
      return p.constraints.map(function (c) { return "- " + c; }).join("\n");
    }
    return p.outputFormat.trim();
  }

  function render() {
    var p = currentParts();
    var sections = [];
    ORDER.forEach(function (name) {
      var text = sectionText(name, p);
      if (text.length === 0) return; // an empty part contributes no section
      sections.push({ name: name, text: text, tokens: estimateTokens(text) });
    });

    var text = sections
      .map(function (s) { return "## " + s.name + "\n" + s.text; })
      .join("\n\n");
    var tokens = estimateTokens(text);

    rows.textContent = "";
    sections.forEach(function (s) {
      var tr = document.createElement("tr");
      var th = document.createElement("th");
      th.scope = "row";
      th.textContent = s.name;
      var cells = document.createElement("td");
      cells.textContent = s.tokens.toLocaleString("en-US");
      var share = document.createElement("td");
      share.textContent = tokens === 0 ? "0.0%" : ((s.tokens / tokens) * 100).toFixed(1) + "%";
      tr.append(th, cells, share);
      rows.append(tr);
    });

    preview.textContent = text.length === 0 ? "(the prompt is empty)" : text;
    total.textContent = tokens.toLocaleString("en-US");
    cost.textContent = "$" + ((tokens / 1e6) * PRICE).toFixed(6);
    status.textContent =
      sections.length === 0
        ? "Every part is empty, so the prompt has no sections and no tokens."
        : sections.length + " sections, " + tokens.toLocaleString("en-US") +
          " tokens, $" + ((tokens / 1e6) * PRICE).toFixed(6) +
          " per request at $" + PRICE.toFixed(2) + " per million input tokens.";
  }

  Object.keys(fields).forEach(function (key) {
    if (fields[key]) fields[key].addEventListener("input", render);
  });
  var reset = root.querySelector("[data-pb-reset]");
  if (reset) {
    reset.addEventListener("click", function () {
      Object.keys(fields).forEach(function (key) {
        if (fields[key]) fields[key].value = fields[key].defaultValue;
      });
      render();
    });
  }

  window.Chapter10PromptBuilder = { estimateTokens: estimateTokens, utf8ByteLength: utf8ByteLength };
  render();
})();
