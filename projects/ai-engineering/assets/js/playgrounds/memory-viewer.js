// Chapter 11's memory viewer playground.
//
// Lists the facts a store holds, lets the reader delete one and watch it
// disappear, and applies the ageing rule so an old fact is shown as aged out
// rather than silently dropped.
//
// No network, no key, no model. The data comes from assets/data/chapter11-memory.js.
(function () {
  "use strict";
  var root = document.getElementById("memory-viewer");
  var data = window.CH11_MEMORY;
  if (!root || !data) return;

  var kindInput = root.querySelector("[data-memory-kind]");
  var ageInput = root.querySelector("[data-memory-age]");
  var list = root.querySelector("[data-memory-list]");
  var status = root.querySelector("[data-memory-status]");
  var resetButton = root.querySelector("[data-memory-reset]");

  // The store starts as a copy, so the reset button can put it back.
  var store = data.memories.map(function (memory) {
    return {
      id: memory.id,
      text: memory.text,
      kind: memory.kind,
      createdAt: memory.createdAt,
    };
  });
  var original = data.memories.map(function (memory) {
    return {
      id: memory.id,
      text: memory.text,
      kind: memory.kind,
      createdAt: memory.createdAt,
    };
  });

  /** The days between two ISO dates, later minus earlier. */
  function daysBetween(earlier, later) {
    var from = Date.parse(earlier + "T00:00:00Z");
    var to = Date.parse(later + "T00:00:00Z");
    if (isNaN(from) || isNaN(to)) return 0;
    return Math.round((to - from) / 86400000);
  }

  function update() {
    var kind = kindInput.value;
    var maxAge = Number(ageInput.value);
    list.textContent = "";
    var shown = 0;
    var aged = 0;

    store.forEach(function (memory) {
      if (kind !== "all" && memory.kind !== kind) return;
      shown += 1;
      var age = daysBetween(memory.createdAt, data.today);
      var li = document.createElement("li");
      li.className = "memory-row";
      li.setAttribute("data-memory-id", memory.id);
      if (age > maxAge) {
        li.className += " memory-row-aged";
        aged += 1;
      }

      var text = document.createElement("span");
      text.className = "memory-text";
      text.textContent = memory.text;

      var meta = document.createElement("span");
      meta.className = "memory-meta";
      meta.textContent =
        memory.id +
        " · " +
        memory.kind +
        " · " +
        memory.createdAt +
        " (" +
        age +
        (age === 1 ? " day old)" : " days old)");

      var button = document.createElement("button");
      button.type = "button";
      button.className = "memory-forget";
      button.textContent = "Forget";
      button.setAttribute("data-forget", memory.id);
      button.setAttribute(
        "aria-label",
        "Forget the memory: " + memory.text,
      );
      button.addEventListener("click", function () {
        for (var i = 0; i < store.length; i += 1) {
          if (store[i].id === memory.id) {
            store.splice(i, 1);
            break;
          }
        }
        update();
      });

      li.append(text, meta, button);
      list.appendChild(li);
    });

    status.textContent =
      shown +
      (shown === 1 ? " memory" : " memories") +
      " shown" +
      (kind === "all" ? "" : " of kind " + kind) +
      ", " +
      store.length +
      (store.length === 1 ? " fact" : " facts") +
      " in the store" +
      (aged > 0 ? ", " + aged + " aged out by the " + maxAge + "-day rule" : "") +
      ".";
  }

  kindInput.addEventListener("change", update);
  ageInput.addEventListener("input", update);
  if (resetButton) {
    resetButton.addEventListener("click", function () {
      store = original.map(function (memory) {
        return {
          id: memory.id,
          text: memory.text,
          kind: memory.kind,
          createdAt: memory.createdAt,
        };
      });
      update();
    });
  }
  update();
})();
