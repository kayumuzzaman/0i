(function () {
  "use strict";
  var root = document.getElementById("terminology-map");
  var data = window.CHAPTER01_TERMS;
  if (!root || !data || !data.terms) return;
  var list = root.querySelector("[data-term-list]");
  var detail = root.querySelector("[data-term-detail]");
  var prompt = detail.textContent;
  var buttons = [];

  function show(index) {
    var term = data.terms[index];
    buttons.forEach(function (button, i) { button.setAttribute("aria-pressed", i === index ? "true" : "false"); });
    detail.textContent = "";
    var heading = document.createElement("p");
    var name = document.createElement("strong");
    name.textContent = term.label;
    heading.appendChild(name);
    heading.appendChild(document.createTextNode(" · Stack layer: " + (data.layers[term.layer] || term.layer)));
    var body = document.createElement("p");
    body.textContent = term.definition;
    var where = document.createElement("p");
    where.appendChild(document.createTextNode("Taught in "));
    var link = document.createElement("a");
    link.href = term.href;
    link.textContent = term.chapter;
    where.appendChild(link);
    detail.appendChild(heading);
    detail.appendChild(body);
    detail.appendChild(where);
  }

  function reset() {
    buttons.forEach(function (button) { button.setAttribute("aria-pressed", "false"); });
    detail.textContent = prompt;
  }

  data.terms.forEach(function (term, index) {
    var item = document.createElement("li");
    var button = document.createElement("button");
    button.type = "button";
    button.textContent = term.label;
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", function () { show(index); });
    item.appendChild(button);
    list.appendChild(item);
    buttons.push(button);
  });
  root.querySelector("[data-term-reset]").addEventListener("click", reset);
  root.querySelector("[data-term-fallback]").hidden = true;
  root.querySelector("[data-term-ui]").hidden = false;
})();
