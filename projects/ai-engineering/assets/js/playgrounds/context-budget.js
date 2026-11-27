(function () {
  "use strict";
  var root = document.getElementById("context-budget");
  if (!root) return;
  var names = ["system", "history", "documents", "output", "margin"];
  var inputs = root.querySelectorAll("input");
  var status = root.querySelector("[data-budget-status]");
  var bar = root.querySelector(".budget-track");

  function update() {
    var valid = Array.prototype.every.call(inputs, function (input) {
      return input.checkValidity() && input.value !== "" && Number.isSafeInteger(Number(input.value));
    });
    if (!valid) {
      status.textContent = "Enter whole token counts from 0 to 10,000,000; the window must be positive.";
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    var windowSize = Number(root.querySelector("#budget-window").value);
    var parts = names.map(function (name) { return Number(root.querySelector("#budget-" + name).value); });
    var used = parts.reduce(function (a, b) { return a + b; }, 0);
    var remaining = windowSize - used;
    var scale = Math.max(windowSize, used);
    names.forEach(function (name, i) {
      root.querySelector("[data-budget-segment='" + name + "']").style.width = (parts[i] / scale * 100) + "%";
    });
    root.querySelector("[data-budget-segment='free']").style.width = Math.max(0, remaining) / scale * 100 + "%";
    root.querySelector(".budget-capacity").style.left = (windowSize / scale * 100) + "%";
    status.textContent = used.toLocaleString("en-US") + " tokens allocated; " +
      (remaining >= 0 ? remaining.toLocaleString("en-US") + " tokens left. Fits." :
        (-remaining).toLocaleString("en-US") + " tokens over the window. Does not fit.");
    root.querySelector("[data-budget-scaling]").textContent = remaining < 0 ?
      "The bar now scales to the allocation; the vertical line marks the window limit." :
      "The bar scales to the window; the unfilled segment is headroom.";
  }

  Array.prototype.forEach.call(inputs, function (input) { input.addEventListener("input", update); });
  root.querySelector("[data-reset-budget]").addEventListener("click", function () {
    Array.prototype.forEach.call(inputs, function (input) { input.value = input.defaultValue; });
    update();
  });
  update();
})();
