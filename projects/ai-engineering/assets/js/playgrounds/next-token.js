// Chapter 4 next-token loop: a step-through of predict → choose → append, over EXAMPLE scores.
// Mirrors code/ts/examples/04/loop.ts. Greedy choice here; Chapter 5 covers sampling.
(function () {
  "use strict";
  var root = document.getElementById("next-token-loop");
  var data = window.CHAPTER04_PLAYGROUNDS && window.CHAPTER04_PLAYGROUNDS.loop;
  if (!root || !data) return;
  var text = root.querySelector("[data-loop-text]");
  var body = root.querySelector("tbody");
  var status = root.querySelector("[data-loop-status]");
  var stepButton = root.querySelector("[data-loop-step]");
  var resetButton = root.querySelector("[data-loop-reset]");
  var tokens;
  var step;
  var done;

  data.vocabulary.forEach(function (token) {
    var row = document.createElement("tr");
    var th = document.createElement("th");
    th.scope = "row";
    th.textContent = token.replace(/ /g, "·");
    row.appendChild(th);
    row.appendChild(document.createElement("td"));
    body.appendChild(row);
  });

  function render(scores, best) {
    text.textContent = tokens.join("");
    Array.prototype.forEach.call(body.children, function (row, i) {
      row.children[1].textContent = scores ? scores[i].toFixed(1) : "—";
      row.classList.toggle("is-selected", i === best);
    });
  }

  function reset() {
    tokens = data.start.slice();
    step = 0;
    done = false;
    stepButton.disabled = false;
    render(data.table[tokens[tokens.length - 1]], -1);
    status.textContent = "Ready. The table shows the scores for the next token after “" + tokens.join("") + "”.";
  }

  stepButton.addEventListener("click", function () {
    if (done) return;
    var scores = data.table[tokens[tokens.length - 1]];
    var best = scores.indexOf(Math.max.apply(null, scores));
    var next = data.vocabulary[best];
    step++;
    if (next === data.end) {
      done = true;
      stepButton.disabled = true;
      render(scores, best);
      status.textContent = "Step " + step + ": the highest score is the end token, so the loop stops.";
      resetButton.focus();
      return;
    }
    tokens.push(next);
    render(data.table[next], -1);
    status.textContent = "Step " + step + ": chose “" + next.replace(/ /g, "·") + "” (score " + scores[best].toFixed(1) +
      ") and appended it. The table now scores the token after it.";
  });
  resetButton.addEventListener("click", reset);
  reset();
})();
